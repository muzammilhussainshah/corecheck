import { createSign } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { AppConfig } from '../config/app-config.js';

/**
 * What became of one message handed to a provider:
 * - sent: accepted by the provider;
 * - skipped: deliberately not sent (no provider configured in production);
 * - retry: a temporary failure (network, rate limit, provider outage);
 * - failed: refused for good (a bad address, an invalid token).
 */
export type SendOutcome =
  | { status: 'sent'; providerId: string | null; detail: string | null }
  | { status: 'skipped' | 'retry' | 'failed'; detail: string };

export interface OutgoingEmail {
  to: string;
  toName: string;
  subject: string;
  html: string;
  text: string;
  /** Tags the message at the provider, e.g. the notification kind. */
  tag: string;
}

export interface OutgoingPush {
  token: string;
  title: string;
  body: string;
  /** Read by the app when the notification is tapped. */
  data: Record<string, string>;
}

/** A push outcome adds one case: the device token is no longer valid. */
export type PushOutcome = SendOutcome | { status: 'invalid_token'; detail: string };

/** Sends transactional email (FRD 26 "Email provider"). */
export abstract class EmailSender {
  abstract readonly connected: boolean;
  abstract send(email: OutgoingEmail): Promise<SendOutcome>;
}

/** Sends native push notifications to iOS and Android (FRD 26). */
export abstract class PushSender {
  abstract readonly connected: boolean;
  abstract send(push: OutgoingPush): Promise<PushOutcome>;
}

const TIMEOUT_MS = 10_000;

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Retry on rate limits and server errors; anything else is final. */
const temporary = (status: number) => status === 429 || status >= 500;

// ------------------------------------------------------------------ log

/**
 * Development and tests: messages are kept in memory (the last 500) and
 * written to the log, never sent. In production nothing configured means
 * nothing is sent, and the delivery history says so.
 */
export class LogEmailSender extends EmailSender {
  readonly connected = false;
  readonly sent: OutgoingEmail[] = [];
  private readonly logger = new Logger('Email');

  constructor(private readonly production: boolean) {
    super();
  }

  send(email: OutgoingEmail): Promise<SendOutcome> {
    if (this.production)
      return Promise.resolve({
        status: 'skipped',
        detail: 'No email provider is configured.',
      });
    this.sent.push(email);
    if (this.sent.length > 500) this.sent.shift();
    this.logger.debug(`To ${email.to}: ${email.subject}`);
    return Promise.resolve({
      status: 'sent',
      providerId: `log-${this.sent.length}`,
      detail: 'Recorded by the development email log, not sent.',
    });
  }
}

export class LogPushSender extends PushSender {
  readonly connected = false;
  readonly sent: OutgoingPush[] = [];
  /** Tokens the fake provider reports as no longer registered (tests). */
  readonly invalidTokens = new Set<string>();
  private readonly logger = new Logger('Push');

  constructor(private readonly production: boolean) {
    super();
  }

  send(push: OutgoingPush): Promise<PushOutcome> {
    if (this.production)
      return Promise.resolve({
        status: 'skipped',
        detail: 'No push provider is configured.',
      });
    if (this.invalidTokens.has(push.token))
      return Promise.resolve({
        status: 'invalid_token',
        detail: 'The device is no longer registered.',
      });
    this.sent.push(push);
    if (this.sent.length > 500) this.sent.shift();
    this.logger.debug(`Push: ${push.title}`);
    return Promise.resolve({
      status: 'sent',
      providerId: `log-${this.sent.length}`,
      detail: 'Recorded by the development push log, not sent.',
    });
  }
}

// ---------------------------------------------------------------- Brevo

/** Brevo's transactional email API (https://developers.brevo.com). */
export class BrevoEmailSender extends EmailSender {
  readonly connected = true;

  constructor(
    private readonly apiKey: string,
    private readonly from: { email: string; name: string },
    private readonly replyTo: string | undefined,
    private readonly endpoint = 'https://api.brevo.com/v3/smtp/email',
  ) {
    super();
  }

  async send(email: OutgoingEmail): Promise<SendOutcome> {
    let response: Response;
    try {
      response = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          'api-key': this.apiKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          sender: this.from,
          to: [{ email: email.to, name: email.toName }],
          ...(this.replyTo && { replyTo: { email: this.replyTo } }),
          subject: email.subject,
          htmlContent: email.html,
          textContent: email.text,
          tags: [email.tag],
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      return { status: 'retry', detail: `Email provider unreachable: ${describe(error)}` };
    }
    const body = (await response.json().catch(() => null)) as {
      messageId?: string;
      message?: string;
    } | null;
    if (response.ok)
      return { status: 'sent', providerId: body?.messageId ?? null, detail: null };
    const detail = `Email provider refused it (${response.status}): ${body?.message ?? response.statusText}`;
    return { status: temporary(response.status) ? 'retry' : 'failed', detail };
  }
}

