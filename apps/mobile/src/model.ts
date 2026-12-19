import {
  type AnswerValue,
  type CheckDetail,
  type CheckEvidence,
  evaluateAnswers,
  questionVisible,
  type TemplateQuestion,
} from '@corecheck/shared';

/**
 * Pure rules of the mobile inspection app, kept free of React Native so they
 * can be unit-tested: what the device shows for a check, what stops it being
 * submitted (the same rules the API enforces), how queued work is sent, and
 * how a scanned QR code names a plant.
 */

/** An answer given on this device and not yet confirmed by the server. */
export interface LocalAnswer {
  checkId: string;
  questionId: string;
  value: AnswerValue;
  comment: string | null;
  /** Device time it was given (MOB-005). */
  answeredAt: string;
}

/** A photo taken on this device for a question. */
export interface LocalFile {
  id: string;
  checkId: string;
  questionId: string;
  uri: string;
  fileName: string;
  mime: string;
  capturedAt: string;
  uploaded: boolean;
  /** Why the server would not take it; the user retries or removes it. */
  failed: string | null;
  attempts: number;
}

/** Something the server refused, kept to show the user (MOB-007). */
export interface Rejection {
  checkId: string;
  ref: string;
  message: string;
  at: string;
}

export type Mutation =
  | {
      id: string;
      type: 'answer';
      checkId: string;
      questionId: string;
      value: AnswerValue;
      comment: string | null;
      answeredAt: string;
    }
  | { id: string; type: 'submit'; checkId: string; submittedAt: string };

export interface CheckView {
  check: CheckDetail;
  /** Value and comment per question: a local answer wins over the server's. */
  answers: Record<string, { value: AnswerValue; comment: string | null }>;
  /** Photos taken here and not yet uploaded. */
  localFiles: LocalFile[];
  /** Files the server already holds. */
  serverFiles: CheckEvidence[];
  submitQueued: boolean;
  /** Photos the server would not take: the submission waits for them. */
  failedFiles: LocalFile[];
  pendingChanges: number;
  rejection: Rejection | null;
}

export const buildView = (
  check: CheckDetail,
  local: LocalAnswer[],
  files: LocalFile[],
  outbox: Mutation[],
  rejections: Rejection[],
): CheckView => {
  const answers: CheckView['answers'] = {};
  for (const answer of check.answers)
    answers[answer.questionId] = {
      value: answer.value,
      comment: answer.comment,
    };
  const mine = local.filter((answer) => answer.checkId === check.id);
  for (const answer of mine)
    answers[answer.questionId] = {
      value: answer.value,
      comment: answer.comment,
    };
  const localFiles = files.filter(
    (file) => file.checkId === check.id && !file.uploaded,
  );
  const queued = outbox.filter((mutation) => mutation.checkId === check.id);
  return {
    check,
    answers,
    localFiles,
    serverFiles: check.evidence,
    failedFiles: localFiles.filter((file) => file.failed !== null),
    submitQueued: queued.some((mutation) => mutation.type === 'submit'),
    pendingChanges: queued.length + localFiles.length,
    rejection: rejections.find((item) => item.checkId === check.id) ?? null,
  };
};

const fileCount = (view: CheckView, questionId: string) =>
  view.serverFiles.filter((file) => file.questionId === questionId).length +
  view.localFiles.filter((file) => file.questionId === questionId).length;

/** The questions asked, given the answers so far; follow-ups appear as triggered (TMP-009). */
export const askedQuestions = (view: CheckView): TemplateQuestion[] =>
  view.check.questions.filter((question) =>
    questionVisible(
      question,
      view.check.questions,
      (id) => view.answers[id]?.value,
    ),
  );

/**
 * What stops submission, worded per question (CHK-006): the same evaluation
 * the API applies, so the device never queues a submission the server
 * would refuse for a gap it could have shown.
 */
