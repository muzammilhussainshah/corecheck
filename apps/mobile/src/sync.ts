import { type DefectWorkConflict, ERROR_CODES } from '@corecheck/shared';
import {
  mobileDefects,
  mobileSync,
  recordDefectWork,
  RequestFailed,
  saveAnswers,
  startDefect,
  submit,
  uploadDefectEvidence,
  uploadFile,
} from './api';
import {
  clearSyncedWork,
  countFileAttempt,
  dropAnswers,
  dropDefectQueue,
  dropQueued,
  forgetChecks,
  forgetDefects,
  loadChecks,
  loadDefectFiles,
  loadDefectOutbox,
  loadDefects,
  loadFiles,
  loadOutbox,
  markDefectFileFailed,
  markFileFailed,
  markFileUploaded,
  recordDefectNotice,
  recordRejection,
  removeDefectFile,
  removeDefectMutation,
  removeFromOutbox,
  replaceChecks,
  replaceDefects,
  saveDefectConflict,
  trackedDefectIds,
  trackedIds,
} from './db';
import { goneDefects } from './defects';
import {
  batches,
  latestAnswers,
  revokedIds,
  submitWaits,
  supersededAnswers,
} from './model';

export interface SyncResult {
  /**
   * Checks removed from the device because someone else submitted them or
   * access was withdrawn; not those this device submitted itself.
   */
  removed: number;
  /** Defects removed: closed, reassigned or out of the user's sites. */
  removedDefects: number;
}

/** A photo that fails this many times on the server waits for the user. */
const MAX_PHOTO_ATTEMPTS = 3;

let running: Promise<SyncResult> | null = null;

/**
 * Checks whose submission this device sent and the server accepted. They
 * leave the device at the next download like any other, but they are the
 * user's own work done, not something taken away, so they are not reported
 * as removed. Kept across passes in case the download fails after the send.
 */
const submittedHere = new Set<string>();

/**
 * One synchronisation pass (MOB-005):
 *
 * 1. Upload check photos first, so a queued submission finds its evidence.
 *    Each carries the device's id, so a resend after a lost reply is kept
 *    once. A photo the server will not take (wrong type, too large) is kept
 *    and marked for the user to retry or remove; nothing else is lost.
 * 2. Send queued answers (with the device time they were given) and
 *    submissions in the order they were made. A submission waits while any
 *    of its photos is still on the device. A submission the server finds
 *    incomplete is kept as a rejection with the answers, for the user to
 *    complete; a check someone else submitted first (MOB-007), or that the
 *    user may no longer work on, has its queued work dropped and is shown.
 * 3. Send Defect work in order: start, corrective work, repair photos.
 *    Work someone else recorded meanwhile is kept aside as a conflict for
 *    the user to resolve (MOB-007).
 * 4. Download the checks and Defects the user can work on and delete
 *    anything else held on the device (MOB-AC-03).
 *
 * Without a connection it stops at the first failed request and leaves the
 * queue for the next attempt. Concurrent calls share one pass.
 */
export const syncNow = (): Promise<SyncResult> => {
  running ??= run().finally(() => {
    running = null;
  });
  return running;
};

/** A refusal that sending again unchanged cannot change. */
const refused = (error: unknown): error is RequestFailed =>
  error instanceof RequestFailed &&
  !error.offline &&
  !error.sessionEnded &&
  !error.blocked &&
  error.error.statusCode < 500;

const describe = (error: RequestFailed, prefix: string): string => {
  const fields = error.error.fieldErrors?.map((item) => item.message) ?? [];
  return fields.length ? `${prefix}: ${fields.join(' ')}` : error.error.message;
};

const now = () => new Date().toISOString();

const run = async (): Promise<SyncResult> => {
  await sendChecks();
  await sendDefects();

  const snapshot = await mobileSync(await trackedIds());
  const revoked = revokedIds(
    (await loadChecks()).map((check) => check.id),
    snapshot.checks.map((check) => check.id),
  );
  await forgetChecks(revoked);
  await replaceChecks(snapshot);
  await clearSyncedWork();
  const taken = revoked.filter((id) => !submittedHere.has(id));
  for (const id of revoked) submittedHere.delete(id);

  const held = [
    ...new Set([
      ...(await loadDefects()).map((defect) => defect.id),
      ...(await trackedDefectIds()),
    ]),
  ];
  const defects = await mobileDefects(held);
  const gone = goneDefects(
    held,
    defects.defects.map((defect) => defect.id),
  );
  await forgetDefects(gone);
  await replaceDefects(defects);
  return { removed: taken.length, removedDefects: gone.length };
};

