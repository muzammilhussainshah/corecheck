/**
 * Machine-readable error codes returned by the API. Clients branch on the
 * code, never on the message text.
 */
export const ERROR_CODES = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  FORBIDDEN: 'FORBIDDEN',
  OUT_OF_SCOPE: 'OUT_OF_SCOPE',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  /** The API is up but cannot reach its database (network or DNS). */
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',

  // Authentication
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  ACCOUNT_INACTIVE: 'ACCOUNT_INACTIVE',
  TEMPORARY_PIN_EXPIRED: 'TEMPORARY_PIN_EXPIRED',
  PIN_CHANGE_REQUIRED: 'PIN_CHANGE_REQUIRED',
  WEAK_PIN: 'WEAK_PIN',
  PIN_REUSED: 'PIN_REUSED',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  SESSION_REPLACED: 'SESSION_REPLACED',
  SESSION_REVOKED: 'SESSION_REVOKED',

  // Organisation state
  ORG_SUSPENDED: 'ORG_SUSPENDED',
  ORG_ARCHIVED: 'ORG_ARCHIVED',
  ORG_NOT_STARTED: 'ORG_NOT_STARTED',
  ORG_READ_ONLY: 'ORG_READ_ONLY',
  SEAT_LIMIT_REACHED: 'SEAT_LIMIT_REACHED',

  // Users and roles
  LAST_ADMIN: 'LAST_ADMIN',
  SELF_ACTION: 'SELF_ACTION',
  PRIVILEGED_ROLE: 'PRIVILEGED_ROLE',
  ROLE_IN_USE: 'ROLE_IN_USE',
  STANDARD_ROLE_LOCKED: 'STANDARD_ROLE_LOCKED',
  ARCHIVED_REFERENCE: 'ARCHIVED_REFERENCE',

  // Internal staff
  MFA_SETUP_REQUIRED: 'MFA_SETUP_REQUIRED',
  MFA_REQUIRED: 'MFA_REQUIRED',
  INVALID_MFA_CODE: 'INVALID_MFA_CODE',
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  LAST_OWNER: 'LAST_OWNER',

  // Offline sync
  ALREADY_SUBMITTED: 'ALREADY_SUBMITTED',
  /** Someone else recorded newer work; the device shows both (conflict resolution). */
  WORK_CONFLICT: 'WORK_CONFLICT',

  // Notifications
  /** An Admin made this notification mandatory (NTF-004). */
  NOTIFICATION_MANDATORY: 'NOTIFICATION_MANDATORY',

  // Plant
  /** Mandatory documents missing or expired; an authorised override can pass it. */
  DOCUMENTS_NOT_VALID: 'DOCUMENTS_NOT_VALID',
  /** Plant information required before approval is missing. */
  PLANT_DETAILS_MISSING: 'PLANT_DETAILS_MISSING',
  /** Plant held by its reception: approving the reception lifts it. */
  RECEPTION_APPROVAL_REQUIRED: 'RECEPTION_APPROVAL_REQUIRED',
  INCOMPLETE_SUBMISSION: 'INCOMPLETE_SUBMISSION',

  /** Past the retention period; must be retrieved before use (FRD 24.1). */
  RECORD_IN_COLD_STORAGE: 'RECORD_IN_COLD_STORAGE',

  // Checks and Defects
  /** The user completed or answered this verification (DFW-006). */
  SEPARATION_REQUIRED: 'SEPARATION_REQUIRED',
  /** The Defect's verification is not complete and approved (DEF-AC-02). */
  VERIFICATION_REQUIRED: 'VERIFICATION_REQUIRED',
  /** An open Defect keeps the plant Offline; an authorised override can pass it. */
  DEFECTS_OPEN: 'DEFECTS_OPEN',
  /** The user is not among those the template lets do this check (TMP-008). */
  NOT_ELIGIBLE: 'NOT_ELIGIBLE',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface FieldError {
  /** Dotted path of the offending field, e.g. "firstAdmin.lastName". */
  field: string;
  message: string;
}

/** Body of every non-2xx API response. */
export interface ApiError {
  statusCode: number;
  code: ErrorCode;
  message: string;
  fieldErrors?: FieldError[];
  details?: Record<string, unknown>;
  /** Quote this to support; it ties the response to the server log entry. */
  requestId?: string;
}
