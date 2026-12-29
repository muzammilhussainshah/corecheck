/**
 * Status values and their display labels. Web and mobile both read the labels
 * from here so the same record never shows two different names (NAV-005).
 */

export const USER_STATUSES = ['active', 'inactive', 'locked'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  active: 'Active',
  inactive: 'Inactive',
  locked: 'Locked',
};

/** Statuses that occupy a licensed seat (IAD-005). */
export const SEAT_HOLDING_USER_STATUSES: readonly UserStatus[] = [
  'active',
  'locked',
];

export const ORGANISATION_STATUSES = [
  'active',
  'suspended',
  'archived',
] as const;
export type OrganisationStatus = (typeof ORGANISATION_STATUSES)[number];

export const ORGANISATION_STATUS_LABELS: Record<OrganisationStatus, string> = {
  active: 'Active',
  suspended: 'Suspended',
  archived: 'Archived',
};

export const STAFF_ROLES = ['owner', 'admin', 'support'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  owner: 'Owner',
  admin: 'Administrator',
  support: 'Support',
};

export const STAFF_ROLE_DESCRIPTIONS: Record<StaffRole, string> = {
  owner: 'Everything, including managing CoreCheck staff.',
  admin:
    'Create and manage organisations, seats, dates and Organisation Admins.',
  support: 'View organisations, usage and the provisioning audit trail.',
};

export const STAFF_STATUSES = ['active', 'disabled'] as const;
export type StaffStatus = (typeof STAFF_STATUSES)[number];

/** Which app a customer session belongs to; drives session lifetime. */
export const CLIENT_TYPES = ['web', 'mobile'] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

// ------------------------------------------------- plant configuration

/** Owned plant names its owner; hired plant names its hire company (PLT-006). */
export const PLANT_COMPANY_KINDS = ['owner', 'hire_company'] as const;
export type PlantCompanyKind = (typeof PLANT_COMPANY_KINDS)[number];

export const PLANT_COMPANY_KIND_LABELS: Record<PlantCompanyKind, string> = {
  owner: 'Owner',
  hire_company: 'Hire company',
};

/** Value types an Admin can give a plant custom field (PLT-008). */
export const CUSTOM_FIELD_TYPES = ['text', 'number', 'date', 'select'] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export const CUSTOM_FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: 'Text',
  number: 'Number',
  date: 'Date',
  select: 'Choice list',
};

// ------------------------------------------------------------------ plant

/**
 * The primary plant lifecycle (PLC-001). Archived is shown as a status too,
 * but is held separately so restoring returns plant to where it was.
 */
export const PLANT_STATUSES = [
  'pending_reception',
  'awaiting_approval',
  'approved',
  'restricted',
] as const;
export type PlantStatus = (typeof PLANT_STATUSES)[number];

export const PLANT_STATUS_LABELS: Record<PlantStatus | 'archived', string> = {
  pending_reception: 'Pending Reception',
  awaiting_approval: 'Awaiting Approval',
  approved: 'Approved/Online',
  restricted: 'Restricted/Offline',
  archived: 'Archived',
};

/** Operational classifications of restricted plant, never statuses (PLC-002). */
export const RESTRICTION_REASONS = [
  'quarantined',
  'not_in_use',
  'off_hired',
] as const;
export type RestrictionReason = (typeof RESTRICTION_REASONS)[number];

export const RESTRICTION_REASON_LABELS: Record<RestrictionReason, string> = {
  quarantined: 'Quarantined',
  not_in_use: 'Not in Use',
  off_hired: 'Off-hired',
};

export const PLANT_OWNERSHIPS = ['owned', 'hired'] as const;
export type PlantOwnership = (typeof PLANT_OWNERSHIPS)[number];

export const PLANT_OWNERSHIP_LABELS: Record<PlantOwnership, string> = {
  owned: 'Owned',
  hired: 'Hired',
};

/** The company kind each ownership type names (PLT-006). */
export const OWNERSHIP_COMPANY_KIND: Record<PlantOwnership, PlantCompanyKind> =
  {
    owned: 'owner',
    hired: 'hire_company',
  };

// -------------------------------------------------------------- documents

/** Document statuses (DOC-005). Missing applies to a required type with none. */
export const DOCUMENT_STATES = [
  'missing',
  'awaiting_verification',
  'valid',
  'approaching_expiry',
  'expired',
  'rejected',
  'archived',
] as const;
export type DocumentState = (typeof DOCUMENT_STATES)[number];

