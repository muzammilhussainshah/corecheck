import type {
  DefectDetail,
  DefectStatus,
  DefectWorkConflict,
} from '@corecheck/shared';

/**
 * Pure rules of Defect work on the device (FRD 21, DFW-001..002), kept free
 * of React Native so they can be unit-tested: what the device shows for a
 * Defect given the work queued on it, and what the user may do next.
 */

/** A repair photo taken on this device and not yet held by the server. */
export interface DefectFile {
  id: string;
  defectId: string;
  uri: string;
  fileName: string;
  mime: string;
  capturedAt: string;
  /** Why the server would not take it; the user retries or removes it. */
  failed: string | null;
}

export interface DefectWork {
  correctiveAction: string;
  repairNotes: string;
}

/** Changes queued on the device, sent in order (MOB-005). */
export type DefectMutation =
  | { id: string; type: 'start'; defectId: string; startedAt: string }
  | {
      id: string;
      type: 'work';
      defectId: string;
      correctiveAction: string;
      repairNotes: string;
      /** When it was written on the device. */
      recordedAt: string;
      /** The recorded time of the server's work when the user began (null: none). */
      baseRecordedAt: string | null;
      /** The user has seen someone else's work and chose to keep theirs. */
      force?: boolean;
    }
  | { id: string; type: 'evidence'; defectId: string; fileId: string };

/** Work refused because someone else recorded different work first (MOB-007). */
export interface DefectConflict {
  defectId: string;
  ref: string;
  mine: DefectWork & { recordedAt: string };
  theirs: DefectWorkConflict;
  at: string;
}

/** Something the server refused for good, kept to show the user. */
export interface DefectNotice {
  defectId: string;
  ref: string;
  message: string;
  at: string;
}

export interface DefectView {
  defect: DefectDetail;
  /** The status once queued work is sent. */
  status: DefectStatus;
  startQueued: boolean;
  work: DefectWork;
  workQueued: boolean;
  /** Repair photos on this device; those with `failed` need the user. */
  localFiles: DefectFile[];
  conflict: DefectConflict | null;
  notice: DefectNotice | null;
  pendingChanges: number;
  canStart: boolean;
  canRecordWork: boolean;
}

export const buildDefectView = (
  defect: DefectDetail,
  outbox: DefectMutation[],
  files: DefectFile[],
  conflicts: DefectConflict[],
  notices: DefectNotice[],
): DefectView => {
  const queued = outbox.filter((mutation) => mutation.defectId === defect.id);
  const startQueued = queued.some((mutation) => mutation.type === 'start');
  const lastWork = [...queued]
    .reverse()
    .find(
      (mutation): mutation is Extract<DefectMutation, { type: 'work' }> =>
        mutation.type === 'work',
    );
  const status: DefectStatus =
    startQueued && defect.status === 'open' ? 'in_progress' : defect.status;
  const localFiles = files.filter((file) => file.defectId === defect.id);
  const conflict =
    conflicts.find((item) => item.defectId === defect.id) ?? null;
  return {
    defect,
    status,
    startQueued,
    work: lastWork
      ? {
          correctiveAction: lastWork.correctiveAction,
          repairNotes: lastWork.repairNotes,
        }
      : {
          correctiveAction: defect.correctiveAction ?? '',
          repairNotes: defect.repairNotes ?? '',
        },
    workQueued: !!lastWork,
    localFiles,
    conflict,
    notice: notices.find((item) => item.defectId === defect.id) ?? null,
    pendingChanges:
      queued.filter((mutation) => mutation.type !== 'evidence').length +
      localFiles.length +
      (conflict ? 1 : 0),
    canStart:
      defect.capabilities.start && defect.status === 'open' && !startQueued,
    canRecordWork:
      status === 'in_progress' &&
      !conflict &&
      (defect.capabilities.recordWork ||
        (startQueued && defect.capabilities.start)),
  };
};

/**
 * The recorded time of the server's work the user's edit is based on: the
 * time of the work downloaded with the Defect, so work someone else records
 * meanwhile is noticed when the edit arrives.
 */
export const workBase = (defect: DefectDetail): string | null =>
  defect.workRecordedAt;

/** Whether an edit changes the work shown, so there is something to queue. */
export const workChanged = (view: DefectView, next: DefectWork): boolean =>
  next.correctiveAction.trim() !== view.work.correctiveAction.trim() ||
  next.repairNotes.trim() !== view.work.repairNotes.trim();

/** Open first, then by severity and age. */
const SEVERITY_ORDER = { critical: 0, major: 1, minor: 2 } as const;
export const orderedDefects = (views: DefectView[]): DefectView[] =>
  [...views].sort(
    (a, b) =>
      Number(b.conflict !== null || b.notice !== null) -
        Number(a.conflict !== null || a.notice !== null) ||
      SEVERITY_ORDER[a.defect.severity] - SEVERITY_ORDER[b.defect.severity] ||
      a.defect.raisedAt.localeCompare(b.defect.raisedAt),
  );

/** Ids held on the device that the server no longer sends: access ended (MOB-AC-03). */
export const goneDefects = (held: string[], current: string[]): string[] => {
  const keep = new Set(current);
  return held.filter((id) => !keep.has(id));
};
