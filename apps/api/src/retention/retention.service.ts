import { HttpStatus, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { z } from 'zod';
import {
  COLD_KIND_LABELS,
  COLD_KINDS,
  type ColdCounts,
  type ColdKind,
  type ColdRecord,
  ERROR_CODES,
  type exportColdQuerySchema,
  type listColdQuerySchema,
  type Paginated,
  REPORT_EXPORT_LIMITS,
  type RetentionSettings,
} from '@corecheck/shared';
import { AuditService, userActor } from '../audit/audit.service.js';
import { type CustomerAuth, fullName } from '../auth/auth-context.js';
import { Clock, dateInTimeZone } from '../common/clock.js';
import { AppException, notFound } from '../common/errors.js';
import { escapeLike, SqlParams } from '../common/sql.js';
import { TenantDb } from '../database/db-context.js';
import type { FileOutput } from '../plants/plant-output.service.js';
import { writeReport } from '../reports/report-files.js';
import { COLD_SOURCES, dueCondition } from './cold-sources.js';

type ListQuery = z.output<typeof listColdQuerySchema>;
type ExportQuery = z.output<typeof exportColdQuerySchema>;

/** Records marked in one statement, so no lock is held for long. */
const MOVE_BATCH = 2000;

/**
 * Retention and cold storage (AUD-005 to AUD-008). Nothing is deleted: a
 * record past the period is marked, leaves the everyday lists and reports,
 * and can be found, read, exported and retrieved here.
 */
@Injectable()
export class RetentionService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  private get db(): EntityManager {
    return this.tenantDb.manager;
  }

  // -------------------------------------------------------------- settings

  /** The setting, and what it means now; `years` previews another period. */
  async settings(years?: number): Promise<RetentionSettings> {
    const current = await this.years();
    return {
      years: current,
      due: await this.count((kind, params) =>
        dueCondition(
          kind,
          params.add(this.clock.now()),
          `${params.add(years ?? current)}::int`,
        ),
      ),
      stored: await this.count(() => 'r.cold_stored_at is not null'),
    };
  }

  async setYears(
    auth: CustomerAuth,
    years: number,
  ): Promise<RetentionSettings> {
    const before = await this.years();
    if (before !== years) {
      await this.db.query(
        `update corecheck.organisations set retention_years = $1
          where id = corecheck.current_org_id()`,
        [years],
      );
      await this.audit.record(this.db, {
        scope: 'tenant',
        orgId: auth.orgId,
        actor: userActor(auth),
        action: 'retention.changed',
        entityType: 'organisation',
        entityId: auth.orgId,
        summary: `Changed data retention from ${before} to ${years} years`,
        before: { years: before },
        after: { years },
      });
    }
    return this.settings();
  }

  // ---------------------------------------------------------- cold records

  async list(
    auth: CustomerAuth,
    query: ListQuery,
  ): Promise<Paginated<ColdRecord>> {
    const { params, from } = this.coldFrom(auth, query);
    const [{ total }] = (await this.db.query(
      `select count(*)::int as total ${from}`,
      params.values,
    )) as [{ total: number }];
    const items = await this.rows(
      query.kind,
      from,
      params,
      query.pageSize,
      (query.page - 1) * query.pageSize,
    );
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  /** Brings a record back into everyday use (AUD-007). */
  async retrieve(
    auth: CustomerAuth,
    kind: ColdKind,
    id: string,
  ): Promise<void> {
    const { params, from } = this.coldFrom(auth, { kind });
    const [record] = await this.rows(
      kind,
      `${from} and r.id = ${params.add(id)}`,
      params,
      1,
      0,
    );
    if (!record) throw notFound('Record');
    const now = this.clock.now();
    await this.db.query(
      `update corecheck.${COLD_SOURCES[kind].table}
          set cold_stored_at = null, cold_retrieved_at = $2 where id = $1`,
      [id, now],
    );
    // A plant comes back with its documents (AUD-008).
    if (kind === 'plant')
      await this.db.query(
        `update corecheck.plant_document_versions v
            set cold_stored_at = null, cold_retrieved_at = $2
           from corecheck.plant_documents d
          where d.current_version_id = v.id and d.plant_id = $1
            and v.cold_stored_at is not null`,
        [id, now],
      );
    await this.audit.record(this.db, {
      scope: 'tenant',
      orgId: auth.orgId,
      actor: userActor(auth),
      action: 'cold_storage.retrieved',
      // Kept with the record, so its own history shows it too.
      entityType: kind === 'document' ? 'plant' : kind,
      entityId: kind === 'document' ? record.plant.id : id,
      summary: `Retrieved ${record.ref} ${record.title} from cold storage`,
      metadata: { kind, id, coldStoredAt: record.coldStoredAt },
    });
  }

  async export(
    auth: CustomerAuth,
    { format, ...query }: ExportQuery,
  ): Promise<FileOutput> {
    const { params, from } = this.coldFrom(auth, query);
    const limit = REPORT_EXPORT_LIMITS[format];
    const items = await this.rows(query.kind, from, params, limit + 1, 0);
    if (items.length > limit)
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ERROR_CODES.VALIDATION_FAILED,
        `There are more than ${limit.toLocaleString('en-GB')} records. Search for fewer and export again.`,
      );
    const { timeZone } = auth.org;
    const day = (value: string) => dateInTimeZone(new Date(value), timeZone);
    const now = this.clock.now();
    const label = COLD_KIND_LABELS[query.kind];
    const file = await writeReport(
      {
        name: `Cold storage - ${label}`,
        about: [
          ['Organisation', auth.org.name],
          ['Filters', query.search ? `Search: ${query.search}` : 'None'],
          ['Generated', `${dateInTimeZone(now, timeZone)} (${timeZone})`],
          ['Generated by', `${fullName(auth)} (${auth.username})`],
          ['Records', String(items.length)],
        ],
        columns: (
          [
            ['Reference', 1.2],
            ['Details', 2],
            ['System Asset ID', 1.1],
            ['Plant', 1.6],
            ['Site', 1.2],
            ['Finished', 1],
            ['Moved to cold storage', 1],
            ['Files', 0.6],
          ] as const
        ).map(([name, width]) => ({
          label: name,
          width,
          number: name === 'Files',
        })),
        rows: items.map((item) => [
          item.ref,
          item.title,
          item.plant.assetId,
          item.plant.name,
          item.site,
          day(item.finishedAt),
          day(item.coldStoredAt),
          String(item.files),
        ]),
      },
      format,
      `cold-storage-${query.kind}s-${dateInTimeZone(now, timeZone)}`,
    );
    await this.audit.record(this.db, {
      scope: 'tenant',
      orgId: auth.orgId,
      actor: userActor(auth),
      action: 'cold_storage.exported',
      entityType: 'cold_storage',
      summary: `Exported cold storage (${label}): ${items.length} records (${format.toUpperCase()})`,
      metadata: { count: items.length, format, kind: query.kind },
    });
    return file;
  }

  // ------------------------------------------------------------- daily run

  /**
   * Marks one batch per kind of record past the period; returns how many of
   * each. Run again until nothing is moved. Safe to repeat or interrupt.
   */
  async moveBatch(): Promise<ColdCounts> {
    const years = await this.years();
    const now = this.clock.now();
    const moved = {} as ColdCounts;
    for (const kind of COLD_KINDS) {
      const { table, joins } = COLD_SOURCES[kind];
      const rows = (await this.db.query(
        `with due as (
           select r.id from corecheck.${table} r ${joins}
            where ${dueCondition(kind, '$1', '$2::int')}
            limit ${MOVE_BATCH} for update of r skip locked),
         done as (
           update corecheck.${table} t set cold_stored_at = $1
             from due where t.id = due.id returning t.id)
         select count(*)::int as count from done`,
        [now, years],
      )) as [{ count: number }];
      moved[kind] = rows[0].count;
    }
    return moved;
  }

  recordRun(moved: ColdCounts): Promise<void> {
    const total = COLD_KINDS.reduce((sum, kind) => sum + moved[kind], 0);
    return this.audit.record(this.db, {
      scope: 'tenant',
      orgId: this.tenantDb.orgId,
      actor: { type: 'system', id: null, name: 'Data retention' },
      action: 'cold_storage.moved',
      entityType: 'cold_storage',
      summary: `Moved ${total} ${total === 1 ? 'record' : 'records'} past the retention period to cold storage`,
      metadata: { ...moved },
    });
  }

  // ---------------------------------------------------------------- shared

  private async years(): Promise<number> {
    const [{ years }] = (await this.db.query(
      `select retention_years as years from corecheck.organisations
        where id = corecheck.current_org_id()`,
    )) as [{ years: number }];
    return years;
  }

  private async count(
    condition: (kind: ColdKind, params: SqlParams) => string,
  ): Promise<ColdCounts> {
    const counts = {} as ColdCounts;
    for (const kind of COLD_KINDS) {
      const params = new SqlParams();
      const { table, joins } = COLD_SOURCES[kind];
      const [row] = (await this.db.query(
        `select count(*)::int as count from corecheck.${table} r ${joins}
          where ${condition(kind, params)}`,
        params.values,
      )) as [{ count: number }];
      counts[kind] = row.count;
    }
    return counts;
  }

  /** Cold records of one kind at the user's sites. */
  private coldFrom(
    auth: CustomerAuth,
    query: Pick<ListQuery, 'kind' | 'search'>,
  ) {
    const params = new SqlParams();
    const source = COLD_SOURCES[query.kind];
    const where = ['r.cold_stored_at is not null'];
    if (!auth.orgWideScope)
      where.push(`p.site_id = any(${params.add([...auth.siteIds])}::uuid[])`);
    if (query.search) {
      const term = params.add(`%${escapeLike(query.search)}%`);
      where.push(
        `(${source.ref} ilike ${term} or ${source.title} ilike ${term}
          or p.asset_id ilike ${term} or p.name ilike ${term})`,
      );
    }
    return {
      params,
      from: `from corecheck.${source.table} r ${source.joins}
        join corecheck.sites s on s.id = p.site_id
        where ${where.join(' and ')}`,
    };
  }

  private async rows(
    kind: ColdKind,
    from: string,
    params: SqlParams,
    limit: number,
    offset: number,
  ): Promise<ColdRecord[]> {
    const source = COLD_SOURCES[kind];
    const rows = (await this.db.query(
      `select r.id, ${source.ref} as ref, ${source.title} as title,
              json_build_object('id', p.id, 'assetId', p.asset_id, 'name', p.name) as plant,
              s.name as site, ${source.finishedAt} as "finishedAt",
              r.cold_stored_at as "coldStoredAt", ${source.files} as files
         ${from}
        order by ${source.finishedAt} desc, r.id
        limit ${params.add(limit)} offset ${params.add(offset)}`,
      params.values,
    )) as Array<
      Omit<ColdRecord, 'kind' | 'finishedAt' | 'coldStoredAt'> & {
        finishedAt: Date;
        coldStoredAt: Date;
      }
    >;
    return rows.map((row) => ({
      ...row,
      kind,
      finishedAt: row.finishedAt.toISOString(),
      coldStoredAt: row.coldStoredAt.toISOString(),
    }));
  }
}
