/**
 * Audit action names and how they read in the audit history views. Actions
 * are dotted: the first segment is the category the views filter on.
 */
export const AUDIT_ACTIONS = {
  // Authentication and sessions (SEC-004)
  'auth.login.succeeded': 'Signed in',
  'auth.login.failed': 'Failed sign-in attempt',
  'auth.login.blocked': 'Sign-in blocked',
  'auth.account.locked': 'Account locked after failed attempts',
  'auth.logout': 'Signed out',
  'auth.session.replaced': 'Session ended by a sign-in on another device',
  'auth.pin.changed': 'PIN changed',

  // User administration (ROL-006, SEC-004)
  'user.imported': 'Users imported',
  'user.created': 'User created',
  'user.updated': 'User details updated',
  'user.role.changed': 'Role changed',
  'user.scope.changed': 'Access scope changed',
  'user.deactivated': 'User deactivated',
  'user.reactivated': 'User reactivated',
  'user.pin.reset': 'PIN reset',
  'user.unlocked': 'Account unlocked',
  'seat_limit.reached': 'Seat limit reached',

  // Roles (ROL-006)
  'role.created': 'Role created',
  'role.updated': 'Role updated',
  'role.archived': 'Role archived',
  'role.restored': 'Role restored',

  // Organisation structure
  'site.created': 'Site created',
  'site.updated': 'Site updated',
  'site.archived': 'Site archived',
  'site.restored': 'Site restored',
  'area.created': 'Area created',
  'area.updated': 'Area updated',
  'area.archived': 'Area archived',
  'area.restored': 'Area restored',
  'team.created': 'Team created',
  'team.updated': 'Team updated',
  'team.archived': 'Team archived',
  'team.restored': 'Team restored',
  'discipline.created': 'Discipline created',
  'discipline.updated': 'Discipline updated',
  'discipline.archived': 'Discipline archived',
  'discipline.restored': 'Discipline restored',

  // Plant configuration (ADM-003)
  'plant_type.created': 'Plant type created',
  'plant_type.updated': 'Plant type updated',
  'plant_type.archived': 'Plant type archived',
  'plant_type.restored': 'Plant type restored',
  'plant_type.requirements_changed': 'Mandatory documents changed',
  'plant_category.created': 'Plant category created',
  'plant_category.updated': 'Plant category updated',
  'plant_category.archived': 'Plant category archived',
  'plant_category.restored': 'Plant category restored',
  'plant_company.created': 'Owner or hire company created',
  'plant_company.updated': 'Owner or hire company updated',
  'plant_company.archived': 'Owner or hire company archived',
  'plant_company.restored': 'Owner or hire company restored',
  'custom_field.created': 'Custom field created',
  'custom_field.updated': 'Custom field updated',
  'custom_field.archived': 'Custom field archived',
  'custom_field.restored': 'Custom field restored',
  'meter_type.created': 'Meter type created',
  'meter_type.updated': 'Meter type updated',
  'meter_type.archived': 'Meter type archived',
  'meter_type.restored': 'Meter type restored',
  'document_type.created': 'Document type created',
  'document_type.updated': 'Document type updated',
  'document_type.archived': 'Document type archived',
  'document_type.restored': 'Document type restored',

  // Plant (PLC-007, PLT-AC-03)
  'plant.created': 'Plant registered',
  'plant.updated': 'Plant details updated',
  'plant.restricted': 'Plant restricted',
  'plant.returned_to_service': 'Plant returned to service',
  'plant.archived': 'Plant archived',
  'plant.restored': 'Plant restored',
  'plant.exported': 'Plant register exported',
  'plant.imported': 'Plant imported',
  'plant_settings.updated': 'Required plant details changed',

  // Documents (DOC-002..008)
  'document.uploaded': 'Document uploaded',
  'document.replaced': 'Document replaced',
  'document.verified': 'Document verified',
  'document.rejected': 'Document rejected',
  'document.archived': 'Document archived',
  'document.restored': 'Document restored',
  'plant.approved': 'Plant approved',

  // Meter readings (MTR-004, MTR-005)
  'meter.recorded': 'Meter reading recorded',
  'meter.corrected': 'Meter reading corrected',

  // Templates and reception (TMP-001..005, FRD 8)
  'template.created': 'Template created',
  'template.updated': 'Template draft saved',
  'template.published': 'Template version published',
  'template.archived': 'Template archived',
  'template.restored': 'Template restored',
  'reception.assigned': 'Reception check assigned',
  'reception.submitted': 'Reception submitted',
  'reception.approved': 'Reception approved',
  'reception.returned': 'Reception returned for correction',
  'reception.cancelled': 'Reception check cancelled',
  'template.duplicated': 'Template duplicated',
  'template.imported': 'Templates imported as Draft',
  'template.applied_to_checks': 'New version applied to checks not started',

  // Schedules (FRD 11)
  'schedule.created': 'Schedule created',
  'schedule.updated': 'Schedule changed',
  'schedule.paused': 'Schedule paused',
  'schedule.resumed': 'Schedule resumed',
  'schedule.archived': 'Schedule ended',

  // Checks (FRD 12)
  'check.created': 'Check assigned',
  'check.generated': 'Check generated by schedule',
  'check.assigned': 'Check reassigned',
  'check.rescheduled': 'Check rescheduled',
  'check.started': 'Check started',
  'check.submitted': 'Check submitted',
  'check.submission_rejected': 'Later submission refused',
  'check.approved': 'Check approved',
  'check.rejected': 'Check rejected',
  'check.returned': 'Check returned for correction',
  'check.reopened': 'Check reopened',
  'check.edited': 'Submitted answers edited',
  'check.cancelled': 'Check cancelled',
  'check.exported': 'Check exported',
  'check.version_applied': 'Check moved to a new template version',

  // Defects (FRD 13)
  'defect.raised': 'Defect raised',
  'defect.assigned': 'Defect assigned',
  'defect.classified': 'Defect severity changed',
  'defect.started': 'Defect in progress',
  'defect.work_recorded': 'Corrective action recorded',
  'defect.evidence_added': 'Repair evidence added',
  'defect.evidence_removed': 'Repair evidence removed',
  'defect.verification_started': 'Verification check started',
  'defect.verification_approved': 'Verification approved',
  'defect.verification_override': 'Separation of duties overridden',
  'defect.no_approver': 'No separate approver available',
  'defect.closed': 'Defect closed',
  'defect.reopened': 'Defect reopened',
  'defect.exported': 'Defect list exported',

  // Reports
  'report.exported': 'Report exported',

  // Notifications (NTF-003, NTF-004)
  'notification.rule_changed': 'Notification settings changed',
  'notification.preference_changed': 'Notification preference changed',
  'notification.escalated': 'Notification escalated',
  'device.registered': 'Mobile device registered for push',
  'device.removed': 'Mobile device removed from push',
  'plant.defect_override': 'Returned to service despite an open Defect',

  'audit.exported': 'Audit history exported',

  // Retention and cold storage (AUD-005..007)
  'retention.changed': 'Data retention changed',
  'cold_storage.moved': 'Records moved to cold storage',
  'cold_storage.retrieved': 'Record retrieved from cold storage',
  'cold_storage.exported': 'Cold storage exported',

  // Internal provisioning (IAD-004)
  'organisation.created': 'Organisation created',
  'organisation.updated': 'Organisation updated',
  'organisation.suspended': 'Organisation suspended',
  'organisation.activated': 'Organisation activated',
  'organisation.archived': 'Organisation archived',
  'staff.login.succeeded': 'Staff signed in',
  'staff.login.failed': 'Failed staff sign-in attempt',
  'staff.account.locked': 'Staff account locked',
  'staff.logout': 'Staff signed out',
  'staff.mfa.enabled': 'Two-factor authentication enabled',
  'staff.password.changed': 'Staff password changed',
  'staff.created': 'Staff member created',
  'staff.updated': 'Staff member updated',
  'staff.password.reset': 'Staff password reset',

  // Offline sync proof of concept
  'poc.check.submitted': 'Check submitted',
  'poc.check.submission_rejected': 'Later submission rejected',
} as const;

