import { Column, Entity, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { normaliseQuestion } from '@corecheck/shared';
import type {
  AnswerValue,
  ApprovalMode,
  CheckSource,
  CheckStatus,
  DefectSeverity,
  DefectStatus,
  DevicePlatform,
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationKind,
  NotificationUrgency,
  ScheduleBasis,
  ScheduleFrequency,
  ScheduleUnit,
  SeparationRule,
  TemplateEligibility,
  TemplateImportRowStatus,
  UserImportColumn,
  TemplateRecurrence,
  ClientType,
  CustomFieldType,
  CustomValue,
  DocumentVerification,
  ImportRowStatus,
  PlantDetailKey,
  OrganisationStatus,
  PlantCompanyKind,
  PlantOwnership,
  PlantStatus,
  ReceptionStatus,
  RestrictionReason,
  PocCheckStatus,
  PocQuestionKey,
  StaffRole,
  StaffStatus,
  StandardRoleKey,
  TemplatePurpose,
  TemplateQuestion,
  UserStatus,
} from '@corecheck/shared';

/**
 * Entity mappings for the tables created by the migrations. Relations are
 * resolved in queries rather than declared here: child tables reference their
 * parents by composite (id, org_id) keys, which the database enforces.
 * Column types are spelled out because the API is compiled without relying on
 * reflected design types.
 */

const SCHEMA = 'corecheck';

/** A jsonb column holding an object. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type JsonObject = Record<string, any>;

@Entity({ schema: SCHEMA, name: 'organisations' })
export class OrganisationEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('text') name!: string;
  @Column('text') industry!: string;
  @Column('text') contactName!: string;
  @Column('text') contactEmail!: string;
  @Column('text') contactPhone!: string;
  @Column('text') address!: string;
  @Column('text') country!: string;
  @Column('text') timeZone!: string;
  @Column('integer') seatLimit!: number;
  @Column('date') startsOn!: string;
  @Column('date') expiresOn!: string;
  @Column('text') status!: OrganisationStatus;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'roles' })
export class RoleEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text', { nullable: true }) standardKey!: StandardRoleKey | null;
  @Column('text') name!: string;
  @Column('text') description!: string;
  @Column('boolean') orgWideScope!: boolean;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'role_permissions' })
export class RolePermissionEntity {
  @PrimaryColumn('uuid') roleId!: string;
  @PrimaryColumn('text') permission!: string;
  @Column('uuid') orgId!: string;
}

@Entity({ schema: SCHEMA, name: 'users' })
export class UserEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') firstName!: string;
  @Column('text') lastName!: string;
  @Column('text') username!: string;
  @Column('text', { nullable: true }) email!: string | null;
  @Column('uuid') roleId!: string;
  @Column('text') status!: UserStatus;
  @Column('text') pinHash!: string;
  @Column('boolean') mustChangePin!: boolean;
  @Column('timestamptz', { nullable: true }) tempPinExpiresAt!: Date | null;
  @Column('integer') failedPinAttempts!: number;
  @Column('timestamptz', { nullable: true }) lockedAt!: Date | null;
  @Column('timestamptz', { nullable: true }) lastLoginAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'user_sessions' })
export class UserSessionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') userId!: string;
  @Column('text') tokenHash!: string;
  @Column('text') client!: ClientType;
  @Column('text', { nullable: true }) ip!: string | null;
  @Column('text', { nullable: true }) userAgent!: string | null;
  @Column('timestamptz') createdAt!: Date;
  @Column('timestamptz') lastSeenAt!: Date;
  @Column('timestamptz') expiresAt!: Date;
  @Column('integer') idleTimeoutSeconds!: number;
  @Column('timestamptz', { nullable: true }) revokedAt!: Date | null;
  @Column('text', { nullable: true }) revokeReason!: string | null;
}

@Entity({ schema: SCHEMA, name: 'sites' })
export class SiteEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') name!: string;
  @Column('text', { nullable: true }) code!: string | null;
  @Column('text', { nullable: true }) address!: string | null;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'site_areas' })
export class AreaEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') siteId!: string;
  @Column('text') name!: string;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'teams' })
export class TeamEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') name!: string;
  @Column('text', { nullable: true }) description!: string | null;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'disciplines' })
export class DisciplineEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') name!: string;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'user_sites' })
export class UserSiteEntity {
  @PrimaryColumn('uuid') userId!: string;
  @PrimaryColumn('uuid') siteId!: string;
  @Column('uuid') orgId!: string;
}

@Entity({ schema: SCHEMA, name: 'user_teams' })
export class UserTeamEntity {
  @PrimaryColumn('uuid') userId!: string;
  @PrimaryColumn('uuid') teamId!: string;
  @Column('uuid') orgId!: string;
}

@Entity({ schema: SCHEMA, name: 'user_disciplines' })
export class UserDisciplineEntity {
  @PrimaryColumn('uuid') userId!: string;
  @PrimaryColumn('uuid') disciplineId!: string;
  @Column('uuid') orgId!: string;
}

@Entity({ schema: SCHEMA, name: 'platform_staff' })
export class PlatformStaffEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('text') email!: string;
  @Column('text') name!: string;
  @Column('text') staffRole!: StaffRole;
  @Column('text') passwordHash!: string;
  @Column('boolean') mustChangePassword!: boolean;
  @Column('text', { nullable: true }) mfaSecretEncrypted!: string | null;
  @Column('text', { nullable: true }) mfaPendingSecretEncrypted!: string | null;
  @Column('timestamptz', { nullable: true }) mfaEnabledAt!: Date | null;
  @Column('text') status!: StaffStatus;
  @Column('integer') failedLoginAttempts!: number;
  @Column('timestamptz', { nullable: true }) lockedAt!: Date | null;
  @Column('timestamptz', { nullable: true }) lastLoginAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'staff_sessions' })
export class StaffSessionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') staffId!: string;
  @Column('text') tokenHash!: string;
  @Column('timestamptz', { nullable: true }) mfaVerifiedAt!: Date | null;
  @Column('text', { nullable: true }) ip!: string | null;
  @Column('text', { nullable: true }) userAgent!: string | null;
  @Column('timestamptz') createdAt!: Date;
  @Column('timestamptz') lastSeenAt!: Date;
  @Column('timestamptz') expiresAt!: Date;
  @Column('integer') idleTimeoutSeconds!: number;
  @Column('timestamptz', { nullable: true }) revokedAt!: Date | null;
  @Column('text', { nullable: true }) revokeReason!: string | null;
}

@Entity({ schema: SCHEMA, name: 'audit_events' })
export class AuditEventEntity {
  @PrimaryGeneratedColumn('identity', {
    type: 'bigint',
    generatedIdentity: 'ALWAYS',
  })
  id!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  occurredAt!: Date;
  @Column('text') scope!: 'tenant' | 'platform';
  @Column('uuid', { nullable: true }) orgId!: string | null;
  @Column('text') actorType!: 'user' | 'staff' | 'system';
  @Column('uuid', { nullable: true }) actorId!: string | null;
  @Column('text', { nullable: true }) actorName!: string | null;
  @Column('text') action!: string;
  @Column('text', { nullable: true }) entityType!: string | null;
  @Column('text', { nullable: true }) entityId!: string | null;
  @Column('text') summary!: string;
  @Column('jsonb', { nullable: true }) before!: JsonObject | null;
  @Column('jsonb', { nullable: true }) after!: JsonObject | null;
  @Column('jsonb') metadata!: JsonObject;
}

@Entity({ schema: SCHEMA, name: 'poc_checks' })
export class PocCheckEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') siteId!: string;
  @Column('text') title!: string;
  @Column('text') plantLabel!: string;
  @Column('text') status!: PocCheckStatus;
  @Column('uuid', { nullable: true }) submittedBy!: string | null;
  @Column('timestamptz', { nullable: true }) submittedAt!: Date | null;
  @Column('timestamptz', { nullable: true }) submittedOnDeviceAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'poc_answers' })
export class PocAnswerEntity {
  @PrimaryColumn('uuid') checkId!: string;
  @PrimaryColumn('text') questionKey!: PocQuestionKey;
  @Column('uuid') orgId!: string;
  @Column('text') value!: string;
  @Column('uuid') answeredBy!: string;
  @Column('timestamptz') answeredAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  receivedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'poc_evidence' })
export class PocEvidenceEntity {
  @PrimaryColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') checkId!: string;
  @Column('text') questionKey!: PocQuestionKey;
  @Column('text') storagePath!: string;
  @Column('text') contentType!: string;
  @Column('integer') sizeBytes!: number;
  @Column('uuid') uploadedBy!: string;
  @Column('timestamptz') capturedAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  receivedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'poc_mutations' })
export class PocMutationEntity {
  @PrimaryColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') userId!: string;
  @Column('jsonb') result!: JsonObject;
  @Column({ type: 'timestamptz', insert: false, update: false })
  receivedAt!: Date;
}

// ------------------------------------------- plant configuration (M2)

@Entity({ schema: SCHEMA, name: 'plant_types' })
export class PlantTypeEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') name!: string;
  @Column('text', { nullable: true }) description!: string | null;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'plant_categories' })
export class PlantCategoryEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') name!: string;
  @Column('text', { nullable: true }) description!: string | null;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'plant_companies' })
export class PlantCompanyEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') kind!: PlantCompanyKind;
  @Column('text') name!: string;
  @Column('text', { nullable: true }) contactName!: string | null;
  @Column('text', { nullable: true }) contactPhone!: string | null;
  @Column('text', { nullable: true }) contactEmail!: string | null;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'plant_custom_fields' })
export class PlantCustomFieldEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') label!: string;
  @Column('text') fieldType!: CustomFieldType;
  @Column('jsonb') options!: string[];
  @Column('boolean') required!: boolean;
  @Column('integer') sortOrder!: number;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'meter_types' })
export class MeterTypeEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') name!: string;
  @Column('text') unit!: string;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'document_types' })
export class DocumentTypeEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') name!: string;
  @Column('text', { nullable: true }) description!: string | null;
  @Column('boolean') hasExpiry!: boolean;
  @Column('integer') warningDays!: number;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'plant_type_required_documents' })
export class PlantTypeRequiredDocumentEntity {
  @PrimaryColumn('uuid') plantTypeId!: string;
  @PrimaryColumn('uuid') documentTypeId!: string;
  @Column('uuid') orgId!: string;
}

// ------------------------------------------------------------ plant (M2)

@Entity({ schema: SCHEMA, name: 'plants' })
export class PlantEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  /** Marked and cleared only by RetentionService. */
  @Column({ type: 'timestamptz', nullable: true, insert: false, update: false })
  coldStoredAt!: Date | null;
  @Column('uuid') orgId!: string;
  @Column('text') assetId!: string;
  @Column('text', { nullable: true }) plantNumber!: string | null;
  @Column('text', { nullable: true }) serialNumber!: string | null;
  @Column('text') name!: string;
  @Column('uuid') plantTypeId!: string;
  @Column('uuid', { nullable: true }) categoryId!: string | null;
  @Column('text', { nullable: true }) make!: string | null;
  @Column('text', { nullable: true }) model!: string | null;
  @Column('text') ownership!: PlantOwnership;
  @Column('uuid') companyId!: string;
  @Column('uuid') siteId!: string;
  @Column('uuid', { nullable: true }) areaId!: string | null;
  @Column('jsonb') customValues!: Record<string, CustomValue>;
  @Column('text') status!: PlantStatus;
  @Column('text', { nullable: true })
  restrictionReason!: RestrictionReason | null;
  @Column('text', { nullable: true }) statusNote!: string | null;
  @Column('timestamptz') statusChangedAt!: Date;
  @Column('uuid', { nullable: true }) statusChangedBy!: string | null;
  @Column('timestamptz', { nullable: true }) approvedAt!: Date | null;
  @Column('uuid', { nullable: true }) approvedBy!: string | null;
  @Column('date', { nullable: true }) complianceOverrideUntil!: string | null;
  @Column('text', { nullable: true }) complianceOverrideNote!: string | null;
  @Column('uuid', { nullable: true }) complianceOverrideBy!: string | null;
  @Column('text') qrToken!: string;
  @Column('uuid') createdBy!: string;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'plant_disciplines' })