const sendChecks = async () => {
  const refs = new Map(
    (await loadChecks()).map((check) => [check.id, check.ref]),
  );
  const ref = (checkId: string) => refs.get(checkId) ?? 'Check';
  /** Refused for good: the check's queued work is dropped and the reason shown. */
  const reject = async (checkId: string, error: RequestFailed) => {
    await recordRejection({
      checkId,
      ref: ref(checkId),
      message:
        error.error.code === ERROR_CODES.ALREADY_SUBMITTED
          ? error.error.message
          : describe(error, 'Not sent'),
      at: now(),
    });
    await dropQueued(checkId);
  };
  const ended = new Set<string>();

  for (const file of (await loadFiles()).filter(
    (item) => !item.uploaded && !item.failed,
  )) {
    try {
      await uploadFile(file);
      await markFileUploaded(file.id);
    } catch (error) {
      if (refused(error) && error.invalid)
        await markFileFailed(file.id, describe(error, 'Photo not accepted'));
      else if (refused(error)) {
        await reject(file.checkId, error);
        ended.add(file.checkId);
      } else {
        if (error instanceof RequestFailed && error.error.statusCode >= 500) {
          await countFileAttempt(file.id);
          if (file.attempts + 1 >= MAX_PHOTO_ATTEMPTS)
            await markFileFailed(
              file.id,
              'The server could not store this photo. Try again.',
            );
        }
        throw error;
      }
    }
  }

  const files = await loadFiles();
  for (const batch of batches(await loadOutbox())) {
    if (ended.has(batch.checkId)) continue;
    if (batch.kind === 'submit' && submitWaits(batch.checkId, files)) continue;
    try {
      if (batch.kind === 'answers') {
        const sent = latestAnswers(batch.mutations);
        const saved = await saveAnswers(
          batch.checkId,
          sent.map((mutation) => ({
            questionId: mutation.questionId,
            value: mutation.value,
            comment: mutation.comment,
            answeredAt: mutation.answeredAt,
          })),
        );
        const superseded = saved ? supersededAnswers(sent, saved) : [];
        if (superseded.length)
          await recordRejection({
            checkId: batch.checkId,
            ref: ref(batch.checkId),
            message: `A newer answer was kept: ${superseded.join('; ')}.`,
            at: now(),
          });
        await removeFromOutbox(batch.mutations.map((mutation) => mutation.id));
      } else {
        await submit(batch.checkId);
        submittedHere.add(batch.checkId);
        await removeFromOutbox([batch.mutation.id]);
      }
    } catch (error) {
      if (!refused(error)) throw error;
      if (error.invalid && batch.kind === 'answers') {
        // Answers the server cannot take are shown with why; the rest of
        // the check's work stays.
        await removeFromOutbox(batch.mutations.map((mutation) => mutation.id));
        await dropAnswers(
          batch.checkId,
          batch.mutations.map((mutation) => mutation.questionId),
        );
        await recordRejection({
          checkId: batch.checkId,
          ref: ref(batch.checkId),
          message: describe(error, 'Some answers were not saved'),
          at: now(),
        });
      } else if (
        batch.kind === 'submit' &&
        (error.invalid ||
          error.error.code === ERROR_CODES.INCOMPLETE_SUBMISSION)
      ) {
        // Incomplete: the answers are kept for the user to finish and submit again.
        await removeFromOutbox([batch.mutation.id]);
        await recordRejection({
          checkId: batch.checkId,
          ref: ref(batch.checkId),
          message: describe(error, 'Not submitted'),
          at: now(),
        });
      } else {
        await reject(batch.checkId, error);
        ended.add(batch.checkId);
      }
    }
  }
};

const sendDefects = async () => {
  const refs = new Map(
    (await loadDefects()).map((defect) => [defect.id, defect.ref]),
  );
  const ref = (defectId: string) => refs.get(defectId) ?? 'Defect';
  const files = new Map(
    (await loadDefectFiles()).map((file) => [file.id, file]),
  );
  const ended = new Set<string>();

  for (const mutation of await loadDefectOutbox()) {
    if (ended.has(mutation.defectId)) continue;
    try {
      if (mutation.type === 'start') {
        await startDefect(mutation.defectId, mutation.startedAt);
      } else if (mutation.type === 'work') {
        await recordDefectWork(mutation.defectId, {
          correctiveAction: mutation.correctiveAction,
          repairNotes: mutation.repairNotes,
          recordedAt: mutation.recordedAt,
          baseRecordedAt: mutation.baseRecordedAt,
          force: mutation.force,
        });
      } else {
        const file = files.get(mutation.fileId);
        if (file) {
          await uploadDefectEvidence(file);
          await removeDefectFile(file.id);
        }
      }
      await removeDefectMutation(mutation.id);
    } catch (error) {
      if (!refused(error)) throw error;
      if (
        mutation.type === 'work' &&
        error.error.code === ERROR_CODES.WORK_CONFLICT
      ) {
        // Someone else's newer work: the user chooses (MOB-007).
        await saveDefectConflict({
          defectId: mutation.defectId,
          ref: ref(mutation.defectId),
          mine: {
            correctiveAction: mutation.correctiveAction,
            repairNotes: mutation.repairNotes,
            recordedAt: mutation.recordedAt,
          },
          theirs: (error.error.details as { theirs: DefectWorkConflict })
            .theirs,
          at: now(),
        });
        await removeDefectMutation(mutation.id);
      } else if (error.invalid && mutation.type === 'evidence') {
        await markDefectFileFailed(
          mutation.fileId,
          describe(error, 'Photo not accepted'),
        );
        await removeDefectMutation(mutation.id);
      } else if (error.invalid && mutation.type === 'work') {
        await recordDefectNotice({
          defectId: mutation.defectId,
          ref: ref(mutation.defectId),
          message: describe(error, 'Work not saved'),
          at: now(),
        });
        await removeDefectMutation(mutation.id);
      } else {
        // Closed, reassigned or out of reach: nothing more can be sent.
        await recordDefectNotice({
          defectId: mutation.defectId,
          ref: ref(mutation.defectId),
          message: describe(error, 'Not sent'),
          at: now(),
        });
        await dropDefectQueue(mutation.defectId);
        ended.add(mutation.defectId);
      }
    }
  }
};
