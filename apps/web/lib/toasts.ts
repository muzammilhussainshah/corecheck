import type { SuccessMessage } from '@corecheck/ui';

const USER_ACTIONS: Record<string, string> = {
  deactivate: 'User deactivated. They can no longer sign in.',
  reactivate: 'User reactivated.',
  'reset-pin': 'Temporary PIN issued.',
  unlock: 'User unlocked. They can sign in again.',
};

const TEMPLATE_ACTIONS: Record<string, string> = {
  // One message for every purpose (tracker 13).
  publish: 'Template published. New checks use this version.',
  archive: 'Template archived.',
  restore: 'Template restored.',
};

const RECEPTION_ACTIONS: Record<string, string> = {
  submit: 'Reception submitted.',
  approve: 'Reception approved. The plant is Online.',
  return: 'Reception returned for correction.',
  cancel: 'Reception check cancelled.',
};

const DOCUMENT_ACTIONS: Record<string, string> = {
  verify: 'Document verified.',
  reject: 'Document rejected. Upload a new version to replace it.',
  archive: 'Document archived.',
  restore: 'Document restored.',
};

/** The toast each customer-app action shows when it succeeds. */
export const SUCCESS_MESSAGES: Record<string, SuccessMessage> = {
  login: 'Signed in successfully.',
  logout: 'You have signed out.',
  changePin: 'Your PIN has been changed.',
  createUser: (_arg, result) =>
    `${result.user.firstName} ${result.user.lastName} has been added.`,
  updateUser: 'Changes saved. They apply from the user’s next action.',
  userAction: (arg) => USER_ACTIONS[arg.action] ?? 'Done.',
  createRole: (_arg, result) => `Role “${result.name}” created.`,
  duplicateRole: (_arg, result) => `Role “${result.name}” created.`,
  updateRole:
    'Role saved. Holders get the new permissions on their next action.',
  setRoleArchived: (arg) =>
    arg.archived ? 'Role archived.' : 'Role restored.',
  createStructure: (_arg, result) => `${result.name} added.`,
  updateStructure: 'Changes saved.',
  setStructureArchived: (arg) => (arg.archived ? 'Archived.' : 'Restored.'),
  createArea: (_arg, result) => `Area “${result.name}” added.`,
  updateArea: 'Area saved.',
  createConfig: (_arg, result) => `“${result.name ?? result.label}” added.`,
  updateConfig: 'Changes saved.',
  setConfigArchived: (arg) => (arg.archived ? 'Archived.' : 'Restored.'),
  setRequiredDocuments: 'Mandatory documents saved.',
  createPlant: (_arg, result) =>
    `${result.plant.assetId} registered as Pending Reception.`,
  updatePlant: 'Plant details saved.',
  restrictPlant: 'Plant restricted. It is Offline until returned to service.',
  returnPlantToService: (_arg, result) =>
    result.status === 'approved'
      ? 'Plant returned to service.'
      : 'Restriction lifted. The plant is back to Pending Reception.',
  setPlantArchived: (arg) =>
    arg.archived ? 'Plant archived.' : 'Plant restored.',
  uploadDocument: (_arg, result) =>
    `${result.documentType.name} uploaded. It is awaiting verification.`,
  replaceDocument: (_arg, result) =>
    `New version of ${result.documentType.name} uploaded. The earlier one is kept.`,
  documentAction: (arg) => DOCUMENT_ACTIONS[arg.action] ?? 'Done.',
  createTemplate: (_arg, result) => `Template “${result.name}” created.`,
  saveTemplateDraft: 'Draft saved.',
  templateAction: (arg) =>
    arg.action === 'publish' && arg.applyToUnstarted
      ? 'Template published. New checks, and the waiting checks it applies to, use this version.'
      : (TEMPLATE_ACTIONS[arg.action] ?? 'Done.'),
  assignReception: 'Reception check assigned.',
  saveReceptionAnswers: 'Answers saved.',
  receptionAction: (arg) => RECEPTION_ACTIONS[arg.action] ?? 'Done.',
  savePlantSettings: 'Required details saved.',
  uploadPlantImport: 'File checked. Review the rows below.',
  updatePlantImportRow: (arg) =>
    arg.skipped
      ? 'Row left out. The existing plant stays as it is.'
      : 'Row checked again.',
  commitPlantImport: (_arg, result) =>
    `${result.counts.imported} plant imported so far.`,
  uploadUserImport: 'File checked. Review the rows below.',
  updateUserImportRow: (arg) =>
    arg.skipped ? 'Row left out.' : 'Row checked again.',
  setRetention: 'Data retention saved.',
  retrieveColdRecord: 'Record retrieved.',
  recordMeterReading: 'Reading saved.',
  correctMeterReading: 'Reading corrected. The original stays in the history.',
  createPocCheck: 'Check created.',
  setNotificationPreference: 'Notification preference saved.',
  updateNotificationRule: (_arg, result) => `“${result.label}” settings saved.`,
};