export const DOCUMENT_STATE_LABELS: Record<DocumentState, string> = {
  missing: 'Missing',
  awaiting_verification: 'Awaiting Verification',
  valid: 'Valid',
  approaching_expiry: 'Approaching Expiry',
  expired: 'Expired',
  rejected: 'Rejected',
  archived: 'Archived',
};

/** States in which a document satisfies a mandatory requirement. */
export const COMPLIANT_DOCUMENT_STATES: readonly DocumentState[] = [
  'valid',
  'approaching_expiry',
];

export const DOCUMENT_VERIFICATIONS = [
  'awaiting',
  'verified',
  'rejected',
] as const;
export type DocumentVerification = (typeof DOCUMENT_VERIFICATIONS)[number];

/** A plant's standing against its mandatory documents (PLR-001). */
export const PLANT_COMPLIANCE_STATES = [
  'compliant',
  'expiring',
  'non_compliant',
  'not_required',
] as const;
export type PlantComplianceState = (typeof PLANT_COMPLIANCE_STATES)[number];

export const PLANT_COMPLIANCE_LABELS: Record<PlantComplianceState, string> = {
  compliant: 'Documents valid',
  expiring: 'Documents expiring',
  non_compliant: 'Documents not valid',
  not_required: 'No documents required',
};

/** Why a plant record needs attention (DSH-007, DSH-010). */
export const PLANT_ATTENTIONS = [
  'missing_information',
  'possible_duplicate',
  'missing_documents',
] as const;
export type PlantAttention = (typeof PLANT_ATTENTIONS)[number];

export const PLANT_ATTENTION_LABELS: Record<PlantAttention, string> = {
  missing_information: 'Missing mandatory information',
  possible_duplicate: 'Possible duplicate',
  missing_documents: 'Missing mandatory documents',
};

/** Largest accepted document file, in bytes (NFR-003 upload size). */
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

// ------------------------------------------------- templates and reception

/** What a check template is for (TMP-007). */
export const TEMPLATE_PURPOSES = [
  'reception',
  'operational',
  'technical',
  'maintenance',
  'defect_verification',
] as const;
export type TemplatePurpose = (typeof TEMPLATE_PURPOSES)[number];

export const TEMPLATE_PURPOSE_LABELS: Record<TemplatePurpose, string> = {
  reception: 'Reception',
  operational: 'Operational',
  technical: 'Technical',
  maintenance: 'Maintenance',
  defect_verification: 'Defect verification',
};

/** Purposes a check (rather than a reception) is made from. */
export const CHECK_PURPOSES: readonly TemplatePurpose[] = [
  'operational',
  'technical',
  'maintenance',
];

/**
 * Who may not approve a verification they completed (DFW-006, DFW-007):
 * on by default for Major and Critical Defects, and can be widened or
 * turned off in the template.
 */
export const SEPARATION_RULES = ['major_critical', 'all', 'none'] as const;
export type SeparationRule = (typeof SEPARATION_RULES)[number];

export const SEPARATION_RULE_LABELS: Record<SeparationRule, string> = {
  major_critical: 'Required for Major and Critical Defects',
  all: 'Required for every Defect',
  none: 'Not required',
};

/** Whether a passed reception goes straight Online (REC-004). */
export const APPROVAL_MODES = ['automatic', 'manual'] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];

export const APPROVAL_MODE_LABELS: Record<ApprovalMode, string> = {
  automatic: 'Automatic approval when every rule passes',
  manual: 'Manual approval by a Supervisor, Manager or Admin',
};

export const QUESTION_TYPES = [
  'pass_fail',
  'yes_no',
  'single_select',
  'text',
  'number',
  'photo',
  'meter',
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  pass_fail: 'Pass / fail',
  yes_no: 'Yes / no',
  single_select: 'Single selection',
  text: 'Text',
  number: 'Number / measurement',
  photo: 'Photo or file',
  meter: 'Meter reading',
};

/** When a comment or photo must go with an answer (TMP-011). */
export const EVIDENCE_RULES = ['never', 'on_fail', 'always'] as const;
export type EvidenceRule = (typeof EVIDENCE_RULES)[number];

export const EVIDENCE_RULE_LABELS: Record<EvidenceRule, string> = {
  never: 'Optional',
  on_fail: 'Required on a fail',
  always: 'Always required',
};

export const DEFECT_SEVERITIES = ['minor', 'major', 'critical'] as const;
export type DefectSeverity = (typeof DEFECT_SEVERITIES)[number];

