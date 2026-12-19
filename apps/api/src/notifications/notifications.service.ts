import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { In, IsNull } from 'typeorm';
import {
  canEscalate,
  ERROR_CODES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_KIND_AUDIENCE,
  NOTIFICATION_KIND_LABELS,
  NOTIFICATION_KINDS,
  type NotificationChannel,
  type NotificationItem,
  type NotificationKind,
  type NotificationList,
  type NotificationPreferences,
  type NotificationRule,
  type NotificationSettings,
  type NotificationUrgency,
  type notificationPreferenceSchema,
  type notificationRuleSchema,
} from '@corecheck/shared';
import type { z } from 'zod';
import { AuditService, userActor } from '../audit/audit.service.js';
import { type CustomerAuth, fullName } from '../auth/auth-context.js';
import { Clock } from '../common/clock.js';
import { conflict, fieldError, notFound } from '../common/errors.js';
import {
  NotificationDeliveryEntity,
  NotificationEntity,
  NotificationPreferenceEntity,
  NotificationRuleEntity,
  RoleEntity,
  UserEntity,
} from '../database/entities.js';
import { TenantDb } from '../database/db-context.js';
import { EmailSender, PushSender } from './senders.js';
import { PeopleService } from './people.service.js';

export interface NotificationInput {
  kind: NotificationKind;
  /** Names the record and the event, e.g. "CHK-000012 is overdue". */
  title: string;
  body: string;
  /** What the recipient needs to do (NTF-005). */
  action: string;
  urgency?: NotificationUrgency;
  link?: string;
  entityType?: string;
  entityId?: string;
  /** The site the record belongs to; null for organisation-wide events. */
  siteId: string | null;
}

interface NotifyOptions {
  /** Sent again because the record is still waiting: no further escalation. */
  escalated?: boolean;
  eventId?: string;
}

/** How each trigger starts before an Admin changes it. */
const DEFAULT_RULE = {
  channels: [...NOTIFICATION_CHANNELS] as NotificationChannel[],
  mandatory: false,
  recipientRoleIds: [] as string[],
  escalateAfterHours: null as number | null,
  escalateRoleIds: [] as string[],
};

type RuleValues = typeof DEFAULT_RULE;

const toItem = (row: NotificationEntity): NotificationItem => ({
  id: row.id,
  kind: row.kind,
  title: row.title,
  body: row.body,
  action: row.action,
  urgency: row.urgency,
  escalated: row.escalated,
  link: row.link,
  createdAt: row.createdAt.toISOString(),
  readAt: row.readAt?.toISOString() ?? null,
});