export type AuditAction = keyof typeof AUDIT_ACTIONS;

/**
 * Operational history is the work on plant, checks and Defects; security
 * history is access, settings and structure (Appendix C). Platform entries
 * are CoreCheck's own and never reach an organisation.
 */
export const AUDIT_VIEWS = ['operational', 'security'] as const;
export type AuditView = (typeof AUDIT_VIEWS)[number];

export const AUDIT_CATEGORIES = [
  { key: 'auth', label: 'Sign-in and sessions', view: 'security' },
  { key: 'user', label: 'Users', view: 'security' },
  { key: 'role', label: 'Roles', view: 'security' },
  { key: 'site', label: 'Sites', view: 'security' },
  { key: 'area', label: 'Areas', view: 'security' },
  { key: 'team', label: 'Teams', view: 'security' },
  { key: 'discipline', label: 'Disciplines', view: 'security' },
  { key: 'plant_type', label: 'Plant types', view: 'security' },
  { key: 'plant_category', label: 'Plant categories', view: 'security' },
  { key: 'plant_company', label: 'Owners and hire companies', view: 'security' },
  { key: 'custom_field', label: 'Custom fields', view: 'security' },
  { key: 'meter_type', label: 'Meter types', view: 'security' },
  { key: 'document_type', label: 'Document types', view: 'security' },
  { key: 'plant', label: 'Plant', view: 'operational' },
  { key: 'document', label: 'Documents', view: 'operational' },
  { key: 'meter', label: 'Meter readings', view: 'operational' },
  { key: 'template', label: 'Templates', view: 'security' },
  { key: 'reception', label: 'Reception', view: 'operational' },
  { key: 'schedule', label: 'Schedules', view: 'operational' },
  { key: 'check', label: 'Checks', view: 'operational' },
  { key: 'defect', label: 'Defects', view: 'operational' },
  { key: 'report', label: 'Reports', view: 'operational' },
  { key: 'seat_limit', label: 'Seats', view: 'security' },
  { key: 'notification', label: 'Notifications', view: 'security' },
  { key: 'device', label: 'Mobile devices', view: 'security' },
  { key: 'organisation', label: 'Organisations', view: 'platform' },
  { key: 'staff', label: 'CoreCheck staff', view: 'platform' },
  { key: 'poc', label: 'Offline sync', view: 'security' },
  { key: 'audit', label: 'Audit exports', view: 'security' },
  { key: 'retention', label: 'Data retention', view: 'security' },
  { key: 'cold_storage', label: 'Cold storage', view: 'operational' },
] as const;

export const auditActionLabel = (action: string): string =>
  (AUDIT_ACTIONS as Record<string, string>)[action] ?? action;