export const DEFECT_SEVERITY_LABELS: Record<DefectSeverity, string> = {
  minor: 'Minor',
  major: 'Major',
  critical: 'Critical',
};

export const RECEPTION_STATUSES = [
  'open',
  'returned',
  'submitted',
  'approved',
  'restricted',
  'cancelled',
] as const;
export type ReceptionStatus = (typeof RECEPTION_STATUSES)[number];

export const RECEPTION_STATUS_LABELS: Record<ReceptionStatus, string> = {
  open: 'In progress',
  returned: 'Returned for correction',
  submitted: 'Awaiting approval',
  approved: 'Approved',
  restricted: 'Restricted',
  cancelled: 'Cancelled',
};

// ------------------------------------------------------------- schedules

/** Supported recurrence (SCH-002). */
export const SCHEDULE_FREQUENCIES = [
  'daily',
  'weekly',
  'monthly',
  'quarterly',
  'annual',
  'custom',
] as const;
export type ScheduleFrequency = (typeof SCHEDULE_FREQUENCIES)[number];

export const SCHEDULE_FREQUENCY_LABELS: Record<ScheduleFrequency, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annual: 'Annual',
  custom: 'Custom interval',
};

export const SCHEDULE_UNITS = ['day', 'week', 'month', 'year'] as const;
export type ScheduleUnit = (typeof SCHEDULE_UNITS)[number];

export const SCHEDULE_UNIT_LABELS: Record<ScheduleUnit, string> = {
  day: 'days',
  week: 'weeks',
  month: 'months',
  year: 'years',
};

/** What the next due date counts from (SCH-009). */
export const SCHEDULE_BASES = ['completion', 'due_date'] as const;
export type ScheduleBasis = (typeof SCHEDULE_BASES)[number];

export const SCHEDULE_BASIS_LABELS: Record<ScheduleBasis, string> = {
  completion: 'From the date the last check was completed',
  due_date: 'From the last due date (fixed cycle)',
};

export const SCHEDULE_STATES = [
  'active',
  'paused',
  'plant_offline',
  'archived',
] as const;
export type ScheduleState = (typeof SCHEDULE_STATES)[number];

export const SCHEDULE_STATE_LABELS: Record<ScheduleState, string> = {
  active: 'Active',
  paused: 'Paused',
  plant_offline: 'Paused: plant out of service',
  archived: 'Ended',
};

// ----------------------------------------------------------------- checks

/** Stored check statuses (Appendix A). */
export const CHECK_STATUSES = [
  'scheduled',
  'due',
  'in_progress',
  'submitted',
  'returned',
  'completed',
  'rejected',
  'cancelled',
] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

/** As shown: Overdue is a due date passed without submission (SCH-007). */
export type CheckDisplayStatus = CheckStatus | 'overdue';

export const CHECK_STATUS_LABELS: Record<CheckDisplayStatus, string> = {
  scheduled: 'Scheduled',
  due: 'Due',
  in_progress: 'In Progress',
  submitted: 'Submitted/Awaiting Review',
  returned: 'Returned for correction',
  completed: 'Completed',
  rejected: 'Rejected',
  cancelled: 'Cancelled/Voided',
  overdue: 'Overdue',
};

/** Not yet submitted: can be answered, and can become Overdue. */
export const OPEN_CHECK_STATUSES: readonly CheckStatus[] = [
  'scheduled',
  'due',
  'in_progress',
  'returned',
];

export const CHECK_SOURCES = [
  'schedule',
  'manual',
  'defect_verification',
] as const;
export type CheckSource = (typeof CHECK_SOURCES)[number];

export const CHECK_SOURCE_LABELS: Record<CheckSource, string> = {
  schedule: 'Scheduled',
  manual: 'Assigned',
  defect_verification: 'Defect verification',
};

/** The list views of the Checks page. */
export const CHECK_VIEWS = [
  'mine',
  'due',
  'overdue',
  'upcoming',
  'review',
  'completed',
  'all',
] as const;
export type CheckView = (typeof CHECK_VIEWS)[number];

// ---------------------------------------------------------------- defects

export const DEFECT_STATUSES = ['open', 'in_progress', 'closed'] as const;
export type DefectStatus = (typeof DEFECT_STATUSES)[number];

export const DEFECT_STATUS_LABELS: Record<DefectStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  closed: 'Closed',
};

/** Where a Defect stands against its verification (DFW-004..011). */
export const VERIFICATION_STATES = [
  'not_started',
  'in_progress',
  'awaiting_approval',
  'approved',
  'returned',
] as const;
export type VerificationState = (typeof VERIFICATION_STATES)[number];