export class PlantDisciplineEntity {
  @PrimaryColumn('uuid') plantId!: string;
  @PrimaryColumn('uuid') disciplineId!: string;
  @Column('uuid') orgId!: string;
}

@Entity({ schema: SCHEMA, name: 'plant_documents' })
export class PlantDocumentEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') plantId!: string;
  @Column('uuid') documentTypeId!: string;
  @Column('uuid', { nullable: true }) currentVersionId!: string | null;
  @Column('uuid') createdBy!: string;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'plant_document_versions' })
export class PlantDocumentVersionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  /** Marked and cleared only by RetentionService. */
  @Column({ type: 'timestamptz', nullable: true, insert: false, update: false })
  coldStoredAt!: Date | null;
  @Column('uuid') orgId!: string;
  @Column('uuid') documentId!: string;
  @Column('integer') version!: number;
  @Column('text', { nullable: true }) reference!: string | null;
  @Column('date', { nullable: true }) issuedOn!: string | null;
  @Column('date', { nullable: true }) expiresOn!: string | null;
  @Column('text') storagePath!: string;
  @Column('text') fileName!: string;
  @Column('text') contentType!: string;
  @Column('integer') sizeBytes!: number;
  @Column('uuid') uploadedBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  uploadedAt!: Date;
  @Column('text') verification!: DocumentVerification;
  @Column('uuid', { nullable: true }) verifiedBy!: string | null;
  @Column('timestamptz', { nullable: true }) verifiedAt!: Date | null;
  @Column('text', { nullable: true }) rejectionReason!: string | null;
}

