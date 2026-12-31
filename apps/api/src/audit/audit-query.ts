import type { EntityManager } from 'typeorm';
import type { z } from 'zod';
import {
  AUDIT_CATEGORIES,
  type AuditEvent,
  type AuditView,
  type listAuditQuerySchema,
  type Paginated,
} from '@corecheck/shared';
import { escapeLike, SqlParams } from '../common/sql.js';

type AuditQuery = z.output<typeof listAuditQuerySchema>;

/** What part of the organisation's history a user may read. */
export interface AuditAccess {
  view?: AuditView;
  /** Limits operational entries to these sites, and the user's own. */
  sites?: { userId: string; siteIds: readonly string[] };
}

interface AuditRow {
  id: string;
  occurredAt: Date;
  actorType: AuditEvent['actorType'];
  actorName: string | null;
  organisationName: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  summary: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  total: string;
}

/** Entries about these records belong to the site of the record's plant. */
const SITE_RECORDS: Record<string, string> = {
  plant: 'select p.id::text from corecheck.plants p where',
  check:
    'select r.id::text from corecheck.checks r join corecheck.plants p on p.id = r.plant_id where',
  defect:
    'select r.id::text from corecheck.defects r join corecheck.plants p on p.id = r.plant_id where',
  schedule:
    'select r.id::text from corecheck.check_schedules r join corecheck.plants p on p.id = r.plant_id where',
};

const accessConditions = (
  { view, sites }: AuditAccess,
  params: SqlParams,
): string[] => {
  const where: string[] = [];
  if (view) {
    const keys = AUDIT_CATEGORIES.filter((c) => c.view === view).map(
      (c) => c.key,
    );
    where.push(
      `split_part(e.action, '.', 1) = any(${params.add(keys)}::text[])`,
    );
  }
  if (view === 'operational')
    // Work on a check, Defect or schedule is also written to its plant's
    // history; one list needs it once.
    where.push(
      `not (e.entity_type = 'plant'
            and split_part(e.action, '.', 1) in ('check', 'defect', 'schedule'))`,
    );
  if (sites) {
    const ids = `${params.add(sites.siteIds)}::uuid[]`;
    const own = `e.actor_id = ${params.add(sites.userId)}`;
    const types = Object.keys(SITE_RECORDS)
      .map((type) => `'${type}'`)
      .join(', ');
    // Imports and exports span sites, so only the user's own are shown.
    where.push(
      `(${Object.entries(SITE_RECORDS)
        .map(
          ([type, records]) =>
            `(e.entity_type = '${type}' and e.entity_id in (${records} p.site_id = any(${ids})))`,
        )
        .join(' or ')}
        or (coalesce(e.entity_type, '') not in (${types}) and ${own}))`,
    );
  }
  return where;
};

/**
 * A page of audit history, newest first. Row-level security already limits
 * the rows to what the calling role may see (the organisation's tenant events,
 * or platform events for staff); `timeZone` decides which calendar day the
 * from/to filters mean. `entity` narrows it to one record's history, such as
 * a plant's (PLR-003).
 */
export const listAuditEvents = async (
  manager: EntityManager,
  query: AuditQuery,
  timeZone: string,
  entity?: { type: string; id: string },
  access: AuditAccess = {},
): Promise<Paginated<AuditEvent>> => {
  const params = new SqlParams();
  const where = accessConditions(access, params);

  if (entity) {
    where.push(
      `e.entity_type = ${params.add(entity.type)} and e.entity_id = ${params.add(entity.id)}`,
    );
  }

  if (query.category) {
    where.push(
      `e.action like ${params.add(`${escapeLike(query.category)}.%`)}`,
    );
  }
  if (query.search) {
    const term = params.add(`%${escapeLike(query.search)}%`);
    where.push(`(e.summary ilike ${term} or e.actor_name ilike ${term})`);
  }
  if (query.from || query.to) {
    const tz = `${params.add(timeZone)}::text`;
    if (query.from) {
      where.push(
        `e.occurred_at >= (${params.add(query.from)}::date)::timestamp at time zone ${tz}`,
      );
    }
    if (query.to) {
      where.push(
        `e.occurred_at < (${params.add(query.to)}::date + 1)::timestamp at time zone ${tz}`,
      );
    }
  }

  const limit = params.add(query.pageSize);
  const offset = params.add((query.page - 1) * query.pageSize);
  const rows = (await manager.query(
    `select e.id::text as id, e.occurred_at as "occurredAt", e.actor_type as "actorType",
            e.actor_name as "actorName", o.name as "organisationName", e.action,
            e.entity_type as "entityType", e.entity_id as "entityId", e.summary,
            e.before, e.after, e.metadata, count(*) over () as total
       from corecheck.audit_events e
       left join corecheck.organisations o on o.id = e.org_id
      ${where.length ? `where ${where.join(' and ')}` : ''}
      order by e.occurred_at desc, e.id desc
      limit ${limit} offset ${offset}`,
    params.values,
  )) as AuditRow[];

  return {
    items: rows.map(({ total: _total, occurredAt, ...row }) => ({
      ...row,
      occurredAt: occurredAt.toISOString(),
    })),
    total: rows.length ? Number(rows[0]!.total) : 0,
    page: query.page,
    pageSize: query.pageSize,
  };
};
