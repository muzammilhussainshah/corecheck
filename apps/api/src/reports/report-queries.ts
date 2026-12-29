import {
  CHECK_STATUS_LABELS,
  type CheckStatus,
  DEFECT_SEVERITY_LABELS,
  DEFECT_STATUS_LABELS,
  PLANT_COMPLIANCE_LABELS,
  PLANT_OWNERSHIP_LABELS,
  PLANT_STATUS_LABELS,
  type ReportFilterKey,
  type ReportFilterValues,
  type ReportKey,
  type ReportRecord,
  RESTRICTION_REASON_LABELS,
  TEMPLATE_PURPOSE_LABELS,
} from '@corecheck/shared';
import type { CustomerAuth } from '../auth/auth-context.js';
import { displayStatus } from '../checks/recurrence.js';
import { escapeLike, SqlParams } from '../common/sql.js';
import { COMPLIANCE_SQL } from '../plants/compliance.service.js';

/** What a query needs: parameters, added only once they are used. */
export class ReportContext {
  readonly params = new SqlParams();
  private tzParam: string | null = null;

  constructor(
    readonly auth: CustomerAuth,
    /** Today in the organisation's time zone. */
    readonly today: string,
  ) {}

  add(value: unknown): string {
    return this.params.add(value);
  }

  tz(): string {
    return (this.tzParam ??= `${this.add(this.auth.org.timeZone)}::text`);
  }
}

type Row = Record<string, string | boolean | null>;

export interface ReportColumn {
  label: string;
  /** SQL giving text (or a boolean). Left out: `text` reads other columns. */
  sql?: (ctx: ReportContext) => string;
  /** The text shown, from this column's value and the whole row. */
  text?: (value: string | boolean | null, row: Row, ctx: ReportContext) => string;
  /** Share of the page width in the PDF. */
  width?: number;
}

export interface ReportSource {
  kind: ReportRecord['kind'];
  /** SQL for the id of the record each row opens. */
  id: string;
  /** Tables; the plant is always aliased "p". */
  from: string;
  /** SQL date the date range filters on. */
  date: (ctx: ReportContext) => string;
  /** Always applied, before any filter. */
  where?: (filters: ReportFilterValues) => string[];
  /** Filters of this report beyond those on the plant. */
  filters?: Partial<
    Record<ReportFilterKey, (value: string, ctx: ReportContext) => string>
  >;
  /** Ends in a unique column, so pages never overlap. */
  orderBy: (ctx: ReportContext) => string;
  /** Values read by other columns' `text`, by name. */
  extra?: Record<string, string>;
  columns: ReportColumn[];
}

const labelled =
  (labels: Record<string, string>) =>
  (value: string | boolean | null): string =>
    typeof value === 'string' ? (labels[value] ?? value) : '';

/** Sorts correctly as text in a spreadsheet and reads the same everywhere. */
const moment = (expression: string) => (ctx: ReportContext) =>
  `to_char(${expression} at time zone ${ctx.tz()}, 'YYYY-MM-DD HH24:MI')`;
const day = (expression: string) => () =>
  `to_char(${expression}, 'YYYY-MM-DD')`;
const localDate = (expression: string, ctx: ReportContext) =>
  `(${expression} at time zone ${ctx.tz()})::date`;
const col = (expression: string) => () => expression;
const person = (alias: string) => col(`${alias}.first_name || ' ' || ${alias}.last_name`);
const yesNo = (value: string | boolean | null) => (value ? 'Yes' : 'No');

const contains = (expression: string) => (value: string, ctx: ReportContext) =>
  `${expression} ilike ${ctx.add(`%${escapeLike(value)}%`)}`;
const equals = (expression: string) => (value: string, ctx: ReportContext) =>
  `${expression} = ${ctx.add(value)}`;

const plantInDiscipline = (value: string, ctx: ReportContext) =>
  `exists (select 1 from corecheck.plant_disciplines pd
            where pd.plant_id = p.id and pd.discipline_id = ${ctx.add(value)})`;

/** Filters on the plant itself, the same in every report. */
export const PLANT_FILTER_SQL: ReportSource['filters'] = {
  siteId: equals('p.site_id'),
  areaId: equals('p.area_id'),
  plant: contains('p.name'),
  assetId: contains('p.asset_id'),
  plantNumber: contains('p.plant_number'),
  serialNumber: contains('p.serial_number'),
  plantTypeId: equals('p.plant_type_id'),
  categoryId: equals('p.category_id'),
  make: contains('p.make'),
  model: contains('p.model'),
  companyId: equals('p.company_id'),
  ownership: equals('p.ownership'),
  plantStatus: (value, ctx) =>
    value === 'archived'
      ? 'p.archived_at is not null'
      : `(p.archived_at is null and p.status = ${ctx.add(value)})`,
  disciplineId: plantInDiscipline,
};