export const submitProblems = (view: CheckView): string[] => {
  const answers = new Map(
    Object.entries(view.answers).map(([questionId, answer]) => [
      questionId,
      { questionId, value: answer.value, comment: answer.comment },
    ]),
  );
  return evaluateAnswers(view.check.questions, answers, (questionId) =>
    fileCount(view, questionId),
  ).errors.map((error) => error.message);
};

/** Files on record for a question, from the server and this device. */
export const filesFor = (view: CheckView, questionId: string) => ({
  server: view.serverFiles.filter((file) => file.questionId === questionId),
  local: view.localFiles.filter((file) => file.questionId === questionId),
});

export type Batch =
  | {
      kind: 'answers';
      checkId: string;
      mutations: Extract<Mutation, { type: 'answer' }>[];
    }
  | {
      kind: 'submit';
      checkId: string;
      mutation: Extract<Mutation, { type: 'submit' }>;
    };

/**
 * Queued work in the order it was done, with consecutive answers to one
 * check sent together; a submission always follows the answers before it.
 */
export const batches = (outbox: Mutation[]): Batch[] => {
  const result: Batch[] = [];
  for (const mutation of outbox) {
    const last = result[result.length - 1];
    if (mutation.type === 'submit') {
      result.push({ kind: 'submit', checkId: mutation.checkId, mutation });
    } else if (last?.kind === 'answers' && last.checkId === mutation.checkId) {
      last.mutations.push(mutation);
    } else {
      result.push({
        kind: 'answers',
        checkId: mutation.checkId,
        mutations: [mutation],
      });
    }
  }
  return result;
};

/**
 * Whether a queued submission must wait: a photo for the check has not
 * reached the server, so submitting now would leave it out.
 */
export const submitWaits = (checkId: string, files: LocalFile[]): boolean =>
  files.some((file) => file.checkId === checkId && !file.uploaded);

/** The latest queued answer per question; an earlier one for it is superseded. */
export const latestAnswers = (
  mutations: Extract<Mutation, { type: 'answer' }>[],
) => {
  const byQuestion = new Map<string, Extract<Mutation, { type: 'answer' }>>();
  for (const mutation of mutations)
    byQuestion.set(mutation.questionId, mutation);
  return [...byQuestion.values()];
};

/**
 * Answers sent from the device that the server did not keep because someone
 * answered the same question later (the newer answer stands, MOB-007): the
 * user is told whose answer is on record instead.
 */
export const supersededAnswers = (
  sent: Extract<Mutation, { type: 'answer' }>[],
  saved: CheckDetail,
): string[] => {
  const notes: string[] = [];
  for (const mine of sent) {
    const kept = saved.answers.find((answer) => answer.questionId === mine.questionId);
    const same =
      JSON.stringify(kept?.value ?? null) === JSON.stringify(mine.value ?? null) &&
      (kept?.comment ?? null) === (mine.comment || null);
    if (same || !kept) continue;
    const question =
      saved.questions.find((item) => item.id === mine.questionId)?.text ?? mine.questionId;
    notes.push(`“${question}”: ${kept.answeredBy} answered “${showValue(kept.value)}” later`);
  }
  return notes;
};

/** Ids held on the device that the server no longer sends: access ended (MOB-AC-03). */
export const revokedIds = (
  localIds: string[],
  serverIds: string[],
): string[] => {
  const current = new Set(serverIds);
  return localIds.filter((id) => !current.has(id));
};

const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * The plant token in a scanned CoreCheck QR code, which holds
 * `<web address>/q/<token>`; anything else is not a CoreCheck plant code.
 */
export const tokenFromCode = (code: string): string | null => {
  const text = code.trim();
  const match = /\/q\/([A-Za-z0-9_-]{16,64})(?:[/?#].*)?$/.exec(text);
  if (match) return match[1]!;
  return TOKEN.test(text) ? text : null;
};

/** An answer as shown on the device. */
export const showValue = (value: AnswerValue | undefined): string => {
  if (value === null || value === undefined || value === '') return '—';
  if (value === 'pass') return 'Pass';
  if (value === 'fail') return 'Fail';
  if (value === 'yes') return 'Yes';
  if (value === 'no') return 'No';
  return String(value);
};
