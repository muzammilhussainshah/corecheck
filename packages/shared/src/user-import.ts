import type { ImportRowStatus } from './plant-import.js';

/** The columns of a user import file (IUS-001), plus an optional email. */
export const USER_IMPORT_COLUMNS = [
  { key: 'firstName', label: 'First Name', required: true },
  { key: 'lastName', label: 'Last Name', required: true },
  { key: 'role', label: 'Role', required: true },
  { key: 'sites', label: 'Assigned Sites', required: false },
  { key: 'teams', label: 'Assigned Teams', required: false },
  { key: 'disciplines', label: 'Disciplines', required: false },
  { key: 'status', label: 'Account Status', required: false },
  { key: 'email', label: 'Email', required: false },
] as const;

export type UserImportColumn = (typeof USER_IMPORT_COLUMNS)[number]['key'];

export const USER_IMPORT_MAX_ROWS = 500;
export const USER_IMPORT_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Users created by one commit request. Hashing a PIN is slow on purpose
 * (SEC-002), so a large file is imported over several requests; the page
 * repeats the commit until nothing is remaining.
 */
export const USER_IMPORT_BATCH = 20;

export const USER_IMPORT_ROW_STATUS_LABELS: Record<ImportRowStatus, string> = {
  valid: 'Ready',
  warning: 'Possible duplicate',
  invalid: 'Needs correcting',
  imported: 'Imported',
  skipped: 'Left out',
};
