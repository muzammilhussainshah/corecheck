import { Injectable, Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { z } from 'zod';
import {
  type listNotificationDeliveriesQuerySchema,
  type NotificationChannel,
  type NotificationDelivery,
  type NotificationDeliveryStatus,
  type NotificationKind,
  type NotificationUrgency,
  type Paginated,
} from '@corecheck/shared';
import { AuditService } from '../audit/audit.service.js';
import type { CustomerAuth } from '../auth/auth-context.js';
import { Clock } from '../common/clock.js';
import { forbidden } from '../common/errors.js';
import { escapeLike, SqlParams } from '../common/sql.js';
import { type AppConfig, InjectConfig } from '../config/app-config.js';
import { NotificationDeliveryEntity, NotificationEntity } from '../database/entities.js';
import { TenantDb } from '../database/db-context.js';
import { renderEmail } from './email-content.js';
import { SUPPRESSION_LABELS, type SuppressionReason } from './email-events.service.js';
import { NotificationsService } from './notifications.service.js';
import { PeopleService } from './people.service.js';
import { EmailSender, PushSender, type SendOutcome } from './senders.js';

type HistoryQuery = z.output<typeof listNotificationDeliveriesQuerySchema>;

/** Minutes to wait before attempt 2, 3, 4 and 5; then it is given up. */
const BACKOFF_MINUTES = [1, 5, 15, 60];
export const MAX_DELIVERY_ATTEMPTS = BACKOFF_MINUTES.length + 1;
const BATCH = 100;

export const ESCALATION_ACTOR = {
  type: 'system' as const,
  id: null,
  name: 'Notification escalation',
};

interface QueuedRow {
  id: string;
  channel: Exclude<NotificationChannel, 'in_app'>;
  attempts: number;
  userId: string;
  notificationId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  action: string | null;
  urgency: NotificationUrgency;
  escalated: boolean;
  link: string | null;
  entityType: string | null;
  entityId: string | null;
  email: string | null;
  firstName: string;
  lastName: string;
  userStatus: string;
  inScope: boolean;
}

interface WaitingEvent {
  eventId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  action: string | null;
  urgency: NotificationUrgency;
  link: string | null;
  entityType: string | null;
  entityId: string | null;
  siteId: string | null;
  roleIds: string[];
  hours: number;
}

const RAISED: Record<NotificationUrgency, NotificationUrgency> = {
  normal: 'high',
  high: 'critical',
  critical: 'critical',
};

/**
 * Sends queued email and push notifications and escalates records left
 * waiting (NTF-001, NTF-003, NTF-006, NTF-007). Runs inside one
 * organisation's tenant transaction, from the delivery worker or a test.
 */
@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly notifications: NotificationsService,
    private readonly people: PeopleService,
    private readonly audit: AuditService,
    private readonly email: EmailSender,
    private readonly push: PushSender,
    private readonly clock: Clock,
    @InjectConfig() private readonly config: AppConfig,
  ) {}

  private get db(): EntityManager {
    return this.tenantDb.manager;
  }

  // ------------------------------------------------------------ sending

  /** Sends what is due; returns how many deliveries were attempted. */
  async deliverQueued(): Promise<number> {
    const now = this.clock.now();
    const rows = (await this.db.query(
      `select d.id, d.channel, d.attempts, d.user_id as "userId",
              n.id as "notificationId", n.kind, n.title, n.body, n.action, n.urgency,
              n.escalated, n.link, n.entity_type as "entityType", n.entity_id as "entityId",
              u.email, u.first_name as "firstName", u.last_name as "lastName",
              u.status as "userStatus",
              (n.site_id is null or r.org_wide_scope
               or exists (select 1 from corecheck.user_sites us
                           where us.user_id = u.id and us.site_id = n.site_id)) as "inScope"
         from corecheck.notification_deliveries d
         join corecheck.notifications n on n.id = d.notification_id
         join corecheck.users u on u.id = d.user_id
         join corecheck.roles r on r.id = u.role_id
        where d.status = 'queued' and d.next_attempt_at <= $1
        order by d.created_at
        limit ${BATCH}
          for update of d skip locked`,
      [now],
    )) as QueuedRow[];
    if (rows.length === 0) return 0;
    const [{ name: organisation }] = (await this.db.query(
      `select name from corecheck.organisations where id = corecheck.current_org_id()`,
    )) as [{ name: string }];
    for (const row of rows) {
      // Sent later than raised: the recipient must still be entitled (NTF-006).
      if (row.userStatus !== 'active') {
        await this.finish(row, { status: 'cancelled', detail: 'The recipient’s account is no longer active.' });
        continue;
      }
      if (!row.inScope) {
        await this.finish(row, {
          status: 'cancelled',
          detail: 'The recipient no longer has access to this record’s site.',
        });
        continue;
      }
      try {
        const outcome =
          row.channel === 'email'
            ? await this.sendEmail(row, organisation)
            : await this.sendPush(row, now);
        await this.finish(row, outcome);
      } catch (error) {
        this.logger.error(`Delivery ${row.id} failed: ${String(error)}`);
        await this.finish(row, { status: 'retry', detail: String(error) });
      }
    }
    return rows.length;
  }

  private async sendEmail(row: QueuedRow, organisation: string): Promise<SendOutcome> {
    if (!row.email)
      return { status: 'skipped', detail: 'No email address on the user’s account.' };
    // An address that bounced or reported spam is not written to again: it
    // would harm the sender's reputation and so everyone else's email.
    const [suppression] = (await this.db.query(
      'select reason, suppressed_at as "suppressedAt" from corecheck.email_suppression($1)',
      [row.email],
    )) as Array<{ reason: SuppressionReason; suppressedAt: Date }>;
    if (suppression)
      return {
        status: 'failed',
        detail: `Not sent: ${row.email} is blocked after a ${SUPPRESSION_LABELS[suppression.reason]} on ${suppression.suppressedAt.toISOString().slice(0, 10)}. Correct the user’s email address to receive email again.`,
      };
    const content = renderEmail(
      {
        kind: row.kind,
        title: row.title,
        body: row.body,
        action: row.action,
        urgency: row.urgency,
        escalated: row.escalated,
        link: row.link,
        organisation,
        recipientName: row.firstName,
      },
      this.config.WEB_APP_URL,
    );
    return this.email.send({
      to: row.email,
      toName: `${row.firstName} ${row.lastName}`,
      tag: row.kind,
      ...content,
    });
  }

  /** Every live mobile session of the user; a token that has gone is removed. */
  private async sendPush(row: QueuedRow, now: Date): Promise<SendOutcome> {
    const tokens = (await this.db.query(
      `select t.id, t.token
         from corecheck.device_push_tokens t
         join corecheck.user_sessions s on s.id = t.session_id
        where t.user_id = $1 and s.revoked_at is null and s.expires_at > $2`,
      [row.userId, now],
    )) as Array<{ id: string; token: string }>;
    if (tokens.length === 0)
      return { status: 'skipped', detail: 'No signed-in mobile device.' };
    const outcomes: SendOutcome[] = [];
    for (const token of tokens) {
      const result = await this.push.send({
        token: token.token,
        title: row.escalated ? `Escalated: ${row.title}` : row.title,
        body: row.action ? `${row.body} ${row.action}` : row.body,
        data: {
          notificationId: row.notificationId,
          kind: row.kind,
          link: row.link ?? '',
          entityType: row.entityType ?? '',
          entityId: row.entityId ?? '',
        },
      });
      if (result.status === 'invalid_token') {
        await this.db.query('delete from corecheck.device_push_tokens where id = $1', [token.id]);
        continue;
      }
      outcomes.push(result);
    }
    const sent = outcomes.find((outcome) => outcome.status === 'sent');
    if (sent) return sent;
    if (outcomes.length === 0)
      return { status: 'skipped', detail: 'The mobile device is no longer registered.' };
    return outcomes.find((outcome) => outcome.status === 'retry') ?? outcomes[0]!;
  }

  private async finish(
    row: QueuedRow,
    outcome: SendOutcome | { status: 'cancelled'; detail: string },
  ): Promise<void> {
    const attempts = row.attempts + 1;
    const now = this.clock.now();
    let status: NotificationDeliveryStatus;
    let detail: string | null = outcome.detail;
    let nextAttemptAt = now;
    if (outcome.status === 'retry') {
      if (attempts >= MAX_DELIVERY_ATTEMPTS) {
        status = 'failed';
        detail = `Gave up after ${attempts} attempts. ${outcome.detail}`;
      } else {
        status = 'queued';
        nextAttemptAt = new Date(now.getTime() + BACKOFF_MINUTES[attempts - 1]! * 60_000);
      }
    } else {
      status = outcome.status;
    }
    await this.db.update(
      NotificationDeliveryEntity,
      { id: row.id },
      {
        status,
        detail,
        attempts,
        nextAttemptAt,
        providerId: outcome.status === 'sent' ? outcome.providerId : null,
        sentAt: outcome.status === 'sent' ? now : null,
      },
    );
  }

  // --------------------------------------------------------- escalation

  /**
   * Tells the rule's escalation roles about records still waiting once its
   * hours have passed (NTF-003): a check still overdue or unreviewed, a
   * Defect still unassigned or not started, an approval still missing. Each
   * event escalates once; one already dealt with is simply closed off.
   */
  async escalateWaiting(): Promise<number> {
    const now = this.clock.now();
    const events = (await this.db.query(
      `select distinct on (n.event_id)
              n.event_id as "eventId", n.kind, n.title, n.body, n.action, n.urgency, n.link,
              n.entity_type as "entityType", n.entity_id as "entityId", n.site_id as "siteId",
              r.escalate_role_ids as "roleIds", r.escalate_after_hours as hours
         from corecheck.notifications n
         join corecheck.notification_rules r on r.org_id = n.org_id and r.kind = n.kind
        where not n.escalated and n.escalated_at is null
          and r.escalate_after_hours is not null
          and cardinality(r.escalate_role_ids) > 0
          and n.created_at <= $1::timestamptz - make_interval(hours => r.escalate_after_hours)
        order by n.event_id, n.created_at
        limit ${BATCH}`,
      [now],
    )) as WaitingEvent[];
    let escalated = 0;
    for (const event of events) {
      if (await this.stillWaiting(event)) {
        const already = new Set(
          (
            await this.db.findBy(NotificationEntity, { eventId: event.eventId })
          ).map((row) => row.userId),
        );
        const recipients = (await this.people.withRoles(event.roleIds, event.siteId)).filter(
          (id) => !already.has(id),
        );
        const told = await this.notifications.notify(
          recipients,
          {
            kind: event.kind,
            title: event.title,
            body: `${event.body} Still waiting after ${event.hours} hour${event.hours === 1 ? '' : 's'}.`,
            action: event.action ?? 'Make sure this is dealt with.',
            urgency: RAISED[event.urgency],
            link: event.link ?? undefined,
            entityType: event.entityType ?? undefined,
            entityId: event.entityId ?? undefined,
            siteId: event.siteId,
          },
          [],
          { escalated: true },
        );
        if (told > 0) {
          escalated += 1;
          await this.audit.record(this.db, {
            scope: 'tenant',
            orgId: this.tenantDb.orgId,
            actor: ESCALATION_ACTOR,
            action: 'notification.escalated',
            entityType: event.entityType ?? 'notification',
            entityId: event.entityId ?? event.eventId,
            summary: `Escalated "${event.title}" to ${told} more ${told === 1 ? 'person' : 'people'} after ${event.hours} hours`,
            metadata: { kind: event.kind, eventId: event.eventId, told },
          });
        }
      }
      await this.db.update(
        NotificationEntity,
        { eventId: event.eventId },
        { escalatedAt: now },
      );
    }
    return escalated;
  }

  private async stillWaiting(event: WaitingEvent): Promise<boolean> {
    if (!event.entityId) return false;
    if (event.entityType === 'check') {
      const [row] = (await this.db.query(
        'select status from corecheck.checks where id = $1',
        [event.entityId],
      )) as Array<{ status: string }>;
      if (!row) return false;
      if (event.kind === 'check_overdue')
        return ['scheduled', 'due', 'in_progress', 'returned'].includes(row.status);
      return row.status === 'submitted';
    }
    if (event.entityType === 'defect') {
      const [row] = (await this.db.query(
        'select status, assignee_user_id as "assigneeUserId" from corecheck.defects where id = $1',
        [event.entityId],
      )) as Array<{ status: string; assigneeUserId: string | null }>;
      if (!row) return false;
      if (event.kind === 'defect_raised')
        return row.status === 'open' && !row.assigneeUserId;
      if (event.kind === 'defect_assigned') return row.status === 'open';
      return row.status !== 'closed';
    }
    return false;
  }

  // ------------------------------------------------------------ history

  /** Delivery history for Managers and Admins, within their sites (NTF-007). */
  async history(
    auth: CustomerAuth,
    query: HistoryQuery,
  ): Promise<Paginated<NotificationDelivery>> {
    if (!auth.permissions.has('audit.view_operational')) throw forbidden();
    const params = new SqlParams();
    const where: string[] = [];
    if (!auth.orgWideScope)
      where.push(`n.site_id = any(${params.add([...auth.siteIds])}::uuid[])`);
    if (query.kind) where.push(`n.kind = ${params.add(query.kind)}`);
    if (query.channel) where.push(`d.channel = ${params.add(query.channel)}`);
    if (query.status) where.push(`d.status = ${params.add(query.status)}`);
    if (query.userId) where.push(`d.user_id = ${params.add(query.userId)}`);
    if (query.from || query.to) {
      const zone = params.add(auth.org.timeZone);
      if (query.from)
        where.push(`(d.created_at at time zone ${zone})::date >= ${params.add(query.from)}::date`);
      if (query.to)
        where.push(`(d.created_at at time zone ${zone})::date <= ${params.add(query.to)}::date`);
    }
    if (query.search) {
      const term = params.add(`%${escapeLike(query.search)}%`);
      where.push(
        `(n.title ilike ${term} or (u.first_name || ' ' || u.last_name) ilike ${term}
          or u.username ilike ${term})`,
      );
    }
    const from = `from corecheck.notification_deliveries d
      join corecheck.notifications n on n.id = d.notification_id
      join corecheck.users u on u.id = d.user_id
      where ${where.length ? where.join(' and ') : 'true'}`;
    const [{ total }] = (await this.db.query(
      `select count(*)::int as total ${from}`,
      params.values,
    )) as [{ total: number }];
    const rows = (await this.db.query(
      `select d.id, d.notification_id as "notificationId", n.kind, n.title, n.urgency,
              n.escalated, d.user_id as "userId", u.first_name as "firstName",
              u.last_name as "lastName", d.channel, d.status, d.detail, d.attempts,
              d.created_at as "createdAt", d.sent_at as "sentAt", n.read_at as "readAt"
         ${from}
        order by d.created_at desc, d.id
        limit ${params.add(query.pageSize)} offset ${params.add((query.page - 1) * query.pageSize)}`,
      params.values,
    )) as Array<{
      id: string;
      notificationId: string;
      kind: NotificationKind;
      title: string;
      urgency: NotificationUrgency;
      escalated: boolean;
      userId: string;
      firstName: string;
      lastName: string;
      channel: NotificationChannel;
      status: NotificationDeliveryStatus;
      detail: string | null;
      attempts: number;
      createdAt: Date;
      sentAt: Date | null;
      readAt: Date | null;
    }>;
    return {
      items: rows.map((row) => ({
        id: row.id,
        notificationId: row.notificationId,
        kind: row.kind,
        title: row.title,
        urgency: row.urgency,
        escalated: row.escalated,
        recipient: { id: row.userId, name: `${row.firstName} ${row.lastName}` },
        channel: row.channel,
        status: row.status,
        detail: row.detail,
        attempts: row.attempts,
        createdAt: row.createdAt.toISOString(),
        sentAt: row.sentAt?.toISOString() ?? null,
        readAt: row.channel === 'in_app' ? (row.readAt?.toISOString() ?? null) : null,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }
}
