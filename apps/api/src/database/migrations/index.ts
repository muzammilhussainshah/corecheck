import { InitialSchema1760500000000 } from './1760500000000-initial-schema.js';
import { OrganisationStorageUsage1760600000000 } from './1760600000000-organisation-storage-usage.js';
import { PlantConfiguration1760700000000 } from './1760700000000-plant-configuration.js';
import { PlantRegister1760800000000 } from './1760800000000-plant-register.js';
import { PlantDocuments1760900000000 } from './1760900000000-plant-documents.js';
import { Reception1761000000000 } from './1761000000000-reception.js';
import { MeterReadings1761100000000 } from './1761100000000-meter-readings.js';
import { PlantImports1761200000000 } from './1761200000000-plant-imports.js';
import { OrganisationPlantUsage1761300000000 } from './1761300000000-organisation-plant-usage.js';
import { PlantSettingsAndImportRows1761400000000 } from './1761400000000-plant-settings-and-import-rows.js';
import { DocumentStateFlags1761500000000 } from './1761500000000-document-state-flags.js';
import { MeterResetReason1761600000000 } from './1761600000000-meter-reset-reason.js';
import { ChecksAndDefects1761700000000 } from './1761700000000-checks-and-defects.js';
import { TemplateImports1761800000000 } from './1761800000000-template-imports.js';
import { CheckEvidenceClientId1761900000000 } from './1761900000000-check-evidence-client-id.js';
import { SchedulesFollowPlantStatus1762000000000 } from './1762000000000-schedules-follow-plant-status.js';
import { NotificationDelivery1762100000000 } from './1762100000000-notification-delivery.js';
import { EmailSuppressions1762200000000 } from './1762200000000-email-suppressions.js';
import { UserImports1762300000000 } from './1762300000000-user-imports.js';
import { ColdStorage1762400000000 } from './1762400000000-cold-storage.js';
import { AuditRecordIndex1762500000000 } from './1762500000000-audit-record-index.js';

/** Every migration, oldest first. Listed explicitly so the ESM build needs no globbing. */
export const MIGRATIONS = [
  InitialSchema1760500000000,
  OrganisationStorageUsage1760600000000,
  PlantConfiguration1760700000000,
  PlantRegister1760800000000,
  PlantDocuments1760900000000,
  Reception1761000000000,
  MeterReadings1761100000000,
  PlantImports1761200000000,
  OrganisationPlantUsage1761300000000,
  PlantSettingsAndImportRows1761400000000,
  DocumentStateFlags1761500000000,
  MeterResetReason1761600000000,
  ChecksAndDefects1761700000000,
  TemplateImports1761800000000,
  CheckEvidenceClientId1761900000000,
  SchedulesFollowPlantStatus1762000000000,
  NotificationDelivery1762100000000,
  EmailSuppressions1762200000000,
  UserImports1762300000000,
  ColdStorage1762400000000,
  AuditRecordIndex1762500000000,
];