// ----------------------------------------- templates and reception (M2)

@Entity({ schema: SCHEMA, name: 'check_templates' })
export class CheckTemplateEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') purpose!: TemplatePurpose;
  @Column('text') name!: string;
  @Column('text', { nullable: true }) description!: string | null;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column('uuid') createdBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'check_template_versions' })
export class CheckTemplateVersionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') templateId!: string;
  @Column('integer') version!: number;
  @Column('text') state!: 'draft' | 'published';
  @Column('text') approvalMode!: ApprovalMode;
  /** Read back with settings added since filled in (normaliseQuestion). */
  @Column('jsonb', {
    transformer: {
      to: (value: TemplateQuestion[]) => value,
      from: (value: TemplateQuestion[] | null) =>
        (value ?? []).map((question) => normaliseQuestion(question)),
    },
  })
  questions!: TemplateQuestion[];
  @Column('jsonb') eligibility!: Partial<TemplateEligibility>;
  @Column('text') separation!: SeparationRule;
  @Column('boolean') requireCorrectiveAction!: boolean;
  @Column('boolean') requireRepairEvidence!: boolean;
  @Column('jsonb', { nullable: true })
  recurrence!: TemplateRecurrence | null;
  @Column('timestamptz', { nullable: true }) publishedAt!: Date | null;
  @Column('uuid', { nullable: true }) publishedBy!: string | null;
  @Column('uuid') createdBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'reception_checks' })
