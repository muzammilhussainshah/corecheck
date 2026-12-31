import { z } from 'zod';
import { REPORT_FORMATS } from './reports.js';
import { paginationQuerySchema } from './schemas.js';

/** How long finished records stay in everyday use (AUD-005). */
export const RETENTION_DEFAULT_YEARS = 2;
export const RETENTION_MIN_YEARS = 1;
export const RETENTION_MAX_YEARS = 10;

/** A retrieved record stays in use this long before it can move back. */
export const RETRIEVED_DAYS = 90;

/** What moves to cold storage once finished (AUD-006). */
export const COLD_KINDS = ['check', 'defect', 'plant', 'document'] as const;
export type ColdKind = (typeof COLD_KINDS)[number];

export const COLD_KIND_LABELS: Record<ColdKind, string> = {
  check: 'Checks',
  defect: 'Defects',
  plant: 'Archived plant',
  document: 'Earlier document versions',
};

export type ColdCounts = Record<ColdKind, number>;

export interface RetentionSettings {
  years: number;
  /** Records past the period now, which the next daily run will move. */
  due: ColdCounts;
  /** Records already in cold storage. */
  stored: ColdCounts;
}

export interface ColdRecord {
  kind: ColdKind;
  id: string;
  /** CHK-000001, DEF-000001, the System Asset ID, or the file name. */
  ref: string;
  title: string;
  plant: { id: string; assetId: string; name: string };
  site: string;
  /** When the record was finished, which its period runs from. */
  finishedAt: string;
  coldStoredAt: string;
  /** Files kept with the record (AUD-008). */
  files: number;
}

const retentionYears = z.coerce
  .number({ error: 'Enter a number of years.' })
  .int('Enter whole years.')
  .min(
    RETENTION_MIN_YEARS,
    `Keep records for at least ${RETENTION_MIN_YEARS} year.`,
  )
  .max(
    RETENTION_MAX_YEARS,
    `Keep records for up to ${RETENTION_MAX_YEARS} years.`,
  );
export const retentionSchema = z.object({ years: retentionYears });
/** `years` previews a period without saving it. */
export const retentionQuerySchema = z.object({
  years: retentionYears.optional(),
});

export const listColdQuerySchema = paginationQuerySchema.extend({
  kind: z.enum(COLD_KINDS).default('check'),
  search: z.string().trim().max(100).optional(),
});
export type ListColdQuery = z.input<typeof listColdQuerySchema>;
export const exportColdQuerySchema = listColdQuerySchema
  .omit({ page: true, pageSize: true })
  .extend({ format: z.enum(REPORT_FORMATS).default('xlsx') });