export const VERIFICATION_STATE_LABELS: Record<VerificationState, string> = {
  not_started: 'Verification not started',
  in_progress: 'Verification in progress',
  awaiting_approval: 'Verification awaiting approval',
  approved: 'Verification complete',
  returned: 'Verification returned',
};

// ---------------------------------------------------------- notifications

export const NOTIFICATION_KINDS = [
  'check_assigned',
  'check_overdue',
  'check_returned',
  'check_awaiting_review',
  'defect_raised',
  'defect_assigned',
  'defect_closed',
  'verification_awaiting_approval',
  'verification_no_approver',
  'plant_status_changed',
  'document_expiring',
  'document_expired',
  'seat_limit_reached',
  'organisation_expiring',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** How each trigger reads in settings, preferences and delivery history. */
export const NOTIFICATION_KIND_LABELS: Record<NotificationKind, string> = {
  check_assigned: 'Check assigned or due',
  check_overdue: 'Check overdue',
  check_returned: 'Check returned for correction',
  check_awaiting_review: 'Check awaiting review',
  defect_raised: 'Defect raised',
  defect_assigned: 'Defect assigned',
  defect_closed: 'Defect closed',
  verification_awaiting_approval: 'Verification awaiting approval',
  verification_no_approver: 'No separate verification approver',
  plant_status_changed: 'Plant status changed',
  document_expiring: 'Document approaching expiry',
  document_expired: 'Document expired',
  seat_limit_reached: 'All licensed seats in use',
  organisation_expiring: 'CoreCheck account expiring',
};

/** Who receives each trigger before an Admin adds anyone (NTF-002). */
export const NOTIFICATION_KIND_AUDIENCE: Record<NotificationKind, string> = {
  check_assigned: 'The assigned user, team or discipline',
  check_overdue:
    'The assigned user, team or discipline, and those who manage overdue work at the site',
  check_returned: 'Everyone who answered the check',
  check_awaiting_review: 'Reviewers at the site who took no part in the check',
  defect_raised: 'Those who assign Defects at the site',
  defect_assigned: 'The user the Defect is assigned to',
  defect_closed:
    'Who raised and worked the Defect; those who return plant to service if it is still Offline',
  verification_awaiting_approval:
    'Approvers at the site who took no part in the verification',
  verification_no_approver: 'Managers and Admins at the site',
  plant_status_changed: 'Those who return plant to service at the site',
  document_expiring: 'Those who manage documents at the site',
  document_expired: 'Those who manage documents at the site',
  seat_limit_reached: 'Those who manage users',
  organisation_expiring: 'Those who manage users',
};

export const NOTIFICATION_CHANNELS = ['in_app', 'email', 'push'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_CHANNEL_LABELS: Record<NotificationChannel, string> =
  {
    in_app: 'In-app',
    email: 'Email',
    push: 'Push',
  };

/** How urgent a notification is (NTF-005); shown with text, not colour alone. */
export const NOTIFICATION_URGENCIES = ['normal', 'high', 'critical'] as const;
export type NotificationUrgency = (typeof NOTIFICATION_URGENCIES)[number];

export const NOTIFICATION_URGENCY_LABELS: Record<NotificationUrgency, string> =
  {
    normal: 'Normal',
    high: 'High',
    critical: 'Critical',
  };

/**
 * Triggers whose record can still be waiting after a while, so an Admin can
 * escalate them (NTF-003): the check is still overdue or unreviewed, the
 * Defect still unassigned or not started, the approval still missing.
 */
export const ESCALATABLE_NOTIFICATION_KINDS: readonly NotificationKind[] = [
  'check_overdue',
  'check_awaiting_review',
  'defect_raised',
  'defect_assigned',
  'verification_awaiting_approval',
  'verification_no_approver',
];

export const NOTIFICATION_DELIVERY_STATUSES = [
  'queued',
  'sent',
  'failed',
  'skipped',
  'cancelled',
  'bounced',
] as const;
export type NotificationDeliveryStatus =
  (typeof NOTIFICATION_DELIVERY_STATUSES)[number];

export const NOTIFICATION_DELIVERY_STATUS_LABELS: Record<
  NotificationDeliveryStatus,
  string
> = {
  queued: 'Queued',
  sent: 'Sent',
  failed: 'Failed',
  skipped: 'Not sent',
  cancelled: 'Cancelled',
  bounced: 'Bounced',
};

export const DEVICE_PLATFORMS = ['ios', 'android'] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];