export class ReceptionCheckEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') plantId!: string;
  @Column('uuid') templateVersionId!: string;
  @Column('text') status!: ReceptionStatus;
  @Column('uuid') assignedBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  assignedAt!: Date;
  @Column('uuid', { nullable: true }) submittedBy!: string | null;
  @Column('timestamptz', { nullable: true }) submittedAt!: Date | null;
  @Column('uuid', { nullable: true }) reviewedBy!: string | null;
  @Column('timestamptz', { nullable: true }) reviewedAt!: Date | null;
  @Column('text', { nullable: true }) reviewComment!: string | null;
  @Column('jsonb') outcomeReasons!: string[];
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'reception_answers' })
export class ReceptionAnswerEntity {
  @PrimaryColumn('uuid') checkId!: string;
  @PrimaryColumn('text') questionId!: string;
  @Column('uuid') orgId!: string;
  @Column('jsonb', { nullable: true }) value!: AnswerValue;
  @Column('text', { nullable: true }) comment!: string | null;
  @Column('uuid') answeredBy!: string;
  @Column('timestamptz') answeredAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'reception_evidence' })
export class ReceptionEvidenceEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') checkId!: string;
  @Column('text') questionId!: string;
  @Column('text') storagePath!: string;
  @Column('text') fileName!: string;
  @Column('text') contentType!: string;
  @Column('integer') sizeBytes!: number;
  @Column('uuid') uploadedBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  uploadedAt!: Date;
  @Column('timestamptz', { nullable: true }) removedAt!: Date | null;
}

/** An answer as it stood when submitted, with its photo ids. */
export interface SubmittedAnswer {
  questionId: string;
  value: AnswerValue;
  comment: string | null;
  answeredBy: string;
  answeredAt: string;
  photos: string[];
}

