import { createHash, timingSafeEqual } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { type AppConfig, InjectConfig } from '../config/app-config.js';

/** What the provider tells us about one message (Brevo transactional webhook). */
export interface EmailEvent {
  event: string;
  email: string;
  /** The provider's message id, as returned when the message was sent. */
  messageId: string | null;
  reason: string | null;
  at: Date | null;
}

export type SuppressionReason = 'hard_bounce' | 'invalid_email' | 'blocked' | 'spam';

/**
 * Brevo event names that mean "stop emailing this address". Soft bounces and
 * deferrals are not here: the provider retries those itself.
 */
const SUPPRESSING: Record<string, SuppressionReason> = {
  hard_bounce: 'hard_bounce',
  hardbounce: 'hard_bounce',
  invalid_email: 'invalid_email',
  blocked: 'blocked',
  spam: 'spam',
  complaint: 'spam',
};

export const SUPPRESSION_LABELS: Record<SuppressionReason, string> = {
  hard_bounce: 'hard bounce',
  invalid_email: 'invalid address',
  blocked: 'block by the email provider',
  spam: 'spam report',
};

const describeEvent = (reason: SuppressionReason, detail: string | null): string => {
  const why = detail ? ` (${detail})` : '';
  switch (reason) {
    case 'hard_bounce':
      return `Bounced: the recipient's mail server does not accept mail for this address${why}. No more email is sent to it.`;
    case 'invalid_email':
      return `Bounced: the email address is not valid${why}. No more email is sent to it.`;
    case 'blocked':
      return `Not delivered: the email provider blocked this address${why}. No more email is sent to it.`;
    case 'spam':
      return 'The recipient marked this email as spam. No more email is sent to this address.';
  }
};

const text = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

/** Message ids are compared without the angle brackets Brevo puts round them. */
const bare = (id: string) => id.replace(/^<|>$/g, '');

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Bounces and complaints reported by the email provider. Runs outside any
 * organisation: an address that bounces is suppressed platform-wide, and the
 * delivery it concerns, found by the provider's message id, is marked bounced
 * in whichever organisation's history it sits.
 */
@Injectable()
export class EmailEventsService {
  private readonly logger = new Logger(EmailEventsService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectConfig() private readonly config: AppConfig,
  ) {}

  get enabled(): boolean {
    return Boolean(this.config.BREVO_WEBHOOK_SECRET);
  }

  /**
   * The webhook's credentials: "Bearer <secret>", or basic authentication
   * with the secret as the password. Compared in constant time.
   */
  authorised(header: string | undefined): boolean {
    const secret = this.config.BREVO_WEBHOOK_SECRET;
    if (!secret || !header) return false;
    let given: string | null = null;
    const [scheme, value] = header.trim().split(/\s+/, 2);
    if (scheme?.toLowerCase() === 'bearer' && value) given = value;
    if (scheme?.toLowerCase() === 'basic' && value) {
      const decoded = Buffer.from(value, 'base64').toString('utf8');
      const colon = decoded.indexOf(':');
      if (colon >= 0) given = decoded.slice(colon + 1);
    }
    return given !== null && timingSafeEqual(digest(given), digest(secret));
  }

  /** Brevo posts one event, or a list when batching is on. */
  parse(body: unknown): EmailEvent[] {
    const items = Array.isArray(body) ? body : [body];
    const events: EmailEvent[] = [];
    for (const item of items.slice(0, 500)) {
      if (!item || typeof item !== 'object') continue;
      const raw = item as Record<string, unknown>;
      const event = text(raw.event, 40)?.toLowerCase();
      const email = text(raw.email, 320)?.toLowerCase();
      if (!event || !email || !email.includes('@')) continue;
      const date = text(raw.date, 40);
      const at = date ? new Date(date.replace(' ', 'T')) : null;
      events.push({
        event,
        email,
        messageId: text(raw['message-id'] ?? raw.messageId ?? raw.message_id, 300),
        reason: text(raw.reason, 300),
        at: at && !Number.isNaN(at.getTime()) ? at : null,
      });
    }
    return events;
  }

  /** Applies the events; returns how many suppressed an address. */
  async handle(events: EmailEvent[]): Promise<number> {
    let suppressed = 0;
    for (const event of events) {
      const reason = SUPPRESSING[event.event];
      if (!reason) continue;
      const detail = describeEvent(reason, event.reason);
      await this.dataSource.transaction(async (manager) => {
        await manager.query(
          `insert into corecheck.email_suppressions (email, reason, detail)
           values ($1, $2, $3)
           on conflict (email) do update
             set reason = excluded.reason, detail = excluded.detail, updated_at = now()`,
          [event.email, reason, event.reason],
        );
        if (event.messageId)
          await manager.query(
            `update corecheck.notification_deliveries
                set status = 'bounced', detail = $2
              where channel = 'email' and status = 'sent'
                and provider_id in ($1, '<' || $1 || '>')`,
            [bare(event.messageId), detail],
          );
      });
      suppressed += 1;
      this.logger.warn(`Email suppressed after ${SUPPRESSION_LABELS[reason]}.`);
    }
    return suppressed;
  }
}
