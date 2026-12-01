import { ERROR_CODES } from '@corecheck/shared';
import {
  mobileSync,
  RequestFailed,
  saveAnswers,
  submit,
  uploadFile,
} from './api';
import {
  clearSyncedWork,
  dropQueued,
  forgetChecks,
  loadChecks,
  loadFiles,
  loadOutbox,
  markFileUploaded,
  recordRejection,
  removeFromOutbox,
  replaceChecks,
  trackedIds,
} from './db';
import { batches, latestAnswers, revokedIds } from './model';

export interface SyncResult {
  /** Checks removed from the device because access was withdrawn. */
  removed: number;
}

let running: Promise<SyncResult> | null = null;

/**
 * One synchronisation pass (MOB-005):
 *
 * 1. Upload photos first, so a queued submission finds its evidence. Each
 *    carries the device's id, so a resend after a lost reply is kept once.
 * 2. Send queued answers (with the device time they were given) and
 *    submissions in the order they were made. A refusal — someone else
 *    submitted first (MOB-007), the check was returned or access removed —
 *    is kept for the user to see, and that check's queued work is dropped.
 * 3. Download the checks the user can work on and delete anything else held
 *    on the device (MOB-AC-03).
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

/** A refusal that sending again cannot change. */
const refused = (error: unknown): error is RequestFailed =>
  error instanceof RequestFailed &&
  !error.offline &&
  !error.sessionEnded &&
  error.error.statusCode < 500;

const refusalMessage = (error: RequestFailed): string => {
  if (error.error.code === ERROR_CODES.ALREADY_SUBMITTED)
    return error.error.message;
  const fields = error.error.fieldErrors?.map((item) => item.message) ?? [];
  return fields.length
    ? `Not submitted: ${fields.join(' ')}`
    : error.error.message;
};

const run = async (): Promise<SyncResult> => {
  const refs = new Map(
    (await loadChecks()).map((check) => [check.id, check.ref]),
  );
  const reject = async (checkId: string, error: RequestFailed) => {
    await recordRejection({
      checkId,
      ref: refs.get(checkId) ?? 'Check',
      message: refusalMessage(error),
      at: new Date().toISOString(),
    });
    await dropQueued(checkId);
  };

  for (const file of (await loadFiles()).filter((item) => !item.uploaded)) {
    try {
      await uploadFile(file);
      await markFileUploaded(file.id);
    } catch (error) {
      if (refused(error)) await reject(file.checkId, error);
      else throw error;
    }
  }

  for (const batch of batches(await loadOutbox())) {
    try {
      if (batch.kind === 'answers') {
        await saveAnswers(
          batch.checkId,
          latestAnswers(batch.mutations).map((mutation) => ({
            questionId: mutation.questionId,
            value: mutation.value,
            comment: mutation.comment,
            answeredAt: mutation.answeredAt,
          })),
        );
        await removeFromOutbox(batch.mutations.map((mutation) => mutation.id));
      } else {
        await submit(batch.checkId);
        await removeFromOutbox([batch.mutation.id]);
      }
    } catch (error) {
      if (refused(error)) await reject(batch.checkId, error);
      else throw error;
    }
  }

  const snapshot = await mobileSync(await trackedIds());
  const revoked = revokedIds(
    (await loadChecks()).map((check) => check.id),
    snapshot.checks.map((check) => check.id),
  );
  await forgetChecks(revoked);
  await replaceChecks(snapshot);
  await clearSyncedWork();
  return { removed: revoked.length };
};