@Entity({ schema: SCHEMA, name: 'reception_submissions' })
export class ReceptionSubmissionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') checkId!: string;
  @Column('uuid') submittedBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  submittedAt!: Date;
  @Column('jsonb') answers!: SubmittedAnswer[];
  @Column('text') outcome!: 'awaiting_approval' | 'approved' | 'restricted';
  @Column('jsonb') outcomeReasons!: string[];
}

// ------------------------------------------------- meter readings (M2)

@Entity({ schema: SCHEMA, name: 'meter_readings' })
export class MeterReadingEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') plantId!: string;
  @Column('uuid') meterTypeId!: string;
  /** numeric comes back from pg as text, keeping its exact value. */
  @Column('numeric') value!: string;
  @Column('text') unit!: string;
  @Column('timestamptz') readAt!: Date;
  @Column('text') source!: 'manual' | 'reception' | 'check';
  /** The reception it came from. */
  @Column('uuid', { nullable: true }) checkId!: string | null;
  /** The check (inspection) it came from. */
  @Column('uuid', { nullable: true }) inspectionId!: string | null;
  @Column('uuid') recordedBy!: string;
  /** Why a reading is below the meter's latest (replaced or reset meter). */
  @Column('text', { nullable: true }) resetReason!: string | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'meter_reading_corrections' })
export class MeterReadingCorrectionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') readingId!: string;
  @Column('numeric') previousValue!: string;
  @Column('numeric') newValue!: string;
  @Column('text') reason!: string;
  @Column('uuid') correctedBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  correctedAt!: Date;
}

// --------------------------------------------------- plant imports (M2)

@Entity({ schema: SCHEMA, name: 'plant_imports' })
export class PlantImportEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') fileName!: string;
  @Column('uuid') createdBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'plant_import_rows' })
export class PlantImportRowEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') importId!: string;
  @Column('integer') rowNumber!: number;
  @Column('jsonb') data!: Record<string, string>;
  @Column('text') status!: ImportRowStatus;
  @Column('jsonb') problems!: string[];
  @Column('jsonb') warnings!: string[];
  @Column('boolean') confirmed!: boolean;
  @Column('uuid', { nullable: true }) existingPlantId!: string | null;
  @Column('jsonb') matchingPlantIds!: string[];
  @Column('uuid', { nullable: true }) plantId!: string | null;
}

@Entity({ schema: SCHEMA, name: 'plant_settings' })
export class PlantSettingsEntity {
  @PrimaryColumn('uuid') orgId!: string;
  @Column('jsonb') requiredFields!: PlantDetailKey[];
}

// ------------------------------------------- schedules and checks (M3)

@Entity({ schema: SCHEMA, name: 'check_schedules' })
export class CheckScheduleEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') name!: string;
  @Column('uuid') templateId!: string;
  @Column('uuid') plantId!: string;
  @Column('text') frequency!: ScheduleFrequency;
  @Column('text', { nullable: true }) customUnit!: ScheduleUnit | null;
  @Column('integer', { nullable: true }) customCount!: number | null;
  @Column('text') basis!: ScheduleBasis;
  @Column('date') startOn!: string;
  @Column('date') nextDueOn!: string;
  @Column('boolean') requiresApproval!: boolean;
  @Column('uuid', { nullable: true }) assigneeUserId!: string | null;
  @Column('uuid', { nullable: true }) assigneeTeamId!: string | null;
  @Column('uuid', { nullable: true }) assigneeDisciplineId!: string | null;
  @Column('timestamptz', { nullable: true }) pausedAt!: Date | null;
  @Column('uuid', { nullable: true }) pausedBy!: string | null;
  @Column('text', { nullable: true }) pauseReason!: string | null;
  @Column('timestamptz', { nullable: true }) plantPausedAt!: Date | null;
  @Column('timestamptz', { nullable: true }) archivedAt!: Date | null;
  @Column('uuid') createdBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'checks' })
