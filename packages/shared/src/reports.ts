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
  DOCUMENT_STATE_LABELS,
  DOCUMENT_STATES,
  PLANT_COMPLIANCE_LABELS,
  PLANT_COMPLIANCE_STATES,
  PLANT_OWNERSHIP_LABELS,
  PLANT_OWNERSHIPS,
  PLANT_STATUS_LABELS,
  PLANT_STATUSES,
  RECEPTION_STATUS_LABELS,
  RECEPTION_STATUSES,
  TEMPLATE_PURPOSE_LABELS,
} from './statuses.js';

/** The fixed report catalogue (FRD 18.1, RPT-001). */
export const REPORT_KEYS = [
  'plant-register',
  'plant-reception',
  'plant-status',
  'maintenance-history',
  'check-history',
  'due-checks',
  'overdue-checks',
  'check-compliance',
  'completed-checks',
  'failed-checks',
  'defect-register',
  'open-defects',
  'closed-defects',
  'document-register',
  'expiring-documents',
  'missing-documents',
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

/** How the catalogue is laid out. */
export const REPORT_GROUPS = ['Plant', 'Checks', 'Defects', 'Documents'] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];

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

/** What the Plant Maintenance and Check History is made of. */
export const HISTORY_ACTIVITY_LABELS = {
  technical: 'Technical check',
  maintenance: 'Maintenance',
  defect_verification: 'Defect verification',
  defect: 'Defect',
  service: 'Plant status',
} as const;
const HISTORY_ACTIVITIES = Object.keys(HISTORY_ACTIVITY_LABELS) as Array<
  keyof typeof HISTORY_ACTIVITY_LABELS
>;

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
  receptionStatus: {
    label: 'Reception status',
    kind: 'choice',
    choices: [
      { value: 'not_started', label: 'Not started' },
      ...choices(RECEPTION_STATUSES, RECEPTION_STATUS_LABELS),
    ],
  },
  activity: {
    label: 'Activity',
    kind: 'choice',
    choices: choices(HISTORY_ACTIVITIES, HISTORY_ACTIVITY_LABELS),
  },
  documentTypeId: { label: 'Document type', kind: 'option' },
  documentState: {
    label: 'Document status',
    kind: 'choice',
    choices: choices(DOCUMENT_STATES, DOCUMENT_STATE_LABELS),
  },
  templateId: { label: 'Template', kind: 'option' },
  purpose: {
    label: 'Template type',
    kind: 'choice',
    choices: choices(
      ['operational', 'technical', 'maintenance', 'defect_verification'],
      TEMPLATE_PURPOSE_LABELS,
    ),
  },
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

/** Who a check is for and what it was made from. */
const CHECK_FILTERS: ReportFilterKey[] = [
  'templateId',
  'purpose',
  'assigneeUserId',
  'assigneeTeamId',
];
const PERIOD: ReportFilterKey[] = ['from', 'to'];

export interface ReportDefinition {
  key: ReportKey;
  group: ReportGroup;
  name: string;
  description: string;
  /** Needed as well as reports.view: the records it is made of. */
  permissions: PermissionCode[];
  /** What the date range is measured on, for reports that have one. */
  dateMeaning?: string;
  filters: ReportFilterKey[];
  /** The values worth offering, where the report rules the others out. */
  only?: Partial<Record<ReportFilterKey, readonly string[]>>;
}