const PLANT_JOINS = `
  join corecheck.plant_types pt on pt.id = p.plant_type_id
  join corecheck.sites s on s.id = p.site_id
  left join corecheck.site_areas ar on ar.id = p.area_id`;

/** The plant, as every check and Defect report shows it. */
const PLANT_COLUMNS: ReportColumn[] = [
  { label: 'System Asset ID', sql: col('p.asset_id'), width: 1.2 },
  { label: 'Plant name', sql: col('p.name'), width: 1.6 },
  { label: 'Site', sql: col('s.name'), width: 1.2 },
];

const checkRefSql = (alias: string) =>
  `'CHK-' || lpad(${alias}.ref_no::text, 6, '0')`;

const OPEN_WORK = `c.status in ('due', 'in_progress', 'returned')`;

const VERIFICATION_SQL = `
  case when vc.id is null or vc.status in ('cancelled', 'rejected') then 'Not started'
       when vc.status = 'completed' then 'Complete'
       when vc.status = 'submitted' then 'Awaiting approval'
       when vc.status = 'returned' then 'Returned'
       else 'In progress' end`;

export const REPORT_SOURCES: Record<ReportKey, ReportSource> = {
  'plant-register': {
    kind: 'plant',
    id: 'p.id',
    from: `corecheck.plants p ${PLANT_JOINS}
      join corecheck.plant_companies co on co.id = p.company_id
      left join corecheck.plant_categories ca on ca.id = p.category_id`,
    date: (ctx) => localDate('p.created_at', ctx),
    // As in the Plant Register: archived plant only when asked for.
    where: (filters) =>
      filters.plantStatus === 'archived' ? [] : ['p.archived_at is null'],
    filters: { compliance: equals(`(${COMPLIANCE_SQL})`) },
    orderBy: () => 'p.asset_id, p.id',
    columns: [
      { label: 'System Asset ID', sql: col('p.asset_id'), width: 1.2 },
      { label: 'Plant Number', sql: col('p.plant_number') },
      { label: 'Serial Number', sql: col('p.serial_number') },
      { label: 'Plant name', sql: col('p.name'), width: 1.6 },
      { label: 'Plant type', sql: col('pt.name'), width: 1.2 },
      { label: 'Category', sql: col('ca.name') },
      { label: 'Make', sql: col('p.make') },
      { label: 'Model', sql: col('p.model') },
      {
        label: 'Ownership',
        sql: col('p.ownership'),
        text: labelled(PLANT_OWNERSHIP_LABELS),
        width: 0.8,
      },
      { label: 'Owner/hire company', sql: col('co.name'), width: 1.2 },
      { label: 'Site', sql: col('s.name'), width: 1.2 },
      { label: 'Location/area', sql: col('ar.name') },
      {
        label: 'Disciplines',
        sql: col(`(select string_agg(di.name, ', ' order by di.name)
                     from corecheck.plant_disciplines pd
                     join corecheck.disciplines di on di.id = pd.discipline_id
                    where pd.plant_id = p.id)`),
      },
      {
        label: 'Status',
        sql: col(
          `case when p.archived_at is not null then 'archived' else p.status end`,
        ),
        text: labelled(PLANT_STATUS_LABELS),
        width: 1.2,
      },
      {
        label: 'Restriction reason',
        sql: col('p.restriction_reason'),
        text: labelled(RESTRICTION_REASON_LABELS),
      },
      {
        label: 'Document compliance',
        sql: col(COMPLIANCE_SQL),
        text: labelled(PLANT_COMPLIANCE_LABELS),
        width: 1.1,
      },
    ],
  },

  'check-history': {
    kind: 'check',
    id: 'c.id',
    from: `corecheck.checks c
      join corecheck.plants p on p.id = c.plant_id ${PLANT_JOINS}
      join corecheck.check_template_versions v on v.id = c.template_version_id
      join corecheck.check_templates tp on tp.id = v.template_id
      left join corecheck.users au on au.id = c.assignee_user_id
      left join corecheck.teams at on at.id = c.assignee_team_id
      left join corecheck.disciplines ad on ad.id = c.assignee_discipline_id
      left join corecheck.users su on su.id = c.submitted_by`,
    date: (ctx) =>
      `coalesce(${localDate('c.submitted_at', ctx)}, c.due_on, ${localDate('c.created_at', ctx)})`,
    filters: {
      templateId: equals('v.template_id'),
      // The same meaning as the Checks list: Overdue is open work past its
      // due date, and the stored status otherwise.
      checkStatus: (value, ctx) =>
        value === 'overdue'
          ? `(${OPEN_WORK} and c.due_on < ${ctx.add(ctx.today)}::date)`
          : `c.status = ${ctx.add(value)}`,
      result: (value) =>
        `(c.submitted_at is not null and jsonb_array_length(c.outcome_reasons) ${value === 'failed' ? '>' : '='} 0)`,
      assigneeUserId: equals('c.assignee_user_id'),
      assigneeTeamId: equals('c.assignee_team_id'),
      completedById: equals('c.submitted_by'),
      // Work given to the discipline, or on plant that belongs to it.
      disciplineId: (value, ctx) =>
        `(c.assignee_discipline_id = ${ctx.add(value)} or ${plantInDiscipline(value, ctx)})`,
    },
    orderBy: (ctx) =>
      `coalesce(c.submitted_at, c.due_on::timestamp at time zone ${ctx.tz()}, c.created_at) desc, c.ref_no desc, c.id`,
    extra: { dueOn: `to_char(c.due_on, 'YYYY-MM-DD')` },
    columns: [
      { label: 'Check', sql: col(checkRefSql('c')), width: 1.1 },
      { label: 'Template', sql: col('tp.name'), width: 1.6 },
      {
        label: 'Purpose',
        sql: col('tp.purpose'),
        text: labelled(TEMPLATE_PURPOSE_LABELS),
      },
      ...PLANT_COLUMNS,
      { label: 'Due', sql: day('c.due_on') },
      {
        label: 'Assigned to',
        sql: col(`concat_ws('; ', au.first_name || ' ' || au.last_name,
                            'Team ' || at.name, ad.name)`),
        text: (value) => String(value || 'Unassigned'),
        width: 1.3,
      },
      {
        label: 'Status',
        sql: col('c.status'),
        text: (value, row, ctx) =>
          CHECK_STATUS_LABELS[
            displayStatus(
              value as CheckStatus,
              row.dueOn as string | null,
              ctx.today,
            )
          ],
        width: 1.1,
      },
      { label: 'Submitted by', sql: person('su'), width: 1.2 },
      { label: 'Submitted', sql: moment('c.submitted_at'), width: 1.2 },
      { label: 'Completed', sql: moment('c.completed_at'), width: 1.2 },
      {
        label: 'Result',
        sql: col(`case when c.submitted_at is null then null
                       when jsonb_array_length(c.outcome_reasons) > 0 then 'Failed'
                       else 'Passed' end`),
        width: 0.8,
      },
      {
        label: 'Contributors',
        sql: col(`(select string_agg(distinct cu.first_name || ' ' || cu.last_name, ', ')
                     from corecheck.check_answers an
                     join corecheck.users cu on cu.id = an.answered_by
                    where an.check_id = c.id)`),
        width: 1.3,
      },
    ],
  },

  'defect-register': {
    kind: 'defect',
    id: 'd.id',
    from: `corecheck.defects d
      join corecheck.plants p on p.id = d.plant_id ${PLANT_JOINS}
      left join corecheck.checks sc on sc.id = d.check_id
      left join corecheck.checks vc on vc.id = d.verification_check_id
      left join corecheck.users ru on ru.id = d.raised_by
      left join corecheck.users au on au.id = d.assignee_user_id
      left join corecheck.users cl on cl.id = d.closed_by`,
    date: (ctx) => localDate('d.raised_at', ctx),
    filters: {
      defectStatus: (value, ctx) =>
        value === 'active'
          ? `d.status <> 'closed'`
          : `d.status = ${ctx.add(value)}`,
      severity: equals('d.severity'),
      assigneeUserId: equals('d.assignee_user_id'),
    },
    orderBy: () => 'd.raised_at desc, d.ref_no desc, d.id',
    columns: [
      {
        label: 'Defect',
        sql: col(`'DEF-' || lpad(d.ref_no::text, 6, '0')`),
        width: 1.1,
      },
      {
        label: 'Severity',
        sql: col('d.severity'),
        text: labelled(DEFECT_SEVERITY_LABELS),
        width: 0.8,
      },
      {
        label: 'Status',
        sql: col('d.status'),
        text: labelled(DEFECT_STATUS_LABELS),
        width: 0.9,
      },
      { label: 'Verification', sql: col(VERIFICATION_SQL) },
      { label: 'Failed question', sql: col('d.question_text'), width: 1.8 },
      ...PLANT_COLUMNS,
      {
        label: 'Source',
        sql: col(
          `case when d.check_id is null then 'Reception' else ${checkRefSql('sc')} end`,
        ),
        width: 1.1,
      },
      { label: 'Raised by', sql: person('ru'), width: 1.2 },
      { label: 'Raised', sql: moment('d.raised_at'), width: 1.2 },
      { label: 'Assigned to', sql: person('au'), width: 1.2 },
      {
        label: 'Keeps plant Offline',
        sql: col('d.restricts_plant'),
        text: yesNo,
        width: 0.8,
      },
      { label: 'Corrective action', sql: col('d.corrective_action'), width: 1.8 },
      { label: 'Closed by', sql: person('cl'), width: 1.2 },
      { label: 'Closed', sql: moment('d.closed_at'), width: 1.2 },
    ],
  },
};