export class CheckEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  /** Marked and cleared only by RetentionService. */
  @Column({ type: 'timestamptz', nullable: true, insert: false, update: false })
  coldStoredAt!: Date | null;
  @Column('uuid') orgId!: string;
  /** Numbered by the database on insert. */
  @Column({ type: 'integer', insert: false, update: false }) refNo!: number;
  @Column('uuid') plantId!: string;
  @Column('uuid') templateVersionId!: string;
  @Column('text') source!: CheckSource;
  @Column('uuid', { nullable: true }) scheduleId!: string | null;
  @Column('uuid', { nullable: true }) defectId!: string | null;
  @Column('text') status!: CheckStatus;
  @Column('uuid', { nullable: true }) assigneeUserId!: string | null;
  @Column('uuid', { nullable: true }) assigneeTeamId!: string | null;
  @Column('uuid', { nullable: true }) assigneeDisciplineId!: string | null;
  @Column('date', { nullable: true }) availableOn!: string | null;
  @Column('date', { nullable: true }) dueOn!: string | null;
  @Column('boolean') requiresReview!: boolean;
  @Column('boolean') separationRequired!: boolean;
  @Column('uuid', { nullable: true }) createdBy!: string | null;
  @Column('timestamptz', { nullable: true }) startedAt!: Date | null;
  @Column('uuid', { nullable: true }) startedBy!: string | null;
  @Column('timestamptz', { nullable: true }) submittedAt!: Date | null;
  @Column('uuid', { nullable: true }) submittedBy!: string | null;
  @Column('timestamptz', { nullable: true }) reviewedAt!: Date | null;
  @Column('uuid', { nullable: true }) reviewedBy!: string | null;
  @Column('text', { nullable: true }) reviewComment!: string | null;
  @Column('text', { nullable: true }) reviewOverrideReason!: string | null;
  @Column('timestamptz', { nullable: true }) completedAt!: Date | null;
  @Column('timestamptz', { nullable: true }) cancelledAt!: Date | null;
  @Column('uuid', { nullable: true }) cancelledBy!: string | null;
  @Column('text', { nullable: true }) cancelReason!: string | null;
  @Column('timestamptz', { nullable: true }) overdueNotifiedAt!: Date | null;
  @Column('jsonb') outcomeReasons!: string[];
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'check_answers' })
export class CheckAnswerEntity {
  @PrimaryColumn('uuid') checkId!: string;
  @PrimaryColumn('text') questionId!: string;
  @Column('uuid') orgId!: string;
  @Column('jsonb', { nullable: true }) value!: AnswerValue;
  @Column('text', { nullable: true }) comment!: string | null;
  @Column('uuid') answeredBy!: string;
  @Column('timestamptz') answeredAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'check_answer_changes' })
export class CheckAnswerChangeEntity {
  @PrimaryGeneratedColumn('increment') id!: number;
  @Column('uuid') orgId!: string;
  @Column('uuid') checkId!: string;
  @Column('text') questionId!: string;
  @Column('jsonb', { nullable: true }) previousValue!: AnswerValue;
  @Column('text', { nullable: true }) previousComment!: string | null;
  @Column('jsonb', { nullable: true }) value!: AnswerValue;
  @Column('text', { nullable: true }) comment!: string | null;
  @Column('uuid') changedBy!: string;
  @Column('timestamptz') changedAt!: Date;
  @Column('boolean') afterSubmission!: boolean;
  @Column('text', { nullable: true }) reason!: string | null;
}

@Entity({ schema: SCHEMA, name: 'check_evidence' })
export class CheckEvidenceEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') checkId!: string;
  @Column('text') questionId!: string;
  /** The mobile app's id for the file, so a resend is kept once. */
  @Column('text', { nullable: true }) clientId!: string | null;
  @Column('text') storagePath!: string;
  @Column('text') fileName!: string;
  @Column('text') contentType!: string;
  @Column('integer') sizeBytes!: number;
  @Column('uuid') uploadedBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  uploadedAt!: Date;
  @Column('timestamptz', { nullable: true }) removedAt!: Date | null;
  @Column('uuid', { nullable: true }) removedBy!: string | null;
}

/** An answer as it stood when a check was submitted. */
export interface SubmittedCheckAnswer {
  questionId: string;
  value: AnswerValue;
  comment: string | null;
  answeredBy: string;
  answeredAt: string;
  evidence: string[];
}

@Entity({ schema: SCHEMA, name: 'check_submissions' })
export class CheckSubmissionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') checkId!: string;
  @Column('uuid') submittedBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  submittedAt!: Date;
  @Column('jsonb') answers!: SubmittedCheckAnswer[];
  @Column('text') outcome!: 'awaiting_review' | 'completed';
  @Column('jsonb') outcomeReasons!: string[];
}

// ---------------------------------------------------------- defects (M3)

