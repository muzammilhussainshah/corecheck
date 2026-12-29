import { z } from 'zod';
import type { PermissionCode } from './permissions.js';
import { paginationQuerySchema } from './schemas.js';
import {
  CHECK_STATUS_LABELS,
  CHECK_STATUSES,
  DEFECT_SEVERITIES,
  DEFECT_SEVERITY_LABELS,
  DEFECT_STATUS_LABELS,
  DEFECT_STATUSES,
  PLANT_COMPLIANCE_LABELS,
  PLANT_COMPLIANCE_STATES,
  PLANT_OWNERSHIP_LABELS,
  PLANT_OWNERSHIPS,
  PLANT_STATUS_LABELS,
  PLANT_STATUSES,
} from './statuses.js';

/** The fixed report catalogue (FRD 18.1, RPT-001). */
export const REPORT_KEYS = [
  'plant-register',
  'check-history',
  'defect-register',
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export const isReportKey = (value: string): value is ReportKey =>
  (REPORT_KEYS as readonly string[]).includes(value);

export const REPORT_FORMATS = ['xlsx', 'csv', 'pdf'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/** The most rows one export holds; a longer report must be filtered first. */
export const REPORT_EXPORT_LIMITS: Record<ReportFormat, number> = {
  xlsx: 20_000,
  csv: 20_000,
  pdf: 2_000,
};

const choices = <T extends string>(
  values: readonly T[],
  labels: Record<T, string>,
) => values.map((value) => ({ value: value as string, label: labels[value] }));

/**
 * How each filter is asked for (RPT-003): a date, typed text, a fixed
 * choice, or one of the organisation's own records (an option the API lists).
 */
export const REPORT_FILTERS = {
  from: { label: 'From', kind: 'date' },
  to: { label: 'To', kind: 'date' },
  siteId: { label: 'Site', kind: 'option' },
  areaId: { label: 'Location/area', kind: 'option' },
  plant: { label: 'Plant name', kind: 'text' },
  assetId: { label: 'System Asset ID', kind: 'text' },
  plantNumber: { label: 'Plant Number', kind: 'text' },
  serialNumber: { label: 'Serial Number', kind: 'text' },
  plantTypeId: { label: 'Plant type', kind: 'option' },
  categoryId: { label: 'Category', kind: 'option' },
  make: { label: 'Make', kind: 'text' },
  model: { label: 'Model', kind: 'text' },
  companyId: { label: 'Owner/hire company', kind: 'option' },
  ownership: {
    label: 'Ownership',
    kind: 'choice',
    choices: choices(PLANT_OWNERSHIPS, PLANT_OWNERSHIP_LABELS),
  },
  plantStatus: {
    label: 'Plant status',
    kind: 'choice',
    choices: choices([...PLANT_STATUSES, 'archived'], PLANT_STATUS_LABELS),
  },
  compliance: {
    label: 'Document compliance',
    kind: 'choice',
    choices: choices(PLANT_COMPLIANCE_STATES, PLANT_COMPLIANCE_LABELS),
  },
  disciplineId: { label: 'Discipline', kind: 'option' },
  templateId: { label: 'Template', kind: 'option' },
  checkStatus: {
    label: 'Check status',
    kind: 'choice',
    choices: choices([...CHECK_STATUSES, 'overdue'], CHECK_STATUS_LABELS),
  },
  result: {
    label: 'Result',
    kind: 'choice',
    choices: [
      { value: 'passed', label: 'Passed' },
      { value: 'failed', label: 'Failed' },
    ],
  },
  assigneeUserId: { label: 'Assigned user', kind: 'option' },
  assigneeTeamId: { label: 'Assigned team', kind: 'option' },
  completedById: { label: 'Completed by', kind: 'option' },
  severity: {
    label: 'Defect severity',
    kind: 'choice',
    choices: choices(DEFECT_SEVERITIES, DEFECT_SEVERITY_LABELS),
  },
  defectStatus: {
    label: 'Defect status',
    kind: 'choice',
    choices: [
      { value: 'active', label: 'Not closed' },
      ...choices(DEFECT_STATUSES, DEFECT_STATUS_LABELS),
    ],
  },
} as const satisfies Record<
  string,
  {
    label: string;
    kind: 'date' | 'text' | 'choice' | 'option';
    choices?: ReadonlyArray<{ value: string; label: string }>;
  }
>;
export type ReportFilterKey = keyof typeof REPORT_FILTERS;
export const REPORT_FILTER_KEYS = Object.keys(
  REPORT_FILTERS,
) as ReportFilterKey[];

/** Filters on the plant a record is about; every report has them. */
const PLANT_FILTERS: ReportFilterKey[] = [
  'siteId',
  'areaId',
  'plant',
  'assetId',
  'plantNumber',
  'serialNumber',
  'plantTypeId',
  'categoryId',
  'make',
  'model',
  'companyId',
  'ownership',
  'plantStatus',
  'disciplineId',
];

export interface ReportDefinition {
  key: ReportKey;
  name: string;
  description: string;
  /** Needed as well as reports.view: the records it is made of. */
  permission: PermissionCode;
  /** What the date range is measured on. */
  dateMeaning: string;
  filters: ReportFilterKey[];
}

export const REPORTS: Record<ReportKey, ReportDefinition> = {
  'plant-register': {
    key: 'plant-register',
    name: 'Plant Register',
    description:
      'Plant identity, classification, ownership, location, status and document compliance.',
    permission: 'plant.view',
    dateMeaning: 'Date the plant was added',
    filters: ['from', 'to', ...PLANT_FILTERS, 'compliance'],
  },
  'check-history': {
    key: 'check-history',
    name: 'Check History',
    description:
      'Checks in date order by plant, template, status, result and contributor.',
    permission: 'checks.view',
    dateMeaning: 'Date submitted, or due when not submitted yet',
    filters: [
      'from',
      'to',
      'templateId',
      'checkStatus',
      'result',
      'assigneeUserId',
      'assigneeTeamId',
      'completedById',
      ...PLANT_FILTERS,
    ],
  },
  'defect-register': {
    key: 'defect-register',
    name: 'Defect Register',
    description:
      'All Defects with severity, status, source, assignee and lifecycle.',
    permission: 'defects.view',
    dateMeaning: 'Date raised',
    filters: [
      'from',
      'to',
      'defectStatus',
      'severity',
      'assigneeUserId',
      ...PLANT_FILTERS,
    ],
  },
};

const recordId = z.uuid('Invalid identifier.').optional();
const text = z.string().trim().max(100).optional();
const date = z.iso.date('Enter a date as YYYY-MM-DD.').optional();
const choice = (key: ReportFilterKey) => {
  const filter = REPORT_FILTERS[key] as {
    choices?: ReadonlyArray<{ value: string }>;
  };
  return z
    .enum((filter.choices ?? []).map((item) => item.value) as [string])
    .optional();
};

const filterFields = {
  from: date,
  to: date,
  siteId: recordId,
  areaId: recordId,
  plant: text,
  assetId: text,
  plantNumber: text,
  serialNumber: text,
  plantTypeId: recordId,
  categoryId: recordId,
  make: text,
  model: text,
  companyId: recordId,
  ownership: choice('ownership'),
  plantStatus: choice('plantStatus'),
  compliance: choice('compliance'),
  disciplineId: recordId,
  templateId: recordId,
  checkStatus: choice('checkStatus'),
  result: choice('result'),
  assigneeUserId: recordId,
  assigneeTeamId: recordId,
  completedById: recordId,
  severity: choice('severity'),
  defectStatus: choice('defectStatus'),
} satisfies Record<ReportFilterKey, z.ZodType>;

const datesInOrder = (value: { from?: string; to?: string }) =>
  !value.from || !value.to || value.from <= value.to;
const datesMessage = {
  path: ['to'],
  message: 'The end date must be on or after the start date.',
};

// Strict: a filter that is misspelt must not quietly widen the report.
export const reportQuerySchema = z
  .strictObject({ ...paginationQuerySchema.shape, ...filterFields })
  .refine(datesInOrder, datesMessage);
export type ReportQuery = z.input<typeof reportQuerySchema>;

export const exportReportQuerySchema = z
  .strictObject({
    ...filterFields,
    format: z.enum(REPORT_FORMATS).default('xlsx'),
  })
  .refine(datesInOrder, datesMessage);

export type ReportFilterValues = Partial<
  Record<ReportFilterKey, string | undefined>
>;

/** The record behind a report row, for opening it (RPT-004). */
export interface ReportRecord {
  kind: 'plant' | 'check' | 'defect';
  id: string;
}

export interface ReportRow {
  record: ReportRecord;
  /** One text per column, exactly as exported. */
  cells: string[];
}

export interface ReportPage {
  columns: string[];
  items: ReportRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ReportOption {
  value: string;
  label: string;
}

/** The records each "option" filter of a report can be set to, in scope. */
export type ReportOptions = Partial<Record<ReportFilterKey, ReportOption[]>>;
