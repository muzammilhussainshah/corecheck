import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { PLANT_STATUS_LABELS, type PlantStatus } from '@corecheck/shared';
import { Clock } from '../common/clock.js';
import { TenantDb } from '../database/db-context.js';
import { NotificationsService } from './notifications.service.js';
import { PeopleService } from './people.service.js';

interface PlantRef {
  id: string;
  assetId: string;
  name: string;
  siteId: string;
}

/**
 * The notification triggers that are not part of check or Defect work
 * (NTF-002): plant status changes, documents approaching expiry or expired,
 * and the organisation running out of seats or nearing its expiry date
 * (IAD-005, IAD-006). Each is told once per event.
 */
@Injectable()
export class NoticesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly notifications: NotificationsService,
    private readonly people: PeopleService,
    private readonly clock: Clock,
  ) {}

  private get db(): EntityManager {
    return this.tenantDb.manager;
  }

  /** A plant went Offline or came back Online; whoever changed it knows. */
  async plantStatusChanged(
    plant: PlantRef,
    status: PlantStatus,
    note: string | null,
    actorId: string | null,
  ): Promise<void> {
    const offline = status === 'restricted';
    await this.notifications.notify(
      await this.people.withPermission('plant_status.return_to_service', plant.siteId),
      {
        kind: 'plant_status_changed',
        title: `${plant.assetId} is now ${PLANT_STATUS_LABELS[status]}`,
        body: `${plant.name}${note ? `: ${note}` : ''}.`,
        action: offline
          ? 'Keep it out of use until the cause is resolved, then return it to service.'
          : 'No action needed: it can be used again.',
        urgency: offline ? 'high' : 'normal',
        link: `/plant/${plant.id}`,
        entityType: 'plant',
        entityId: plant.id,
        siteId: plant.siteId,
      },
      [actorId],
    );
  }

  /**
   * Documents whose current version has come within its warning period, or
   * expired, since last looked at: those who manage documents at the site
   * are told once per version and state (DOC-005 and NTF-002).
   */
  async documentExpiry(): Promise<number> {
    const rows = (await this.db.query(
      `select s.version_id as "versionId", s.expires_on as "expiresOn",
              case when s.state = 'expired' then 'document_expired' else 'document_expiring' end as kind,
              p.id as "plantId", p.asset_id as "assetId", p.name as "plantName", p.site_id as "siteId",
              t.name as "typeName",
              exists (select 1 from corecheck.plant_type_required_documents r
                       where r.plant_type_id = p.plant_type_id
                         and r.document_type_id = t.id) as mandatory
         from corecheck.plant_document_states s
         join corecheck.plants p on p.id = s.plant_id and p.archived_at is null
         join corecheck.document_types t on t.id = s.document_type_id
        where s.state <> 'archived'
          and (s.state = 'expired' or (s.expires_soon and s.state <> 'rejected'))
          and not exists (
            select 1 from corecheck.notifications n
             where n.entity_id = s.version_id
               and n.kind = case when s.state = 'expired' then 'document_expired'
                                 else 'document_expiring' end)
        limit 200`,
    )) as Array<{
      versionId: string;
      expiresOn: string;
      kind: 'document_expired' | 'document_expiring';
      plantId: string;
      assetId: string;
      plantName: string;
      siteId: string;
      typeName: string;
      mandatory: boolean;
    }>;
    let told = 0;
    for (const row of rows) {
      const expired = row.kind === 'document_expired';
      const recipients = await this.people.withPermission('documents.manage', row.siteId);
      told += await this.notifications.notify(recipients, {
        kind: row.kind,
        title: expired
          ? `${row.typeName} for ${row.assetId} has expired`
          : `${row.typeName} for ${row.assetId} expires on ${row.expiresOn}`,
        body: `${row.plantName}.${
          row.mandatory
            ? expired
              ? ' It is mandatory for this plant type, so the plant cannot be used until a valid document is uploaded.'
              : ' It is mandatory for this plant type: the plant is restricted if it expires.'
            : ''
        }`,
        action: 'Upload the renewed document and have it verified.',
        urgency: expired ? (row.mandatory ? 'critical' : 'high') : row.mandatory ? 'high' : 'normal',
        link: `/plant/${row.plantId}?tab=documents`,
        entityType: 'document_version',
        entityId: row.versionId,
        siteId: row.siteId,
      });
    }
    return told;
  }

  /** Every licensed seat is in use and someone could not be activated (IAD-005). */
  async seatLimitReached(): Promise<void> {
    // Once a day at most: each refused activation would say the same again.
    const since = new Date(this.clock.now().getTime() - 24 * 60 * 60_000);
    const [{ recent }] = (await this.db.query(
      `select exists (select 1 from corecheck.notifications
                       where kind = 'seat_limit_reached' and created_at >= $1) as recent`,
      [since],
    )) as [{ recent: boolean }];
    if (recent) return;
    const [{ limit }] = (await this.db.query(
      `select seat_limit as limit from corecheck.organisations
        where id = corecheck.current_org_id()`,
    )) as [{ limit: number }];
    await this.notifications.notify(
      await this.people.withPermissionAnywhere('users.manage'),
      {
        kind: 'seat_limit_reached',
        title: `All ${limit} licensed seats are in use`,
        body: 'A user could not be activated because every licensed seat is taken.',
        action:
          'Deactivate a user who no longer needs access, or ask CoreCheck to raise the seat limit.',
        urgency: 'high',
        link: '/admin/users',
        entityType: 'organisation',
        entityId: this.tenantDb.orgId,
        siteId: null,
      },
    );
  }

  /**
   * The organisation's CoreCheck account expires within 30 days (IAD-006):
   * those who manage users are told once for that expiry date.
   */
  async organisationExpiring(): Promise<boolean> {
    const [org] = (await this.db.query(
      `select o.name, to_char(o.expires_on, 'YYYY-MM-DD') as "expiresOn",
              (o.expires_on - (now() at time zone o.time_zone)::date) as days
         from corecheck.organisations o
        where o.id = corecheck.current_org_id()`,
    )) as Array<{ name: string; expiresOn: string; days: number }>;
    if (!org || org.days < 0 || org.days > 30) return false;
    const [{ told }] = (await this.db.query(
      `select exists (select 1 from corecheck.notifications
                       where kind = 'organisation_expiring' and entity_id = $1
                         and body like '%' || $2 || '%') as told`,
      [this.tenantDb.orgId, org.expiresOn],
    )) as [{ told: boolean }];
    if (told) return false;
    await this.notifications.notify(await this.people.withPermissionAnywhere('users.manage'), {
      kind: 'organisation_expiring',
      title: `${org.name}'s CoreCheck account expires in ${org.days} day${org.days === 1 ? '' : 's'}`,
      body: `The account expires on ${org.expiresOn}. After that, CoreCheck becomes read-only for everyone in the organisation.`,
      action: 'Contact CoreCheck to renew before the expiry date.',
      urgency: org.days <= 7 ? 'critical' : 'high',
      link: '/profile',
      entityType: 'organisation',
      entityId: this.tenantDb.orgId,
      siteId: null,
    });
    return true;
  }
}
