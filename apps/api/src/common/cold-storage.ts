import { ERROR_CODES } from '@corecheck/shared';
import type { CustomerAuth } from '../auth/auth-context.js';
import { conflict } from './errors.js';

/** FRD 24.1: says where the record went and who can bring it back. */
export const COLD_STORAGE_MESSAGE =
  'This record has been moved to cold storage. A Manager or Admin can retrieve it.';

/** Cold records open only for those who may retrieve them (AUD-007). */
export const ensureNotCold = (
  auth: CustomerAuth,
  record: { coldStoredAt: Date | null },
): void => {
  if (record.coldStoredAt && !auth.permissions.has('cold_storage.retrieve'))
    throw conflict(ERROR_CODES.RECORD_IN_COLD_STORAGE, COLD_STORAGE_MESSAGE);
};

/** A cold record is read-only, so it offers no actions except `keep`. */
export const coldCapabilities = <T extends object>(
  record: { coldStoredAt: Date | null },
  capabilities: T,
  keep: readonly (keyof T)[] = [],
): T =>
  record.coldStoredAt
    ? (Object.fromEntries(
        Object.entries(capabilities).map(([key, value]) => [
          key,
          keep.includes(key as keyof T) ? value : false,
        ]),
      ) as T)
    : capabilities;