// ------------------------------------------------------------------ FCM

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

/** The service account key as pasted: raw JSON or base64 of it. */
export const parseServiceAccount = (raw: string): ServiceAccount => {
  const text = raw.trim().startsWith('{')
    ? raw.trim()
    : Buffer.from(raw.trim(), 'base64').toString('utf8');
  const parsed = JSON.parse(text) as Partial<ServiceAccount>;
  if (!parsed.project_id || !parsed.client_email || !parsed.private_key)
    throw new Error(
      'FCM_SERVICE_ACCOUNT must be a Firebase service account key with project_id, client_email and private_key.',
    );
  return {
    project_id: parsed.project_id,
    client_email: parsed.client_email,
    private_key: parsed.private_key.replace(/\\n/g, '\n'),
  };
};

const base64url = (value: string | Buffer) =>
  Buffer.from(value).toString('base64url');

/**
 * Firebase Cloud Messaging HTTP v1. Android devices are reached directly;
 * iOS devices through the APNs key uploaded to the same Firebase project.
 * Authenticates with a short-lived OAuth token signed by the service
 * account, cached until shortly before it expires.
 */
export class FcmPushSender extends PushSender {
  readonly connected = true;
  private accessToken: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly account: ServiceAccount,
    private readonly tokenEndpoint = 'https://oauth2.googleapis.com/token',
    private readonly sendEndpoint = `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
  ) {
    super();
  }

  private async token(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    if (this.accessToken && this.accessToken.expiresAt - 60 > now)
      return this.accessToken.value;
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64url(
      JSON.stringify({
        iss: this.account.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: this.tokenEndpoint,
        iat: now,
        exp: now + 3600,
      }),
    );
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${claims}`);
    const assertion = `${header}.${claims}.${base64url(signer.sign(this.account.private_key))}`;
    const response = await fetch(this.tokenEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await response.json().catch(() => null)) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
    } | null;
    if (!response.ok || !body?.access_token)
      throw new Error(
        `Firebase sign-in failed (${response.status}): ${body?.error_description ?? response.statusText}`,
      );
    this.accessToken = {
      value: body.access_token,
      expiresAt: now + (body.expires_in ?? 3600),
    };
    return this.accessToken.value;
  }

  async send(push: OutgoingPush): Promise<PushOutcome> {
    let response: Response;
    try {
      response = await fetch(this.sendEndpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await this.token()}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: push.token,
            notification: { title: push.title, body: push.body },
            data: push.data,
            android: {
              priority: 'high',
              notification: { channel_id: 'corecheck', sound: 'default' },
            },
            apns: { payload: { aps: { sound: 'default' } } },
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      return { status: 'retry', detail: `Push provider unreachable: ${describe(error)}` };
    }
    const body = (await response.json().catch(() => null)) as {
      name?: string;
      error?: {
        message?: string;
        status?: string;
        details?: Array<{ errorCode?: string }>;
      };
    } | null;
    if (response.ok)
      return { status: 'sent', providerId: body?.name ?? null, detail: null };
    const codes = [
      body?.error?.status,
      ...(body?.error?.details ?? []).map((detail) => detail.errorCode),
    ];
    if (
      response.status === 404 ||
      codes.includes('UNREGISTERED') ||
      (codes.includes('INVALID_ARGUMENT') &&
        /token/i.test(body?.error?.message ?? ''))
    )
      return { status: 'invalid_token', detail: 'The device is no longer registered.' };
    const detail = `Push provider refused it (${response.status}): ${body?.error?.message ?? response.statusText}`;
    return { status: temporary(response.status) ? 'retry' : 'failed', detail };
  }
}

// -------------------------------------------------------------- wiring

export const createEmailSender = (config: AppConfig): EmailSender =>
  config.EMAIL_DRIVER === 'brevo'
    ? new BrevoEmailSender(
        config.BREVO_API_KEY!,
        { email: config.EMAIL_FROM_ADDRESS!, name: config.EMAIL_FROM_NAME },
        config.EMAIL_REPLY_TO,
      )
    : new LogEmailSender(config.NODE_ENV === 'production');

export const createPushSender = (config: AppConfig): PushSender =>
  config.PUSH_DRIVER === 'fcm'
    ? new FcmPushSender(parseServiceAccount(config.FCM_SERVICE_ACCOUNT!))
    : new LogPushSender(config.NODE_ENV === 'production');