@Entity({ schema: SCHEMA, name: 'defects' })
export class DefectEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  /** Marked and cleared only by RetentionService. */
  @Column({ type: 'timestamptz', nullable: true, insert: false, update: false })
  coldStoredAt!: Date | null;
  @Column('uuid') orgId!: string;
  @Column({ type: 'integer', insert: false, update: false }) refNo!: number;
  @Column('uuid') plantId!: string;
  @Column('uuid', { nullable: true }) checkId!: string | null;
  @Column('uuid', { nullable: true }) receptionCheckId!: string | null;
  @Column('text') questionId!: string;
  @Column('text') questionText!: string;
  @Column('jsonb', { nullable: true }) answer!: AnswerValue;
  @Column('text', { nullable: true }) answerComment!: string | null;
  @Column('uuid') raisedBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  raisedAt!: Date;
  @Column('text') severity!: DefectSeverity;
  @Column('text') status!: DefectStatus;
  @Column('boolean') restrictsPlant!: boolean;
  @Column('uuid', { nullable: true }) assigneeUserId!: string | null;
  @Column('text', { nullable: true }) correctiveAction!: string | null;
  @Column('text', { nullable: true }) repairNotes!: string | null;
  @Column('uuid', { nullable: true }) workRecordedBy!: string | null;
  @Column('timestamptz', { nullable: true }) workRecordedAt!: Date | null;
  @Column('uuid', { nullable: true }) verificationCheckId!: string | null;
  @Column('timestamptz', { nullable: true }) startedAt!: Date | null;
  @Column('uuid', { nullable: true }) startedBy!: string | null;
  @Column('timestamptz', { nullable: true }) closedAt!: Date | null;
  @Column('uuid', { nullable: true }) closedBy!: string | null;
  @Column('text', { nullable: true }) closeNote!: string | null;
  @Column('timestamptz', { nullable: true }) reopenedAt!: Date | null;
  @Column('uuid', { nullable: true }) reopenedBy!: string | null;
  @Column('text', { nullable: true }) reopenReason!: string | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column({ type: 'timestamptz', insert: false, update: false })
  updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'defect_evidence' })
export class DefectEvidenceEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') defectId!: string;
  @Column('text') storagePath!: string;
  @Column('text') fileName!: string;
  @Column('text') contentType!: string;
  @Column('integer') sizeBytes!: number;
  @Column('uuid') uploadedBy!: string;
  /** The mobile app's id for the file, so a resend is stored once. */
  @Column('text', { nullable: true }) clientId!: string | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  uploadedAt!: Date;
  @Column('timestamptz', { nullable: true }) removedAt!: Date | null;
}

@Entity({ schema: SCHEMA, name: 'notifications' })
export class NotificationEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') userId!: string;
  @Column('text') kind!: NotificationKind;
  @Column('text') title!: string;
  @Column('text') body!: string;
  @Column('text', { nullable: true }) link!: string | null;
  @Column('text', { nullable: true }) entityType!: string | null;
  @Column('uuid', { nullable: true }) entityId!: string | null;
  @Column('text', { nullable: true }) action!: string | null;
  @Column('text') urgency!: NotificationUrgency;
  /** Shared by everyone told of the same event. */
  @Column('uuid') eventId!: string;
  @Column('uuid', { nullable: true }) siteId!: string | null;
  @Column('boolean') showInApp!: boolean;
  @Column('boolean') escalated!: boolean;
  @Column('timestamptz', { nullable: true }) escalatedAt!: Date | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column('timestamptz', { nullable: true }) readAt!: Date | null;
}

@Entity({ schema: SCHEMA, name: 'notification_rules' })
export class NotificationRuleEntity {
  @PrimaryColumn('uuid') orgId!: string;
  @PrimaryColumn('text') kind!: NotificationKind;
  @Column('text', { array: true }) channels!: NotificationChannel[];
  @Column('boolean') mandatory!: boolean;
  @Column('uuid', { array: true }) recipientRoleIds!: string[];
  @Column('integer', { nullable: true }) escalateAfterHours!: number | null;
  @Column('uuid', { array: true }) escalateRoleIds!: string[];
  @Column('timestamptz') updatedAt!: Date;
  @Column('uuid', { nullable: true }) updatedBy!: string | null;
}