/**
 * Notifications (FRD 17). Each event is written in the same transaction as
 * the change it announces, so nothing is announced that was rolled back.
 * The organisation's rule for the trigger decides the channels, whether it
 * is mandatory and who else is told (NTF-003); a user's preferences turn
 * off only what is not mandatory (NTF-004). In-app notifications show at
 * once; email and push are queued as deliveries and sent by the delivery
 * worker, which checks the recipient's access again first (NTF-006).
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly people: PeopleService,
    private readonly audit: AuditService,
    private readonly email: EmailSender,
    private readonly push: PushSender,
    private readonly clock: Clock,
  ) {}

  private get db(): EntityManager {
    return this.tenantDb.manager;
  }

  // ------------------------------------------------------------- raising

  /**
   * Tells people about an event. `userIds` are the trigger's own recipients;
   * the rule may add roles at the site. `except` are left out (e.g. the
   * person who did it). Returns how many people were told.
   */
  async notify(
    userIds: Iterable<string>,
    input: NotificationInput,
    except: Array<string | null | undefined> = [],
    options: NotifyOptions = {},
  ): Promise<number> {
    const rule = await this.ruleValues(input.kind);
    const added = options.escalated
      ? []
      : await this.people.withRoles(rule.recipientRoleIds, input.siteId);
    const skip = new Set(except.filter(Boolean));
    const wanted = [...new Set([...userIds, ...added])].filter((id) => !skip.has(id));
    if (wanted.length === 0) return 0;
    const users = await this.db.findBy(UserEntity, {
      id: In(wanted),
      status: 'active',
    });
    if (users.length === 0) return 0;
    const turnedOff = rule.mandatory
      ? new Set<string>()
      : new Set(
          (
            await this.db.findBy(NotificationPreferenceEntity, {
              userId: In(users.map((user) => user.id)),
              kind: input.kind,
              enabled: false,
            })
          ).map((pref) => `${pref.userId}:${pref.channel}`),
        );
    const eventId = options.eventId ?? randomUUID();
    const now = this.clock.now();
    let told = 0;
    for (const user of users) {
      const channels = rule.channels.filter(
        (channel) => !turnedOff.has(`${user.id}:${channel}`),
      );
      if (channels.length === 0) continue;
      const result = await this.db.insert(NotificationEntity, {
        orgId: this.tenantDb.orgId,
        userId: user.id,
        kind: input.kind,
        title: input.title,
        body: input.body,
        action: input.action,
        urgency: input.urgency ?? 'normal',
        link: input.link ?? null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        eventId,
        siteId: input.siteId,
        showInApp: channels.includes('in_app'),
        escalated: options.escalated ?? false,
      });
      const notificationId = (result.identifiers[0] as { id: string }).id;
      await this.db.insert(
        NotificationDeliveryEntity,
        channels.map((channel) => {
          const base = {
            orgId: this.tenantDb.orgId,
            notificationId,
            userId: user.id,
            channel,
            attempts: 0,
            nextAttemptAt: now,
          };
          if (channel === 'in_app')
            return { ...base, status: 'sent' as const, sentAt: now };
          if (channel === 'email' && !user.email)
            return {
              ...base,
              status: 'skipped' as const,
              detail: 'No email address on the user’s account.',
            };
          return { ...base, status: 'queued' as const };
        }),
      );
      told += 1;
    }
    return told;
  }

  // --------------------------------------------------------- own inbox

  /**
   * The user's in-app notifications, subject to their current access
   * (NTF-006, MOB-008): one about a site they can no longer see is not
   * shown, even if it was sent while they could.
   */
  async list(auth: CustomerAuth): Promise<NotificationList> {
    const where = auth.orgWideScope
      ? [{ userId: auth.userId, showInApp: true }]
      : [
          { userId: auth.userId, showInApp: true, siteId: IsNull() },
          ...(auth.siteIds.length
            ? [{ userId: auth.userId, showInApp: true, siteId: In([...auth.siteIds]) }]
            : []),
        ];
    const items = await this.db.find(NotificationEntity, {
      where,
      order: { createdAt: 'DESC' },
      take: 50,
    });
    const unread = await this.db.count(NotificationEntity, {
      where: where.map((condition) => ({ ...condition, readAt: IsNull() })),
    });
    return { unread, items: items.map(toItem) };
  }

  async markRead(
    auth: CustomerAuth,
    ids: string[] | 'all',
  ): Promise<NotificationList> {
    if (ids !== 'all') {
      const mine = await this.db.countBy(NotificationEntity, {
        id: In(ids),
        userId: auth.userId,
      });
      if (mine !== ids.length) throw notFound('Notification');
    }
    await this.db.update(
      NotificationEntity,
      {
        userId: auth.userId,
        readAt: IsNull(),
        ...(ids !== 'all' && { id: In(ids) }),
      },
      { readAt: this.clock.now() },
    );
    return this.list(auth);
  }

  // -------------------------------------------------- Admin rules (NTF-003)

  private async ruleValues(kind: NotificationKind): Promise<RuleValues> {
    const row = await this.db.findOneBy(NotificationRuleEntity, { kind });
    return row
      ? {
          channels: NOTIFICATION_CHANNELS.filter((c) => row.channels.includes(c)),
          mandatory: row.mandatory,
          recipientRoleIds: row.recipientRoleIds,
          escalateAfterHours: row.escalateAfterHours,
          escalateRoleIds: row.escalateRoleIds,
        }
      : DEFAULT_RULE;
  }

  async settings(): Promise<NotificationSettings> {
    const rows = await this.db.find(NotificationRuleEntity);
    const names = await this.people.names(rows.map((row) => row.updatedBy));
    const roles = (await this.db.find(RoleEntity, { order: { name: 'ASC' } }))
      .filter((role) => !role.archivedAt)
      .map((role) => ({ id: role.id, name: role.name }));
    return {
      rules: NOTIFICATION_KINDS.map((kind) => {
        const row = rows.find((item) => item.kind === kind);
        const values: RuleValues = row
          ? {
              channels: NOTIFICATION_CHANNELS.filter((c) => row.channels.includes(c)),
              mandatory: row.mandatory,
              recipientRoleIds: row.recipientRoleIds,
              escalateAfterHours: row.escalateAfterHours,
              escalateRoleIds: row.escalateRoleIds,
            }
          : DEFAULT_RULE;
        return {
          kind,
          label: NOTIFICATION_KIND_LABELS[kind],
          audience: NOTIFICATION_KIND_AUDIENCE[kind],
          ...values,
          escalatable: canEscalate(kind),
          updatedAt: row?.updatedAt.toISOString() ?? null,
          updatedBy: row?.updatedBy ? (names.get(row.updatedBy) ?? null) : null,
        };
      }),
      roles,
      delivery: {
        in_app: true,
        email: this.email.connected,
        push: this.push.connected,
      },
    };
  }

  async updateRule(
    auth: CustomerAuth,
    kind: NotificationKind,
    input: z.output<typeof notificationRuleSchema>,
  ): Promise<NotificationRule> {
    if (!canEscalate(kind) && input.escalateAfterHours !== null)
      throw fieldError(
        'escalateAfterHours',
        `${NOTIFICATION_KIND_LABELS[kind]} does not escalate: nothing is left waiting.`,
      );
    const roleIds = [...new Set([...input.recipientRoleIds, ...input.escalateRoleIds])];
    if (roleIds.length) {
      const roles = await this.db.findBy(RoleEntity, { id: In(roleIds) });
      const live = new Set(roles.filter((role) => !role.archivedAt).map((role) => role.id));
      const field = input.recipientRoleIds.some((id) => !live.has(id))
        ? 'recipientRoleIds'
        : 'escalateRoleIds';
      if (roleIds.some((id) => !live.has(id)))
        throw fieldError(field, 'Choose roles that exist and are not archived.');
    }
    const before = await this.ruleValues(kind);
    const after: RuleValues = {
      channels: NOTIFICATION_CHANNELS.filter((c) => input.channels.includes(c)),
      mandatory: input.mandatory,
      recipientRoleIds: input.recipientRoleIds,
      escalateAfterHours: input.escalateAfterHours,
      escalateRoleIds: input.escalateRoleIds,
    };
    await this.db.upsert(
      NotificationRuleEntity,
      {
        orgId: this.tenantDb.orgId,
        kind,
        ...after,
        updatedAt: this.clock.now(),
        updatedBy: auth.userId,
      },
      ['orgId', 'kind'],
    );
    await this.audit.record(this.db, {
      scope: 'tenant',
      orgId: this.tenantDb.orgId,
      actor: userActor(auth),
      action: 'notification.rule_changed',
      entityType: 'notification',
      entityId: kind,
      summary: `Changed the "${NOTIFICATION_KIND_LABELS[kind]}" notification settings`,
      before,
      after,
    });
    return (await this.settings()).rules.find((rule) => rule.kind === kind)!;
  }

  // ------------------------------------------ personal preferences (NTF-004)

  async preferences(auth: CustomerAuth): Promise<NotificationPreferences> {
    const settings = await this.settings();
    const mine = await this.db.findBy(NotificationPreferenceEntity, {
      userId: auth.userId,
    });
    return {
      email: auth.email,
      items: settings.rules.map((rule) => ({
        kind: rule.kind,
        label: rule.label,
        mandatory: rule.mandatory,
        channels: rule.channels.map((channel) => ({
          channel,
          enabled:
            rule.mandatory ||
            (mine.find((pref) => pref.kind === rule.kind && pref.channel === channel)
              ?.enabled ?? true),
        })),
      })),
    };
  }

  async setPreference(
    auth: CustomerAuth,
    input: z.output<typeof notificationPreferenceSchema>,
  ): Promise<NotificationPreferences> {
    const rule = await this.ruleValues(input.kind);
    const label = NOTIFICATION_KIND_LABELS[input.kind];
    if (rule.mandatory)
      throw conflict(
        ERROR_CODES.NOTIFICATION_MANDATORY,
        `"${label}" is mandatory in your organisation and cannot be turned off.`,
      );
    if (!rule.channels.includes(input.channel))
      throw fieldError('channel', `Your organisation does not send "${label}" this way.`);
    await this.db.upsert(
      NotificationPreferenceEntity,
      {
        orgId: this.tenantDb.orgId,
        userId: auth.userId,
        kind: input.kind,
        channel: input.channel,
        enabled: input.enabled,
        updatedAt: this.clock.now(),
      },
      ['userId', 'kind', 'channel'],
    );
    await this.audit.record(this.db, {
      scope: 'tenant',
      orgId: this.tenantDb.orgId,
      actor: userActor(auth),
      action: 'notification.preference_changed',
      entityType: 'user',
      entityId: auth.userId,
      summary: `${fullName(auth)} turned ${input.enabled ? 'on' : 'off'} ${input.channel.replace('_', '-')} notifications for "${label}"`,
      metadata: { kind: input.kind, channel: input.channel, enabled: input.enabled },
    });
    return this.preferences(auth);
  }
}
