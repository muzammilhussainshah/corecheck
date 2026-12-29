import { HttpStatus, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { z } from 'zod';
import {
  ERROR_CODES,
  type exportReportQuerySchema,
  REPORT_EXPORT_LIMITS,
  REPORT_FILTER_KEYS,
  REPORT_FILTERS,
  REPORT_KEYS,
  type ReportDefinition,
  type ReportFilterKey,
  type ReportFilterValues,
  type ReportKey,
  type ReportOption,
  type ReportOptions,
  type ReportPage,
  type ReportRecord,
  type reportQuerySchema,
  type ReportRow,
  REPORTS,
} from '@corecheck/shared';
import { AuditService, userActor } from '../audit/audit.service.js';
import { type CustomerAuth, fullName } from '../auth/auth-context.js';
import { Clock, dateInTimeZone } from '../common/clock.js';
import { AppException, forbidden, validationFailed } from '../common/errors.js';
import { SqlParams } from '../common/sql.js';
import { TenantDb } from '../database/db-context.js';
import type { FileOutput } from '../plants/plant-output.service.js';
import { writeReport } from './report-files.js';
import {
  PLANT_FILTER_SQL,
  REPORT_SOURCES,
  ReportContext,
} from './report-queries.js';

type PageQuery = z.output<typeof reportQuerySchema>;
type ExportQuery = z.output<typeof exportReportQuerySchema>;

/**
 * The standard reports (FRD 18). Every report runs through here, so
 * permission, site scope (RPT-002), filters (RPT-003) and the three export
 * formats (RPT-005) work the same way in each; a report itself is only its
 * tables, columns and filters (report-queries.ts).
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  private get db(): EntityManager {
    return this.tenantDb.manager;
  }

  private allowed(auth: CustomerAuth, report: ReportDefinition): boolean {
    return (
      auth.permissions.has('reports.view') &&
      report.permissions.every((code) => auth.permissions.has(code))
    );
  }

  private require(auth: CustomerAuth, key: ReportKey): ReportDefinition {
    const report = REPORTS[key];
    if (!this.allowed(auth, report)) throw forbidden();
    return report;
  }

  /** The reports this user may open. */
  catalogue(auth: CustomerAuth): ReportKey[] {
    return REPORT_KEYS.filter((key) => this.allowed(auth, REPORTS[key]));
  }

  /** The filters set, refusing any this report does not have. */
  private filtersOf(
    report: ReportDefinition,
    query: ReportFilterValues,
  ): Array<[ReportFilterKey, string]> {
    const set = REPORT_FILTER_KEYS.filter((key) => query[key]);
    const unknown = set.filter((key) => !report.filters.includes(key));
    if (unknown.length)
      throw validationFailed(
        unknown.map((field) => ({
          field,
          message: `${report.name} cannot be filtered by ${REPORT_FILTERS[field].label}.`,
        })),
      );
    return set.map((key) => [key, query[key]!]);
  }

  private prepare(
    auth: CustomerAuth,
    report: ReportDefinition,
    query: ReportFilterValues,
  ) {
    const source = REPORT_SOURCES[report.key];
    const ctx = new ReportContext(
      auth,
      dateInTimeZone(this.clock.now(), auth.org.timeZone),
    );
    const filters = this.filtersOf(report, query);
    const where = source.where?.(query, ctx) ?? [];
    if (!auth.orgWideScope)
      where.push(`p.site_id = any(${ctx.add([...auth.siteIds])}::uuid[])`);
    for (const [key, value] of filters) {
      const condition =
        key === 'from' || key === 'to'
          ? source.date &&
            (() =>
              `${source.date!(ctx)} ${key === 'from' ? '>=' : '<='} ${ctx.add(value)}::date`)
          : (source.filters?.[key] ?? PLANT_FILTER_SQL?.[key]);
      // A filter in the catalogue without SQL would silently do nothing.
      if (!condition)
        throw new Error(`Report ${report.key} has no SQL for ${key}.`);
      where.push(condition(value, ctx));
    }
    return {
      source,
      ctx,
      filters,
      tables: `from ${source.from} where ${where.length ? where.join(' and ') : 'true'}${
        source.groupBy ? ` group by ${source.groupBy}` : ''
      }`,
    };
  }

  private async rows(
    { source, ctx, tables }: ReturnType<ReportsService['prepare']>,
    limit: number,
    offset: number,
  ): Promise<ReportRow[]> {
    const select = [
      `${source.id} as "id"`,
      `${source.recordId ?? source.id} as "recordId"`,
      ...(typeof source.kind === 'string'
        ? []
        : [`${source.kind.sql} as "kind"`]),
      ...source.columns.map(
        (column, index) => `${column.sql?.(ctx) ?? 'null'} as "c${index}"`,
      ),
      ...Object.entries(source.extra ?? {}).map(
        ([name, sql]) => `${sql} as "${name}"`,
      ),
    ];
    const rows = (await this.db.query(
      `select ${select.join(', ')} ${tables}
        order by ${source.orderBy(ctx)}
        limit ${ctx.add(limit)} offset ${ctx.add(offset)}`,
      ctx.params.values,
    )) as Array<
      Record<string, string | boolean | null> & {
        id: string;
        recordId: string;
        kind?: ReportRecord['kind'];
      }
    >;
    return rows.map((row) => ({
      id: row.id,
      record: {
        kind: typeof source.kind === 'string' ? source.kind : row.kind!,
        id: row.recordId,
      },
      cells: source.columns.map((column, index) => {
        const value = row[`c${index}`] ?? null;
        return column.text ? column.text(value, row, ctx) : String(value ?? '');
      }),
    }));
  }

  async page(
    auth: CustomerAuth,
    key: ReportKey,
    { page, pageSize, ...query }: PageQuery,
  ): Promise<ReportPage> {
    const prepared = this.prepare(auth, this.require(auth, key), query);
    const [{ total }] = (await this.db.query(
      prepared.source.groupBy
        ? `select count(*)::int as total from (select 1 ${prepared.tables}) grouped`
        : `select count(*)::int as total ${prepared.tables}`,
      [...prepared.ctx.params.values],
    )) as [{ total: number }];
    return {
      columns: prepared.source.columns.map((column) => column.label),
      items: await this.rows(prepared, pageSize, (page - 1) * pageSize),
      total,
      page,
      pageSize,
    };
  }

  /** Exactly the records on screen, as a file (RPT-AC-02). */
  async export(
    auth: CustomerAuth,
    key: ReportKey,
    { format, ...query }: ExportQuery,
  ): Promise<FileOutput> {
    const report = this.require(auth, key);
    if (!auth.permissions.has('reports.export')) throw forbidden();
    const prepared = this.prepare(auth, report, query);
    const limit = REPORT_EXPORT_LIMITS[format];
    const rows = await this.rows(prepared, limit + 1, 0);
    // Never a silently shortened file: say so and let them filter. The reason
    // is the message itself, as a download has no form to show it beside.
    if (rows.length > limit)
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ERROR_CODES.VALIDATION_FAILED,
        format === 'pdf'
          ? `This report has more than ${limit.toLocaleString('en-GB')} rows, the most a PDF can hold. Add filters, or export to Excel or CSV.`
          : `This report has more than ${limit.toLocaleString('en-GB')} rows. Add filters, such as a date range, and export again.`,
      );

    const applied = await this.describe(auth, report, prepared.filters);
    const now = this.clock.now();
    const generated = new Intl.DateTimeFormat('en-GB', {
      timeZone: auth.org.timeZone,
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(now);
    const file = await writeReport(
      {
        name: report.name,
        about: [
          ['Organisation', auth.org.name],
          [
            'Filters',
            applied.map(([label, value]) => `${label}: ${value}`).join('; ') ||
              'None',
          ],
          ['Generated', `${generated} (${auth.org.timeZone})`],
          ['Generated by', `${fullName(auth)} (${auth.username})`],
          ['Records', String(rows.length)],
        ],
        columns: prepared.source.columns.map(({ label, width, number }) => ({
          label,
          width: width ?? 1,
          number: number ?? false,
        })),
        rows: rows.map((row) => row.cells),
      },
      format,
      `${key}-${dateInTimeZone(now, auth.org.timeZone)}`,
    );
    await this.audit.record(this.db, {
      scope: 'tenant',
      orgId: auth.orgId,
      actor: userActor(auth),
      action: 'report.exported',
      entityType: 'report',
      entityId: key,
      summary: `Exported ${report.name}: ${rows.length} records (${format.toUpperCase()})`,
      metadata: {
        count: rows.length,
        format,
        filters: Object.fromEntries(applied),
      },
    });
    return file;
  }

  /** The filters in words, for the file and the audit entry. */
  private async describe(
    auth: CustomerAuth,
    report: ReportDefinition,
    filters: Array<[ReportFilterKey, string]>,
  ): Promise<Array<[string, string]>> {
    const needsOptions = filters.some(
      ([key]) => REPORT_FILTERS[key].kind === 'option',
    );
    const options = needsOptions ? await this.options(auth, report.key) : {};
    return filters.map(([key, value]) => {
      const filter = REPORT_FILTERS[key];
      const list: readonly ReportOption[] =
        filter.kind === 'choice' ? filter.choices : (options[key] ?? []);
      const label =
        filter.kind === 'date' || filter.kind === 'text'
          ? value
          : (list.find((item) => item.value === value)?.label ??
            'a record that is not available');
      return [filter.label, label];
    });
  }

  /** What each record filter can be set to, within the user's scope. */
  async options(auth: CustomerAuth, key: ReportKey): Promise<ReportOptions> {
    const report = this.require(auth, key);
    const inScope = (column: string, params: SqlParams) =>
      auth.orgWideScope
        ? 'true'
        : `${column} = any(${params.add([...auth.siteIds])}::uuid[])`;
    const named = (table: string) => () =>
      `select id, name as label from corecheck.${table} order by name, id`;
    const people = (params: SqlParams) =>
      `select u.id, u.first_name || ' ' || u.last_name as label
         from corecheck.users u
        where ${
          auth.orgWideScope
            ? 'true'
            : `exists (select 1 from corecheck.user_sites us
                        where us.user_id = u.id and ${inScope('us.site_id', params)})`
        }
        order by label, u.id`;
    const queries: Partial<
      Record<ReportFilterKey, (params: SqlParams) => string>
    > = {
      siteId: (params) =>
        `select s.id, s.name as label from corecheck.sites s
          where ${inScope('s.id', params)} order by s.name, s.id`,
      areaId: (params) =>
        `select a.id, a.name || ' (' || s.name || ')' as label
           from corecheck.site_areas a join corecheck.sites s on s.id = a.site_id
          where ${inScope('a.site_id', params)} order by s.name, a.name, a.id`,
      plantTypeId: named('plant_types'),
      categoryId: named('plant_categories'),
      companyId: named('plant_companies'),
      disciplineId: named('disciplines'),
      documentTypeId: named('document_types'),
      templateId: named('check_templates'),
      assigneeTeamId: named('teams'),
      assigneeUserId: people,
      completedById: people,
    };
    const result: ReportOptions = {};
    // One at a time: they share the request's database connection.
    for (const filter of report.filters) {
      const build = queries[filter];
      if (!build) continue;
      const params = new SqlParams();
      const rows = (await this.db.query(
        build(params),
        params.values,
      )) as Array<{ id: string; label: string }>;
      result[filter] = rows.map((row) => ({ value: row.id, label: row.label }));
    }
    return result;
  }
}