@Entity({ schema: SCHEMA, name: 'notification_preferences' })
export class NotificationPreferenceEntity {
  @Column('uuid') orgId!: string;
  @PrimaryColumn('uuid') userId!: string;
  @PrimaryColumn('text') kind!: NotificationKind;
  @PrimaryColumn('text') channel!: NotificationChannel;
  @Column('boolean') enabled!: boolean;
  @Column('timestamptz') updatedAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'notification_deliveries' })
export class NotificationDeliveryEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') notificationId!: string;
  @Column('uuid') userId!: string;
  @Column('text') channel!: NotificationChannel;
  @Column('text') status!: NotificationDeliveryStatus;
  @Column('text', { nullable: true }) detail!: string | null;
  @Column('integer') attempts!: number;
  @Column('timestamptz') nextAttemptAt!: Date;
  @Column('text', { nullable: true }) providerId!: string | null;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column('timestamptz', { nullable: true }) sentAt!: Date | null;
}

@Entity({ schema: SCHEMA, name: 'device_push_tokens' })
export class DevicePushTokenEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') userId!: string;
  @Column('uuid') sessionId!: string;
  @Column('text') platform!: DevicePlatform;
  @Column('text') token!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
  @Column('timestamptz') lastSeenAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'template_imports' })
export class TemplateImportEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') fileName!: string;
  @Column('uuid') createdBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'template_import_rows' })
export class TemplateImportRowEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') importId!: string;
  @Column('integer') rowNumber!: number;
  @Column('jsonb') data!: Record<string, string>;
  @Column('text') status!: TemplateImportRowStatus;
  @Column('jsonb') problems!: string[];
  @Column('uuid', { nullable: true }) templateId!: string | null;
}

@Entity({ schema: SCHEMA, name: 'user_imports' })
export class UserImportEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('text') fileName!: string;
  @Column('uuid') createdBy!: string;
  @Column({ type: 'timestamptz', insert: false, update: false })
  createdAt!: Date;
}

@Entity({ schema: SCHEMA, name: 'user_import_rows' })
export class UserImportRowEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orgId!: string;
  @Column('uuid') importId!: string;
  @Column('integer') rowNumber!: number;
  @Column('jsonb') data!: Partial<Record<UserImportColumn, string>>;
  @Column('text') status!: ImportRowStatus;
  @Column('jsonb') problems!: string[];
  @Column('jsonb') warnings!: string[];
  @Column('boolean') confirmed!: boolean;
  @Column('uuid', { nullable: true }) userId!: string | null;
}

export const ENTITIES = [
  OrganisationEntity,
  RoleEntity,
  RolePermissionEntity,
  UserEntity,
  UserSessionEntity,
  SiteEntity,
  AreaEntity,
  TeamEntity,
  DisciplineEntity,
  UserSiteEntity,
  UserTeamEntity,
  UserDisciplineEntity,
  PlatformStaffEntity,
  StaffSessionEntity,
  AuditEventEntity,
  PocCheckEntity,
  PocAnswerEntity,
  PocEvidenceEntity,
  PocMutationEntity,
  PlantTypeEntity,
  PlantCategoryEntity,
  PlantCompanyEntity,
  PlantCustomFieldEntity,
  MeterTypeEntity,
  DocumentTypeEntity,
  PlantTypeRequiredDocumentEntity,
  PlantEntity,
  PlantDisciplineEntity,
  PlantDocumentEntity,
  PlantDocumentVersionEntity,
  CheckTemplateEntity,
  CheckTemplateVersionEntity,
  ReceptionCheckEntity,
  ReceptionAnswerEntity,
  ReceptionEvidenceEntity,
  ReceptionSubmissionEntity,
  MeterReadingEntity,
  MeterReadingCorrectionEntity,
  PlantImportEntity,
  PlantImportRowEntity,
  PlantSettingsEntity,
  CheckScheduleEntity,
  CheckEntity,
  CheckAnswerEntity,
  CheckAnswerChangeEntity,
  CheckEvidenceEntity,
  CheckSubmissionEntity,
  DefectEntity,
  DefectEvidenceEntity,
  NotificationEntity,
  NotificationRuleEntity,
  NotificationPreferenceEntity,
  NotificationDeliveryEntity,
  DevicePushTokenEntity,
  TemplateImportEntity,
  TemplateImportRowEntity,
  UserImportEntity,
  UserImportRowEntity,
];