const DEFINITIONS: Record<ReportKey, Omit<ReportDefinition, 'key'>> = {
  'plant-register': {
    group: 'Plant',
    name: 'Plant Register',
    description:
      'Plant identity, classification, ownership, location, status and document compliance.',
    permissions: ['plant.view'],
    dateMeaning: 'Date the plant was added',
    filters: [...PERIOD, ...PLANT_FILTERS, 'compliance'],
  },
  'plant-reception': {
    group: 'Plant',
    name: 'Plant Reception Report',
    description:
      'Reception progress, result, approver and exceptions, with plant still waiting to start.',
    permissions: ['plant.view'],
    dateMeaning:
      'Date submitted; when not submitted, date assigned; when not started, date the plant was added',
    filters: [
      ...PERIOD,
      'receptionStatus',
      'templateId',
      'completedById',
      ...PLANT_FILTERS,
    ],
  },
  'plant-status': {
    group: 'Plant',
    name: 'Plant Status Report',
    description:
      'Each plant’s status now and every change that led to it, newest first.',
    permissions: ['plant.view'],
    dateMeaning: 'Date the status changed',
    filters: [...PERIOD, ...PLANT_FILTERS],
  },
  'maintenance-history': {
    group: 'Plant',
    name: 'Plant Maintenance and Check History',
    description:
      'Technical checks, maintenance, Defects and return to service, newest first.',
    permissions: ['plant.view', 'checks.view', 'defects.view'],
    dateMeaning: 'Date it happened',
    filters: [...PERIOD, 'activity', ...PLANT_FILTERS],
  },
  'check-history': {
    group: 'Checks',
    name: 'Check History',
    description:
      'Checks in date order by plant, template, status, result and contributor.',
    permissions: ['checks.view'],
    dateMeaning: 'Date submitted, or due when not submitted yet',
    filters: [
      ...PERIOD,
      ...CHECK_FILTERS,
      'checkStatus',
      'result',
      'completedById',
      ...PLANT_FILTERS,
    ],
  },
  'due-checks': {
    group: 'Checks',
    name: 'Due Checks',
    description: 'Checks to be done that are not past their due date.',
    permissions: ['checks.view'],
    dateMeaning: 'Due date',
    filters: [...PERIOD, ...CHECK_FILTERS, ...PLANT_FILTERS],
  },
  'overdue-checks': {
    group: 'Checks',
    name: 'Overdue Checks',
    description: 'Checks not submitted by their due date, longest overdue first.',
    permissions: ['checks.view'],
    dateMeaning: 'Due date',
    filters: [...PERIOD, ...CHECK_FILTERS, ...PLANT_FILTERS],
  },
  'check-compliance': {
    group: 'Checks',
    name: 'Check Compliance',
    description:
      'Completed, due, overdue and failed checks for each site and template. Completion rate leaves out checks that are scheduled, cancelled or not yet past their due date.',
    permissions: ['checks.view'],
    dateMeaning: 'Date submitted, or due when not submitted yet',
    filters: [...PERIOD, ...CHECK_FILTERS, ...PLANT_FILTERS],
  },
  'completed-checks': {
    group: 'Checks',
    name: 'Completed Checks',
    description:
      'Submitted and completed checks with who completed and reviewed them, and when.',
    permissions: ['checks.view'],
    dateMeaning: 'Date submitted',
    filters: [
      ...PERIOD,
      ...CHECK_FILTERS,
      'checkStatus',
      'result',
      'completedById',
      ...PLANT_FILTERS,
    ],
    only: { checkStatus: ['submitted', 'completed'] },
  },
  'failed-checks': {
    group: 'Checks',
    name: 'Failed Checks',
    description:
      'Checks with failed answers, the Defects they raised and whether they took the plant Offline.',
    permissions: ['checks.view', 'defects.view'],
    dateMeaning: 'Date submitted',
    filters: [
      ...PERIOD,
      ...CHECK_FILTERS,
      'checkStatus',
      'completedById',
      ...PLANT_FILTERS,
    ],
    only: { checkStatus: ['submitted', 'returned', 'completed', 'rejected'] },
  },
  'defect-register': {
    group: 'Defects',
    name: 'Defect Register',
    description:
      'All Defects with severity, status, source, assignee and lifecycle.',
    permissions: ['defects.view'],
    dateMeaning: 'Date raised',
    filters: [
      ...PERIOD,
      'defectStatus',
      'severity',
      'assigneeUserId',
      ...PLANT_FILTERS,
    ],
  },
  'open-defects': {
    group: 'Defects',
    name: 'Open Defects',
    description: 'Open and In Progress Defects, most severe and oldest first.',
    permissions: ['defects.view'],
    dateMeaning: 'Date raised',
    filters: [
      ...PERIOD,
      'defectStatus',
      'severity',
      'assigneeUserId',
      ...PLANT_FILTERS,
    ],
    only: { defectStatus: ['open', 'in_progress'] },
  },
  'closed-defects': {
    group: 'Defects',
    name: 'Closed Defects',
    description: 'Closed Defects with the work done and who verified it.',
    permissions: ['defects.view'],
    dateMeaning: 'Date closed',
    filters: [...PERIOD, 'severity', 'assigneeUserId', ...PLANT_FILTERS],
  },
  'document-register': {
    group: 'Documents',
    name: 'Document and Certificate Register',
    description: 'Documents by plant, type, status, verification and expiry.',
    permissions: ['plant.view', 'documents.view'],
    dateMeaning: 'Expiry date',
    filters: [
      ...PERIOD,
      'documentTypeId',
      'documentState',
      ...PLANT_FILTERS,
    ],
    only: {
      documentState: DOCUMENT_STATES.filter((state) => state !== 'missing'),
    },
  },
  'expiring-documents': {
    group: 'Documents',
    name: 'Expiring Documents',
    description:
      'Documents inside their type’s expiry warning period, soonest first.',
    permissions: ['plant.view', 'documents.view'],
    dateMeaning: 'Expiry date',
    filters: [...PERIOD, 'documentTypeId', ...PLANT_FILTERS],
  },
  'missing-documents': {
    group: 'Documents',
    name: 'Missing Documents',
    description: 'Mandatory documents that plant does not hold, or that are not valid.',
    permissions: ['plant.view', 'documents.view'],
    filters: ['documentTypeId', 'documentState', ...PLANT_FILTERS],
    only: {
      documentState: ['missing', 'awaiting_verification', 'expired', 'rejected'],
    },
  },
};

export const REPORTS = Object.fromEntries(
  REPORT_KEYS.map((key) => [key, { key, ...DEFINITIONS[key] }]),
) as Record<ReportKey, ReportDefinition>;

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
  receptionStatus: choice('receptionStatus'),
  activity: choice('activity'),
  documentTypeId: recordId,
  documentState: choice('documentState'),
  templateId: recordId,
  purpose: choice('purpose'),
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
  /**
   * plant_…: that tab of the plant. check_group: the Check History of one
   * site and template, its id being "siteId:templateId".
   */
  kind:
    | 'plant'
    | 'plant_reception'
    | 'plant_documents'
    | 'plant_history'
    | 'check'
    | 'check_group'
    | 'defect';
  id: string;
}

export interface ReportRow {
  /** Unique in the report; several rows can open one record. */
  id: string;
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
