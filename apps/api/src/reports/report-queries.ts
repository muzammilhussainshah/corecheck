import {
  CHECK_STATUS_LABELS,
  type CheckStatus,
  DEFECT_SEVERITY_LABELS,
  DEFECT_STATUS_LABELS,
  DOCUMENT_STATE_LABELS,
  HISTORY_ACTIVITY_LABELS,
  PLANT_COMPLIANCE_LABELS,
  PLANT_OWNERSHIP_LABELS,
  PLANT_STATUS_LABELS,
  RECEPTION_STATUS_LABELS,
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
  private dayParam: string | null = null;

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

  /** Today, as an SQL date. */
  day(): string {
    return (this.dayParam ??= `${this.add(this.today)}::date`);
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
  /** A count, written to Excel as a number so it can be added up. */
  number?: boolean;
}

export interface ReportSource {
  /** What a row opens; SQL when that differs from row to row. */
  kind: ReportRecord['kind'] | { sql: string };
  /** SQL for an id unique in the report. */
  id: string;
  /** SQL for the id of the record each row opens; left out: the same. */
  recordId?: string;
  /** Tables; the plant is always aliased "p". */
  from: string;
  /** SQL date the date range filters on, for reports that have one. */
  date?: (ctx: ReportContext) => string;
  /** Always applied, before any filter. */
  where?: (filters: ReportFilterValues, ctx: ReportContext) => string[];
  /** SQL to group by, for a report that counts records. */
  groupBy?: string;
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

const DEFECT_REF = `'DEF-' || lpad(d.ref_no::text, 6, '0')`;

/** Whole days between two SQL dates, as text. */
const days = (from: string, to: string) => `((${to}) - (${from}))::text`;

const OPEN_WORK = `c.status in ('due', 'in_progress', 'returned')`;

const VERIFICATION_SQL = `
  case when vc.id is null or vc.status in ('cancelled', 'rejected') then 'Not started'
       when vc.status = 'completed' then 'Complete'
       when vc.status = 'submitted' then 'Awaiting approval'
       when vc.status = 'returned' then 'Returned'
       else 'In progress' end`;

// Records in cold storage are listed there, not in reports (AUD-006).
const CHECK_TABLES = `corecheck.checks c
  join corecheck.plants p on p.id = c.plant_id and c.cold_stored_at is null ${PLANT_JOINS}
  join corecheck.check_template_versions v on v.id = c.template_version_id
  join corecheck.check_templates tp on tp.id = v.template_id
  left join corecheck.users au on au.id = c.assignee_user_id
  left join corecheck.teams at on at.id = c.assignee_team_id
  left join corecheck.disciplines ad on ad.id = c.assignee_discipline_id
  left join corecheck.users su on su.id = c.submitted_by`;

const FAILED = `(c.submitted_at is not null and jsonb_array_length(c.outcome_reasons) > 0)`;

/** When a check counts in a period: submitted, else due, else created. */
const checkDate = (ctx: ReportContext) =>
  `coalesce(${localDate('c.submitted_at', ctx)}, c.due_on, ${localDate('c.created_at', ctx)})`;

/** The same meanings as the Checks list and the dashboard (DSH-AC-01). */
const overdue = (ctx: ReportContext) =>
  `(${OPEN_WORK} and c.due_on < ${ctx.day()})`;
const dueNotOverdue = (ctx: ReportContext) =>
  `(${OPEN_WORK} and (c.due_on is null or c.due_on >= ${ctx.day()}))`;

const CHECK_FILTER_SQL: ReportSource['filters'] = {
  templateId: equals('v.template_id'),
  purpose: equals('tp.purpose'),
  checkStatus: (value, ctx) =>
    value === 'overdue' ? overdue(ctx) : `c.status = ${ctx.add(value)}`,
  result: (value) =>
    value === 'failed'
      ? FAILED
      : `(c.submitted_at is not null and jsonb_array_length(c.outcome_reasons) = 0)`,
  assigneeUserId: equals('c.assignee_user_id'),
  assigneeTeamId: equals('c.assignee_team_id'),
  completedById: equals('c.submitted_by'),
  // Work given to the discipline, or on plant that belongs to it.
  disciplineId: (value, ctx) =>
    `(c.assignee_discipline_id = ${ctx.add(value)} or ${plantInDiscipline(value, ctx)})`,
};

const CHECK_COLUMNS: ReportColumn[] = [
  { label: 'Check', sql: col(checkRefSql('c')), width: 1.1 },
  { label: 'Template', sql: col('tp.name'), width: 1.6 },
  {
    label: 'Purpose',
    sql: col('tp.purpose'),
    text: labelled(TEMPLATE_PURPOSE_LABELS),
  },
  ...PLANT_COLUMNS,
];
const DUE_COLUMN: ReportColumn = { label: 'Due', sql: day('c.due_on') };
const ASSIGNED_COLUMN: ReportColumn = {
  label: 'Assigned to',
  sql: col(`concat_ws('; ', au.first_name || ' ' || au.last_name,
                      'Team ' || at.name, ad.name)`),
  text: (value) => String(value || 'Unassigned'),
  width: 1.3,
};
/** Needs CHECK_EXTRA: Overdue is worked out from the due date. */
const CHECK_STATUS_COLUMN: ReportColumn = {
  label: 'Status',
  sql: col('c.status'),
  text: (value, row, ctx) =>
    CHECK_STATUS_LABELS[
      displayStatus(value as CheckStatus, row.dueOn as string | null, ctx.today)
    ],
  width: 1.1,
};
const CHECK_EXTRA = { dueOn: `to_char(c.due_on, 'YYYY-MM-DD')` };
const SUBMITTED_COLUMNS: ReportColumn[] = [
  { label: 'Submitted by', sql: person('su'), width: 1.2 },
  { label: 'Submitted', sql: moment('c.submitted_at'), width: 1.2 },
];
const COMPLETED_COLUMN: ReportColumn = {
  label: 'Completed',
  sql: moment('c.completed_at'),
  width: 1.2,
};
const RESULT_COLUMN: ReportColumn = {
  label: 'Result',
  sql: col(`case when c.submitted_at is null then null
                 when jsonb_array_length(c.outcome_reasons) > 0 then 'Failed'
                 else 'Passed' end`),
  width: 0.8,
};
const CONTRIBUTORS_COLUMN: ReportColumn = {
  label: 'Contributors',
  sql: col(`(select string_agg(distinct cu.first_name || ' ' || cu.last_name, ', ')
               from corecheck.check_answers an
               join corecheck.users cu on cu.id = an.answered_by
              where an.check_id = c.id)`),
  width: 1.3,
};
const WAITING_COLUMN: ReportColumn = {
  label: 'Progress',
  sql: col(`case c.status when 'due' then 'Not started'
                          when 'returned' then 'Returned for correction'
                          else 'In progress' end`),
};

const DEFECT_TABLES = `corecheck.defects d
  join corecheck.plants p on p.id = d.plant_id and d.cold_stored_at is null ${PLANT_JOINS}
  left join corecheck.checks sc on sc.id = d.check_id
  left join corecheck.checks vc on vc.id = d.verification_check_id
  left join corecheck.users ru on ru.id = d.raised_by
  left join corecheck.users au on au.id = d.assignee_user_id
  left join corecheck.users cl on cl.id = d.closed_by`;
const DEFECT_FILTER_SQL: ReportSource['filters'] = {
  defectStatus: (value, ctx) =>
    value === 'active'
      ? `d.status <> 'closed'`
      : `d.status = ${ctx.add(value)}`,
  severity: equals('d.severity'),
  assigneeUserId: equals('d.assignee_user_id'),
};
const DEFECT_COLUMN: ReportColumn = {
  label: 'Defect',
  sql: col(DEFECT_REF),
  width: 1.1,
};
const SEVERITY_COLUMN: ReportColumn = {
  label: 'Severity',
  sql: col('d.severity'),
  text: labelled(DEFECT_SEVERITY_LABELS),
  width: 0.8,
};
const DEFECT_STATUS_COLUMN: ReportColumn = {
  label: 'Status',
  sql: col('d.status'),
  text: labelled(DEFECT_STATUS_LABELS),
  width: 0.9,
};
const VERIFICATION_COLUMN: ReportColumn = {
  label: 'Verification',
  sql: col(VERIFICATION_SQL),
};
const QUESTION_COLUMN: ReportColumn = {
  label: 'Failed question',
  sql: col('d.question_text'),
  width: 1.8,
};
const RAISED_COLUMNS: ReportColumn[] = [
  {
    label: 'Source',
    sql: col(
      `case when d.check_id is null then 'Reception' else ${checkRefSql('sc')} end`,
    ),
    width: 1.1,
  },
  { label: 'Raised by', sql: person('ru'), width: 1.2 },
  { label: 'Raised', sql: moment('d.raised_at'), width: 1.2 },
];
const DEFECT_ASSIGNED_COLUMN: ReportColumn = {
  label: 'Assigned to',
  sql: person('au'),
  width: 1.2,
};
const KEEPS_OFFLINE_COLUMN: ReportColumn = {
  label: 'Keeps plant Offline',
  sql: col('d.restricts_plant'),
  text: yesNo,
  width: 0.8,
};
const ACTION_COLUMN: ReportColumn = {
  label: 'Corrective action',
  sql: col('d.corrective_action'),
  width: 1.8,
};
const CLOSED_COLUMNS: ReportColumn[] = [
  { label: 'Closed by', sql: person('cl'), width: 1.2 },
  { label: 'Closed', sql: moment('d.closed_at'), width: 1.2 },
];

const DOCUMENT_TABLES = `corecheck.plant_documents d
  join corecheck.plant_document_states ds on ds.document_id = d.id
  join corecheck.plant_document_versions dv on dv.id = d.current_version_id
    and dv.cold_stored_at is null
  join corecheck.document_types dt on dt.id = d.document_type_id
  join corecheck.plants p on p.id = d.plant_id ${PLANT_JOINS}
  left join corecheck.users uu on uu.id = dv.uploaded_by
  left join corecheck.users vu on vu.id = dv.verified_by`;
/** Unverified documents expire too, so both states count (as the list). */
const EXPIRES_SOON = `(ds.expires_soon and ds.state in ('approaching_expiry', 'awaiting_verification'))`;
const DOCUMENT_COLUMNS: ReportColumn[] = [
  { label: 'Document type', sql: col('dt.name'), width: 1.5 },
  ...PLANT_COLUMNS,
  { label: 'Reference', sql: col('dv.reference'), width: 1.2 },
  {
    label: 'Status',
    sql: col('ds.state'),
    text: labelled(DOCUMENT_STATE_LABELS),
    width: 1.1,
  },
];

const PLANT_STATUS_COLUMN: ReportColumn = {
  label: 'Plant status',
  sql: col(
    `case when p.archived_at is not null then 'archived' else p.status end`,
  ),
  text: labelled(PLANT_STATUS_LABELS),
  width: 1.2,
};

/**
 * Every status plant has had. Registration comes from the plant itself, as
 * imported plant has no audit entry of its own; the rest from the audit
 * history, which cannot be changed.
 */
const STATUS_CHANGES = `(
  select 'added-' || pl.id as id, pl.id as plant_id, pl.created_at as at,
         'pending_reception' as status, null as reason, 'Registered' as note,
         cu.first_name || ' ' || cu.last_name as by_name
    from corecheck.plants pl
    left join corecheck.users cu on cu.id = pl.created_by
  union all
  select 'event-' || e.id, pl.id, e.occurred_at,
         case e.action when 'plant.archived' then 'archived'
                       when 'plant.restored' then 'restored'
                       when 'reception.submitted' then 'awaiting_approval'
                       when 'reception.returned' then 'pending_reception'
                       else e.after->>'status' end,
         e.after->>'restrictionReason',
         case e.action when 'reception.submitted' then 'Reception submitted'
                       when 'reception.returned' then 'Reception returned: ' || (e.metadata->>'comment')
                       else e.after->>'note' end,
         e.actor_name
    from corecheck.audit_events e
    join corecheck.plants pl on pl.id::text = e.entity_id
   where e.entity_type = 'plant'
     and (e.action in ('plant.approved', 'plant.restricted', 'plant.returned_to_service',
                       'plant.archived', 'plant.restored', 'reception.returned')
          -- With anything still missing the plant is restricted instead,
          -- which has its own entry.
          or (e.action = 'reception.submitted'
              and e.metadata->>'outcome' = 'awaiting_approval'
              and jsonb_array_length(coalesce(e.metadata->'reasons', '[]'::jsonb)) = 0))
)`;

const HISTORY = `(
  select 'check-' || c.id as id, 'check' as kind, c.id as record_id, c.plant_id,
         c.submitted_at as at, tp.purpose as activity, ${checkRefSql('c')} as ref,
         tp.name as details, su.first_name || ' ' || su.last_name as by_name,
         case when jsonb_array_length(c.outcome_reasons) > 0 then 'Failed' else 'Passed' end as outcome
    from corecheck.checks c
    join corecheck.check_template_versions v on v.id = c.template_version_id
    join corecheck.check_templates tp on tp.id = v.template_id
    left join corecheck.users su on su.id = c.submitted_by
   where c.submitted_at is not null and c.status <> 'cancelled'
     and c.cold_stored_at is null
     and tp.purpose in ('technical', 'maintenance', 'defect_verification')
  union all
  select 'event-' || e.id, 'defect', d.id, d.plant_id, e.occurred_at, 'defect',
         ${DEFECT_REF}, e.summary, e.actor_name,
         case e.action when 'defect.raised' then 'Raised'
                       when 'defect.work_recorded' then 'Work recorded'
                       when 'defect.reopened' then 'Reopened'
                       else 'Closed' end
    from corecheck.audit_events e
    join corecheck.defects d on d.id::text = e.entity_id
   where e.entity_type = 'defect' and d.cold_stored_at is null
     and e.action in ('defect.raised', 'defect.work_recorded', 'defect.closed', 'defect.reopened')
  union all
  select 'event-' || e.id, 'plant_history', pl.id, pl.id, e.occurred_at, 'service',
         null, coalesce(e.after->>'note', e.summary), e.actor_name,
         case e.action when 'plant.restricted' then 'Taken out of service'
                       when 'plant.approved' then 'Approved for use'
                       else 'Returned to service' end
    from corecheck.audit_events e
    join corecheck.plants pl on pl.id::text = e.entity_id
   where e.entity_type = 'plant'
     and e.action in ('plant.restricted', 'plant.returned_to_service', 'plant.approved')
)`;

const count = (label: string, condition: (ctx: ReportContext) => string) => ({
  label,
  sql: (ctx: ReportContext) =>
    `(count(*) filter (where ${condition(ctx)}))::text`,
  width: 0.8,
  number: true,
});
const percent = (part: string, whole: string) =>
  `round(100.0 * count(*) filter (where ${part})
         / nullif(count(*) filter (where ${whole}), 0)) || '%'`;

export const REPORT_SOURCES: Record<ReportKey, ReportSource> = {
  'plant-register': {
    kind: 'plant',
    id: 'p.id',
    from: `(select * from corecheck.plants where cold_stored_at is null) p ${PLANT_JOINS}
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
      { ...PLANT_STATUS_COLUMN, label: 'Status' },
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

  'plant-reception': {
    kind: 'plant_reception',
    id: 'coalesce(rc.id, p.id)',
    recordId: 'p.id',
    from: `(select * from corecheck.plants where cold_stored_at is null) p ${PLANT_JOINS}
      left join corecheck.reception_checks rc on rc.plant_id = p.id
      left join corecheck.check_template_versions v on v.id = rc.template_version_id
      left join corecheck.check_templates tp on tp.id = v.template_id
      left join corecheck.users gu on gu.id = rc.assigned_by
      left join corecheck.users su on su.id = rc.submitted_by
      left join corecheck.users ru on ru.id = rc.reviewed_by`,
    date: (ctx) =>
      localDate('coalesce(rc.submitted_at, rc.assigned_at, p.created_at)', ctx),
    // Every reception, and plant still waiting for its first to begin.
    where: () => [
      `(rc.id is not null or (p.archived_at is null and p.status = 'pending_reception'))`,
    ],
    filters: {
      receptionStatus: (value, ctx) =>
        value === 'not_started'
          ? 'rc.id is null'
          : `rc.status = ${ctx.add(value)}`,
      templateId: equals('v.template_id'),
      completedById: equals('rc.submitted_by'),
    },
    orderBy: () =>
      'coalesce(rc.submitted_at, rc.assigned_at, p.created_at) desc, p.asset_id, rc.id',
    columns: [
      ...PLANT_COLUMNS,
      { label: 'Plant type', sql: col('pt.name'), width: 1.2 },
      { label: 'Template', sql: col('tp.name'), width: 1.4 },
      {
        label: 'Reception status',
        sql: col('rc.status'),
        text: (value) =>
          value ? labelled(RECEPTION_STATUS_LABELS)(value) : 'Not started',
        width: 1.1,
      },
      { label: 'Assigned by', sql: person('gu'), width: 1.2 },
      { label: 'Assigned', sql: moment('rc.assigned_at'), width: 1.2 },
      { label: 'Submitted by', sql: person('su'), width: 1.2 },
      { label: 'Submitted', sql: moment('rc.submitted_at'), width: 1.2 },
      {
        label: 'Approver',
        sql: col(`case when rc.status <> 'approved' then null
                       else coalesce(ru.first_name || ' ' || ru.last_name, 'Automatic') end`),
        width: 1.2,
      },
      {
        label: 'Approved',
        sql: (ctx) =>
          `case when rc.status = 'approved' then ${moment('rc.reviewed_at')(ctx)} end`,
        width: 1.2,
      },
      {
        label: 'Exceptions',
        sql: col(`(select string_agg(reason, '; ' order by n)
                     from jsonb_array_elements_text(rc.outcome_reasons)
                          with ordinality as x(reason, n))`),
        width: 1.8,
      },
      { label: 'Review comment', sql: col('rc.review_comment'), width: 1.4 },
      PLANT_STATUS_COLUMN,
    ],
  },

  'plant-status': {
    kind: 'plant_history',
    id: 'h.id',
    recordId: 'p.id',
    from: `${STATUS_CHANGES} h
      join corecheck.plants p on p.id = h.plant_id and p.cold_stored_at is null ${PLANT_JOINS}`,
    date: (ctx) => localDate('h.at', ctx),
    orderBy: () => 'p.asset_id, p.id, h.at desc, h.id desc',
    columns: [
      ...PLANT_COLUMNS,
      { ...PLANT_STATUS_COLUMN, label: 'Status now' },
      { label: 'Changed', sql: moment('h.at'), width: 1.2 },
      {
        label: 'Changed to',
        sql: col('h.status'),
        text: labelled({ ...PLANT_STATUS_LABELS, restored: 'Restored' }),
        width: 1.2,
      },
      {
        label: 'Restriction reason',
        sql: col('h.reason'),
        text: labelled(RESTRICTION_REASON_LABELS),
      },
      { label: 'Note', sql: col('h.note'), width: 2.4 },
      { label: 'Changed by', sql: col('h.by_name'), width: 1.2 },
    ],
  },

  'maintenance-history': {
    kind: { sql: 'h.kind' },
    id: 'h.id',
    recordId: 'h.record_id',
    from: `${HISTORY} h
      join corecheck.plants p on p.id = h.plant_id and p.cold_stored_at is null ${PLANT_JOINS}`,
    date: (ctx) => localDate('h.at', ctx),
    filters: { activity: equals('h.activity') },
    orderBy: () => 'h.at desc, h.id desc',
    columns: [
      { label: 'Date', sql: moment('h.at'), width: 1.2 },
      ...PLANT_COLUMNS,
      {
        label: 'Activity',
        sql: col('h.activity'),
        text: labelled(HISTORY_ACTIVITY_LABELS),
        width: 1.2,
      },
      { label: 'Reference', sql: col('h.ref'), width: 1.1 },
      { label: 'Details', sql: col('h.details'), width: 3 },
      { label: 'Outcome', sql: col('h.outcome'), width: 1.2 },
      { label: 'By', sql: col('h.by_name'), width: 1.2 },
    ],
  },

  'check-history': {
    kind: 'check',
    id: 'c.id',
    from: CHECK_TABLES,
    date: checkDate,
    filters: CHECK_FILTER_SQL,
    orderBy: (ctx) =>
      `coalesce(c.submitted_at, c.due_on::timestamp at time zone ${ctx.tz()}, c.created_at) desc, c.ref_no desc, c.id`,
    extra: CHECK_EXTRA,
    columns: [
      ...CHECK_COLUMNS,
      DUE_COLUMN,
      ASSIGNED_COLUMN,
      CHECK_STATUS_COLUMN,
      ...SUBMITTED_COLUMNS,
      COMPLETED_COLUMN,
      RESULT_COLUMN,
      CONTRIBUTORS_COLUMN,
    ],
  },

  'due-checks': {
    kind: 'check',
    id: 'c.id',
    from: CHECK_TABLES,
    date: () => 'c.due_on',
    where: (_, ctx) => [dueNotOverdue(ctx)],
    filters: CHECK_FILTER_SQL,
    orderBy: () => 'c.due_on nulls last, c.ref_no, c.id',
    columns: [
      ...CHECK_COLUMNS,
      { label: 'Location/area', sql: col('ar.name') },
      DUE_COLUMN,
      {
        label: 'Days left',
        sql: (ctx) => days(ctx.day(), 'c.due_on'),
        width: 0.7,
        number: true,
      },
      ASSIGNED_COLUMN,
      WAITING_COLUMN,
    ],
  },

  'overdue-checks': {
    kind: 'check',
    id: 'c.id',
    from: CHECK_TABLES,
    date: () => 'c.due_on',
    where: (_, ctx) => [overdue(ctx)],
    filters: CHECK_FILTER_SQL,
    orderBy: () => 'c.due_on, c.ref_no, c.id',
    columns: [
      ...CHECK_COLUMNS,
      { label: 'Location/area', sql: col('ar.name') },
      DUE_COLUMN,
      {
        label: 'Days overdue',
        sql: (ctx) => days('c.due_on', ctx.day()),
        width: 0.7,
        number: true,
      },
      ASSIGNED_COLUMN,
      WAITING_COLUMN,
    ],
  },

  'check-compliance': {
    kind: 'check_group',
    id: `s.id || ':' || tp.id`,
    from: CHECK_TABLES,
    // As Check History, so each row opens exactly the checks it counts.
    date: checkDate,
    filters: CHECK_FILTER_SQL,
    groupBy: 's.id, s.name, tp.id, tp.name, tp.purpose',
    orderBy: () => 's.name, tp.name, s.id, tp.id',
    columns: [
      { label: 'Site', sql: col('s.name'), width: 1.4 },
      { label: 'Template', sql: col('tp.name'), width: 1.8 },
      {
        label: 'Purpose',
        sql: col('tp.purpose'),
        text: labelled(TEMPLATE_PURPOSE_LABELS),
        width: 1.1,
      },
      count('All checks', () => 'true'),
      count('Completed', () => `c.status = 'completed'`),
      count(
        'Completed late',
        (ctx) =>
          `c.status = 'completed' and ${localDate('c.submitted_at', ctx)} > c.due_on`,
      ),
      count('Awaiting review', () => `c.status = 'submitted'`),
      count('Due', dueNotOverdue),
      count('Overdue', overdue),
      count('Rejected', () => `c.status = 'rejected'`),
      count('Scheduled', () => `c.status = 'scheduled'`),
      count('Cancelled', () => `c.status = 'cancelled'`),
      count('Failed', () => FAILED),
      {
        label: 'Completion rate',
        sql: (ctx) =>
          percent(
            `c.status = 'completed'`,
            `c.status in ('completed', 'submitted', 'rejected') or ${overdue(ctx)}`,
          ),
        width: 0.9,
      },
      {
        label: 'Failure rate',
        sql: () => percent(FAILED, 'c.submitted_at is not null'),
        width: 0.8,
      },
    ],
  },

  'completed-checks': {
    kind: 'check',
    id: 'c.id',
    from: `${CHECK_TABLES}
      left join corecheck.users rv on rv.id = c.reviewed_by`,
    date: (ctx) => localDate('c.submitted_at', ctx),
    where: () => [`c.status in ('submitted', 'completed')`],
    filters: CHECK_FILTER_SQL,
    orderBy: () => 'c.submitted_at desc, c.ref_no desc, c.id',
    extra: CHECK_EXTRA,
    columns: [
      ...CHECK_COLUMNS,
      DUE_COLUMN,
      ...SUBMITTED_COLUMNS,
      {
        label: 'Timing',
        sql: (ctx) =>
          `case when c.due_on is null then null
                when ${localDate('c.submitted_at', ctx)} > c.due_on then 'Late'
                else 'On time' end`,
        width: 0.8,
      },
      RESULT_COLUMN,
      CHECK_STATUS_COLUMN,
      { label: 'Reviewed by', sql: person('rv'), width: 1.2 },
      COMPLETED_COLUMN,
      CONTRIBUTORS_COLUMN,
    ],
  },

  'failed-checks': {
    kind: 'check',
    id: 'c.id',
    from: `${CHECK_TABLES}
      left join (select distinct metadata->>'checkId' as check_id
                   from corecheck.audit_events
                  where entity_type = 'plant' and action = 'plant.restricted'
                    and metadata->>'checkId' is not null) off
        on off.check_id = c.id::text`,
    date: (ctx) => localDate('c.submitted_at', ctx),
    where: () => [FAILED],
    filters: CHECK_FILTER_SQL,
    orderBy: () => 'c.submitted_at desc, c.ref_no desc, c.id',
    extra: CHECK_EXTRA,
    columns: [
      ...CHECK_COLUMNS,
      ...SUBMITTED_COLUMNS,
      CHECK_STATUS_COLUMN,
      {
        label: 'Failed answers',
        sql: col(`(select string_agg(regexp_replace(reason, '^Failed: ', ''), '; ' order by n)
                     from jsonb_array_elements_text(c.outcome_reasons)
                          with ordinality as x(reason, n))`),
        width: 2.2,
      },
      {
        label: 'Defects raised',
        sql: col(`(select string_agg(${DEFECT_REF} || ' (' || initcap(d.severity) || ', '
                            || replace(d.status, '_', ' ') || ')', '; ' order by d.ref_no)
                     from corecheck.defects d where d.check_id = c.id)`),
        text: (value) => String(value || 'None'),
        width: 1.8,
      },
      {
        label: 'Took plant Offline',
        sql: col('off.check_id is not null'),
        text: yesNo,
        width: 0.8,
      },
      { ...PLANT_STATUS_COLUMN, label: 'Plant status now' },
    ],
  },

  'defect-register': {
    kind: 'defect',
    id: 'd.id',
    from: DEFECT_TABLES,
    date: (ctx) => localDate('d.raised_at', ctx),
    filters: DEFECT_FILTER_SQL,
    orderBy: () => 'd.raised_at desc, d.ref_no desc, d.id',
    columns: [
      DEFECT_COLUMN,
      SEVERITY_COLUMN,
      DEFECT_STATUS_COLUMN,
      VERIFICATION_COLUMN,
      QUESTION_COLUMN,
      ...PLANT_COLUMNS,
      ...RAISED_COLUMNS,
      DEFECT_ASSIGNED_COLUMN,
      KEEPS_OFFLINE_COLUMN,
      ACTION_COLUMN,
      ...CLOSED_COLUMNS,
    ],
  },

  'open-defects': {
    kind: 'defect',
    id: 'd.id',
    from: DEFECT_TABLES,
    date: (ctx) => localDate('d.raised_at', ctx),
    where: () => [`d.status <> 'closed'`],
    filters: DEFECT_FILTER_SQL,
    orderBy: () =>
      `case d.severity when 'critical' then 1 when 'major' then 2 else 3 end,
       d.raised_at, d.ref_no, d.id`,
    columns: [
      DEFECT_COLUMN,
      SEVERITY_COLUMN,
      DEFECT_STATUS_COLUMN,
      VERIFICATION_COLUMN,
      QUESTION_COLUMN,
      ...PLANT_COLUMNS,
      ...RAISED_COLUMNS,
      {
        label: 'Days open',
        sql: (ctx) => days(localDate('d.raised_at', ctx), ctx.day()),
        width: 0.7,
        number: true,
      },
      DEFECT_ASSIGNED_COLUMN,
      KEEPS_OFFLINE_COLUMN,
      ACTION_COLUMN,
    ],
  },

  'closed-defects': {
    kind: 'defect',
    id: 'd.id',
    from: `${DEFECT_TABLES}
      left join corecheck.users vs on vs.id = vc.submitted_by
      left join corecheck.users va on va.id = vc.reviewed_by`,
    date: (ctx) => localDate('d.closed_at', ctx),
    where: () => [`d.status = 'closed'`],
    filters: DEFECT_FILTER_SQL,
    orderBy: () => 'd.closed_at desc, d.ref_no desc, d.id',
    columns: [
      DEFECT_COLUMN,
      SEVERITY_COLUMN,
      QUESTION_COLUMN,
      ...PLANT_COLUMNS,
      { label: 'Raised', sql: moment('d.raised_at'), width: 1.2 },
      ACTION_COLUMN,
      {
        label: 'Verification check',
        sql: col(`case when vc.id is not null then ${checkRefSql('vc')} end`),
        width: 1.1,
      },
      { label: 'Verified by', sql: person('vs'), width: 1.2 },
      { label: 'Verification approved by', sql: person('va'), width: 1.2 },
      ...CLOSED_COLUMNS,
      { label: 'Closing note', sql: col('d.close_note'), width: 1.4 },
      {
        label: 'Days to close',
        sql: (ctx) =>
          days(localDate('d.raised_at', ctx), localDate('d.closed_at', ctx)),
        width: 0.7,
        number: true,
      },
    ],
  },

  'document-register': {
    kind: 'plant_documents',
    id: 'd.id',
    recordId: 'p.id',
    from: DOCUMENT_TABLES,
    date: () => 'dv.expires_on',
    // As the Documents page: archived plant and documents only when asked.
    where: (filters) => [
      ...(filters.plantStatus === 'archived' ? [] : ['p.archived_at is null']),
      ...(filters.documentState ? [] : [`ds.state <> 'archived'`]),
    ],
    filters: {
      documentTypeId: equals('d.document_type_id'),
      documentState: (value, ctx) =>
        value === 'awaiting_verification'
          ? `(ds.verification = 'awaiting' and ds.state <> 'archived')`
          : value === 'approaching_expiry'
            ? EXPIRES_SOON
            : `ds.state = ${ctx.add(value)}`,
    },
    orderBy: () => 'p.asset_id, dt.name, d.id',
    columns: [
      ...DOCUMENT_COLUMNS,
      {
        label: 'Mandatory',
        sql: col(`exists (select 1 from corecheck.plant_type_required_documents rq
                           where rq.plant_type_id = p.plant_type_id
                             and rq.document_type_id = d.document_type_id)`),
        text: yesNo,
        width: 0.9,
      },
      { label: 'Version', sql: col('dv.version::text'), width: 0.7, number: true },
      { label: 'Issued', sql: day('dv.issued_on') },
      { label: 'Expires', sql: day('dv.expires_on') },
      { label: 'Uploaded by', sql: person('uu'), width: 1.2 },
      { label: 'Uploaded', sql: moment('dv.uploaded_at'), width: 1.2 },
      {
        label: 'Verification',
        sql: col(`case dv.verification when 'verified' then 'Verified'
                       when 'rejected' then 'Rejected: ' || dv.rejection_reason
                       else 'Awaiting' end`),
        width: 1.2,
      },
      { label: 'Verified by', sql: person('vu'), width: 1.2 },
      { label: 'Verified', sql: moment('dv.verified_at'), width: 1.2 },
    ],
  },

  'expiring-documents': {
    kind: 'plant_documents',
    id: 'd.id',
    recordId: 'p.id',
    from: DOCUMENT_TABLES,
    date: () => 'dv.expires_on',
    where: (filters) => [
      EXPIRES_SOON,
      ...(filters.plantStatus === 'archived' ? [] : ['p.archived_at is null']),
    ],
    filters: { documentTypeId: equals('d.document_type_id') },
    orderBy: () => 'dv.expires_on, p.asset_id, d.id',
    columns: [
      ...DOCUMENT_COLUMNS,
      { label: 'Expires', sql: day('dv.expires_on') },
      {
        label: 'Days left',
        sql: (ctx) => days(ctx.day(), 'dv.expires_on'),
        width: 0.7,
        number: true,
      },
      {
        label: 'Warning days',
        sql: col('dt.warning_days::text'),
        width: 0.8,
        number: true,
      },
      PLANT_STATUS_COLUMN,
    ],
  },

  'missing-documents': {
    kind: 'plant_documents',
    id: `p.id || ':' || rs.document_type_id`,
    recordId: 'p.id',
    from: `corecheck.plant_requirement_states rs
      join corecheck.plants p on p.id = rs.plant_id and p.cold_stored_at is null ${PLANT_JOINS}`,
    where: (filters) => [
      // The opposite of what satisfies a requirement (COMPLIANCE_SQL).
      `rs.state not in ('valid', 'approaching_expiry')`,
      ...(filters.plantStatus === 'archived' ? [] : ['p.archived_at is null']),
    ],
    filters: {
      documentTypeId: equals('rs.document_type_id'),
      documentState: equals('rs.state'),
    },
    orderBy: () => 'p.asset_id, rs.document_type_name, p.id, rs.document_type_id',
    columns: [
      ...PLANT_COLUMNS,
      { label: 'Plant type', sql: col('pt.name'), width: 1.2 },
      { label: 'Document type', sql: col('rs.document_type_name'), width: 1.5 },
      {
        label: 'Document status',
        sql: col('rs.state'),
        text: labelled(DOCUMENT_STATE_LABELS),
        width: 1.2,
      },
      PLANT_STATUS_COLUMN,
      {
        label: 'Allowed in use until',
        sql: (ctx) =>
          `case when p.compliance_override_until >= ${ctx.day()}
                then to_char(p.compliance_override_until, 'YYYY-MM-DD') end`,
        width: 1.1,
      },
    ],
  },
};
