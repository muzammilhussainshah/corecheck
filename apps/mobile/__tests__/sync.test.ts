import type { ApiError } from '@corecheck/shared';
import type { DefectConflict, DefectFile, DefectMutation, DefectNotice } from '../src/defects';
import type { LocalFile, Mutation, Rejection } from '../src/model';

/**
 * The synchronisation rules (MOB-005, MOB-007) against a fake server and an
 * in-memory device database: what is sent, in what order, and what a
 * refusal does to the work on the device.
 */

type Store = {
  checks: Array<{ id: string; ref: string }>;
  files: LocalFile[];
  outbox: Mutation[];
  rejections: Rejection[];
  droppedChecks: string[];
  defects: Array<{ id: string; ref: string }>;
  defectOutbox: DefectMutation[];
  defectFiles: DefectFile[];
  conflicts: DefectConflict[];
  notices: DefectNotice[];
  forgottenDefects: string[];
};

const mockStore: Store = {} as Store;
const reset = () =>
  Object.assign(mockStore, {
    checks: [{ id: 'c1', ref: 'CHK-000001' }],
    files: [],
    outbox: [],
    rejections: [],
    droppedChecks: [],
    defects: [{ id: 'd1', ref: 'DEF-000001' }],
    defectOutbox: [],
    defectFiles: [],
    conflicts: [],
    notices: [],
    forgottenDefects: [],
  });

/** What the fake server does with each call: undefined is success. */
const mockServer: {
  calls: string[];
  fail: Record<string, ApiError | undefined>;
  defectsOnServer: string[];
  /** Checks the download returns; null returns every check on the device. */
  checksOnServer: string[] | null;
  /** Answers the server holds after a save, as it returns them. */
  answers: Array<{ questionId: string; value: unknown; comment: string | null; answeredBy: string }>;
} = { calls: [], fail: {}, defectsOnServer: ['d1'], checksOnServer: null, answers: [] };

jest.mock('../src/api', () => {
  class RequestFailed extends Error {
    error: ApiError;
    constructor(mockError: ApiError) {
      super(mockError.message);
      this.error = mockError;
    }
    get offline() {
      return this.error.statusCode === 0;
    }
    get sessionEnded() {
      return this.error.statusCode === 401;
    }
    get accessEnded() {
      return false;
    }
    get blocked() {
      return this.error.code === 'ORG_READ_ONLY';
    }
    get invalid() {
      return this.error.statusCode === 400 || this.error.statusCode === 413;
    }
  }
  const call = (name: string) => async () => {
    mockServer.calls.push(name);
    const mockFailure = mockServer.fail[name];
    if (mockFailure) throw new RequestFailed(mockFailure);
    return {};
  };
  return {
    RequestFailed,
    uploadFile: (file: { id: string }) => call(`photo:${file.id}`)(),
    saveAnswers: async (
      checkId: string,
      sent: Array<{ questionId: string; value: unknown; comment: string | null }>,
    ) => {
      await call(`answers:${checkId}`)();
      const held = new Map(mockServer.answers.map((a) => [a.questionId, a]));
      for (const a of sent)
        if (!held.has(a.questionId)) held.set(a.questionId, { ...a, answeredBy: 'Me' });
      return {
        answers: [...held.values()],
        questions: [{ id: 'brakes', text: 'Brakes work' }],
      };
    },
    submit: (checkId: string) => call(`submit:${checkId}`)(),
    startDefect: (id: string) => call(`start:${id}`)(),
    recordDefectWork: (id: string) => call(`work:${id}`)(),
    uploadDefectEvidence: (file: { id: string }) => call(`evidence:${file.id}`)(),
    mobileSync: async () => {
      mockServer.calls.push('download:checks');
      const on = mockServer.checksOnServer;
      return {
        checks: on ? mockStore.checks.filter((c) => on.includes(c.id)) : mockStore.checks,
        meters: [],
        serverTime: '',
      };
    },
    mobileDefects: async () => {
      mockServer.calls.push('download:defects');
      return {
        defects: mockStore.defects.filter((d) => mockServer.defectsOnServer.includes(d.id)),
        serverTime: '',
      };
    },
  };
});

jest.mock('../src/db', () => {
  const s = mockStore;
  const without = <T>(list: T[], keep: (item: T) => boolean) => list.filter(keep);
  return {
    loadChecks: async () => s.checks,
    loadFiles: async () => s.files.map((file) => ({ ...file })),
    loadOutbox: async () => [...s.outbox],
    markFileUploaded: async (id: string) => {
      s.files = s.files.map((f) => (f.id === id ? { ...f, uploaded: true, failed: null } : f));
    },
    markFileFailed: async (id: string, reason: string) => {
      s.files = s.files.map((f) => (f.id === id ? { ...f, failed: reason } : f));
    },
    countFileAttempt: async (id: string) => {
      s.files = s.files.map((f) => (f.id === id ? { ...f, attempts: f.attempts + 1 } : f));
    },
    removeFromOutbox: async (ids: string[]) => {
      s.outbox = without(s.outbox, (m) => !ids.includes(m.id));
    },
    dropAnswers: async () => undefined,
    dropQueued: async (checkId: string) => {
      s.droppedChecks.push(checkId);
      s.outbox = without(s.outbox, (m) => m.checkId !== checkId);
      s.files = without(s.files, (f) => f.checkId !== checkId || f.uploaded);
    },
    recordRejection: async (rejection: Rejection) => {
      s.rejections = [...without(s.rejections, (r) => r.checkId !== rejection.checkId), rejection];
    },
    forgetChecks: async () => undefined,
    replaceChecks: async () => undefined,
    clearSyncedWork: async () => {
      s.files = without(s.files, (f) => !f.uploaded);
    },
    trackedIds: async () => [],
    loadDefects: async () => s.defects,
    loadDefectOutbox: async () => [...s.defectOutbox],
    loadDefectFiles: async () => [...s.defectFiles],
    removeDefectMutation: async (id: string) => {
      s.defectOutbox = without(s.defectOutbox, (m) => m.id !== id);
    },
    removeDefectFile: async (id: string) => {
      s.defectFiles = without(s.defectFiles, (f) => f.id !== id);
    },
    markDefectFileFailed: async (id: string, reason: string) => {
      s.defectFiles = s.defectFiles.map((f) => (f.id === id ? { ...f, failed: reason } : f));
    },
    saveDefectConflict: async (conflict: DefectConflict) => {
      s.conflicts.push(conflict);
    },
    recordDefectNotice: async (notice: DefectNotice) => {
      s.notices.push(notice);
    },
    dropDefectQueue: async (defectId: string) => {
      s.defectOutbox = without(s.defectOutbox, (m) => m.defectId !== defectId);
      s.defectFiles = without(s.defectFiles, (f) => f.defectId !== defectId);
    },
    trackedDefectIds: async () => [],
    forgetDefects: async (ids: string[]) => {
      s.forgottenDefects.push(...ids);
    },
    replaceDefects: async () => undefined,
  };
});

// Imported after the mocks above.
const { syncNow } = require('../src/sync') as typeof import('../src/sync');

const err = (statusCode: number, code: string, message: string, extra: Partial<ApiError> = {}) =>
  ({ statusCode, code, message, ...extra }) as ApiError;

const photo = (id: string, extra: Partial<LocalFile> = {}): LocalFile => ({
  id,
  checkId: 'c1',
  questionId: 'photo',
  uri: `file:///${id}.jpg`,
  fileName: `${id}.jpg`,
  mime: 'image/jpeg',
  capturedAt: '2026-12-01T09:00:00.000Z',
  uploaded: false,
  failed: null,
  attempts: 0,
  ...extra,
});

const answer = (id: string): Mutation => ({
  id,
  type: 'answer',
  checkId: 'c1',
  questionId: 'brakes',
  value: 'pass',
  comment: null,
  answeredAt: '2026-12-01T09:00:00.000Z',
});
const submission: Mutation = {
  id: 'submit-1',
  type: 'submit',
  checkId: 'c1',
  submittedAt: '2026-12-01T09:05:00.000Z',
};

beforeEach(() => {
  reset();
  mockServer.calls = [];
  mockServer.fail = {};
  mockServer.defectsOnServer = ['d1'];
  mockServer.checksOnServer = null;
  mockServer.answers = [];
});

describe('sync: checks', () => {
  it('keeps the inspection when a photo is refused, holds the submission, and sends it after a retry (M4 acceptance)', async () => {
    mockStore.files = [photo('p1')];
    mockStore.outbox = [answer('a1'), submission];
    mockServer.fail['photo:p1'] = err(400, 'VALIDATION_FAILED', 'Invalid file', {
      fieldErrors: [{ field: 'file', message: 'Upload a JPEG or PNG image.' }],
    });

    await syncNow();
    // The photo is kept, marked with why; the answers went; the submission waits.
    expect(mockStore.files[0]).toMatchObject({
      id: 'p1',
      failed: 'Photo not accepted: Upload a JPEG or PNG image.',
    });
    expect(mockServer.calls).toContain('answers:c1');
    expect(mockServer.calls).not.toContain('submit:c1');
    expect(mockStore.outbox).toEqual([submission]);
    expect(mockStore.droppedChecks).toEqual([]);

    // A failed photo is not sent again by itself.
    mockServer.calls = [];
    await syncNow();
    expect(mockServer.calls).not.toContain('photo:p1');

    // Retried, and accepted this time: the submission follows.
    mockServer.fail = {};
    mockStore.files = mockStore.files.map((f) => ({ ...f, failed: null }));
    await syncNow();
    expect(mockServer.calls).toEqual(
      expect.arrayContaining(['photo:p1', 'submit:c1']),
    );
    expect(mockServer.calls.indexOf('photo:p1')).toBeLessThan(mockServer.calls.indexOf('submit:c1'));
    expect(mockStore.outbox).toEqual([]);
  });

  it('marks a photo that keeps failing on the server after three tries, and stops the pass each time', async () => {
    mockStore.files = [photo('p1')];
    mockServer.fail['photo:p1'] = err(500, 'INTERNAL_ERROR', 'Server error');
    for (let attempt = 1; attempt <= 3; attempt += 1)
      await expect(syncNow()).rejects.toBeTruthy();
    expect(mockStore.files[0]!.failed).toBe('The server could not store this photo. Try again.');
  });

  it('keeps the answers of a submission the server finds incomplete', async () => {
    mockStore.outbox = [answer('a1'), submission];
    mockServer.fail['submit:c1'] = err(400, 'VALIDATION_FAILED', 'Incomplete', {
      fieldErrors: [{ field: 'answers.brakes', message: 'Brakes work: add a comment.' }],
    });
    await syncNow();
    expect(mockStore.droppedChecks).toEqual([]);
    expect(mockStore.outbox).toEqual([]);
    expect(mockStore.rejections[0]).toMatchObject({
      checkId: 'c1',
      message: 'Not submitted: Brakes work: add a comment.',
    });
  });

  it('drops queued work when someone else submitted first, and says so (MOB-007)', async () => {
    mockStore.files = [photo('p1')];
    mockStore.outbox = [answer('a1'), submission];
    mockServer.fail['photo:p1'] = err(
      409,
      'ALREADY_SUBMITTED',
      'CHK-000001 was already submitted by Sam on 1 Dec.',
    );
    await syncNow();
    expect(mockStore.droppedChecks).toEqual(['c1']);
    expect(mockStore.outbox).toEqual([]);
    expect(mockServer.calls).not.toContain('answers:c1');
    expect(mockStore.rejections[0]!.message).toBe(
      'CHK-000001 was already submitted by Sam on 1 Dec.',
    );
  });

  it('tells the user when someone else’s newer answer was kept (MOB-007)', async () => {
    mockStore.outbox = [answer('a1')];
    mockServer.answers = [
      { questionId: 'brakes', value: 'fail', comment: 'Pedal sinks', answeredBy: 'Sam Supervisor' },
    ];
    await syncNow();
    expect(mockStore.rejections[0]).toMatchObject({
      checkId: 'c1',
      message: 'A newer answer was kept: “Brakes work”: Sam Supervisor answered “Fail” later.',
    });
    expect(mockStore.outbox).toEqual([]);
  });

  it('keeps everything queued while the organisation is read-only', async () => {
    mockStore.files = [photo('p1')];
    mockStore.outbox = [answer('a1'), submission];
    mockServer.fail['photo:p1'] = err(403, 'ORG_READ_ONLY', 'The account has expired.');
    await expect(syncNow()).rejects.toBeTruthy();
    expect(mockStore.droppedChecks).toEqual([]);
    expect(mockStore.files[0]!.failed).toBeNull();
    expect(mockStore.outbox).toHaveLength(2);
    expect(mockStore.rejections).toEqual([]);
  });

  it('does not report a check this device submitted as removed, only one taken away', async () => {
    mockStore.checks = [
      { id: 'c1', ref: 'CHK-000001' },
      { id: 'c2', ref: 'CHK-000002' },
    ];
    mockStore.outbox = [answer('a1'), submission];
    // After the pass the server no longer lists either: c1 because it was
    // submitted from here, c2 because it was reassigned.
    mockServer.checksOnServer = [];
    const result = await syncNow();
    expect(mockServer.calls).toContain('submit:c1');
    expect(result.removed).toBe(1);
  });

  it('keeps everything queued when there is no connection', async () => {
    mockStore.files = [photo('p1')];
    mockStore.outbox = [answer('a1'), submission];
    mockServer.fail['photo:p1'] = err(0, 'INTERNAL_ERROR', 'No connection.');
    await expect(syncNow()).rejects.toBeTruthy();
    expect(mockStore.files[0]!.failed).toBeNull();
    expect(mockStore.outbox).toHaveLength(2);
  });
});

describe('sync: Defects', () => {
  const work: DefectMutation = {
    id: 'w1',
    type: 'work',
    defectId: 'd1',
    correctiveAction: 'Bled the brakes',
    repairNotes: '',
    recordedAt: '2026-12-01T10:00:00.000Z',
    baseRecordedAt: null,
  };

  it('sends start, work and photos in order', async () => {
    mockStore.defectFiles = [
      {
        id: 'f1',
        defectId: 'd1',
        uri: 'file:///f1.jpg',
        fileName: 'f1.jpg',
        mime: 'image/jpeg',
        capturedAt: '',
        failed: null,
      },
    ];
    mockStore.defectOutbox = [
      { id: 's1', type: 'start', defectId: 'd1', startedAt: '2026-12-01T09:30:00.000Z' },
      work,
      { id: 'e1', type: 'evidence', defectId: 'd1', fileId: 'f1' },
    ];
    await syncNow();
    expect(mockServer.calls.slice(0, 3)).toEqual(['start:d1', 'work:d1', 'evidence:f1']);
    expect(mockStore.defectOutbox).toEqual([]);
    expect(mockStore.defectFiles).toEqual([]);
  });

  it('keeps work someone else overwrote aside for the user to choose (MOB-007)', async () => {
    const theirs = {
      correctiveAction: 'Replaced the cylinder',
      repairNotes: null,
      recordedBy: 'Mia Manager',
      recordedAt: '2026-12-01T09:50:00.000Z',
    };
    mockStore.defectFiles = [
      {
        id: 'f1',
        defectId: 'd1',
        uri: 'file:///f1.jpg',
        fileName: 'f1.jpg',
        mime: 'image/jpeg',
        capturedAt: '',
        failed: null,
      },
    ];
    mockStore.defectOutbox = [work, { id: 'e1', type: 'evidence', defectId: 'd1', fileId: 'f1' }];
    mockServer.fail['work:d1'] = err(409, 'WORK_CONFLICT', 'Choose which to keep.', {
      details: { theirs },
    });
    await syncNow();
    expect(mockStore.conflicts).toEqual([
      expect.objectContaining({
        defectId: 'd1',
        ref: 'DEF-000001',
        mine: { correctiveAction: 'Bled the brakes', repairNotes: '', recordedAt: work.recordedAt },
        theirs,
      }),
    ]);
    // The photo still goes.
    expect(mockServer.calls).toContain('evidence:f1');
    expect(mockStore.defectOutbox).toEqual([]);
  });

  it('keeps a refused repair photo for a retry, and drops work on a Defect no longer the user’s', async () => {
    mockStore.defectFiles = [
      {
        id: 'f1',
        defectId: 'd1',
        uri: 'file:///f1.jpg',
        fileName: 'f1.jpg',
        mime: 'image/jpeg',
        capturedAt: '',
        failed: null,
      },
    ];
    mockStore.defectOutbox = [{ id: 'e1', type: 'evidence', defectId: 'd1', fileId: 'f1' }];
    mockServer.fail['evidence:f1'] = err(400, 'VALIDATION_FAILED', 'Too large');
    await syncNow();
    expect(mockStore.defectFiles[0]!.failed).toBe('Too large');
    expect(mockStore.defectOutbox).toEqual([]);

    mockStore.defectOutbox = [work];
    mockServer.fail = { 'work:d1': err(403, 'FORBIDDEN', 'This Defect is assigned to someone else.') };
    mockServer.defectsOnServer = [];
    const result = await syncNow();
    expect(mockStore.notices[0]).toMatchObject({
      defectId: 'd1',
      message: 'This Defect is assigned to someone else.',
    });
    expect(mockStore.defectOutbox).toEqual([]);
    // Gone from the server's list: forgotten on the device (MOB-AC-03).
    expect(mockStore.forgottenDefects).toEqual(['d1']);
    expect(result.removedDefects).toBe(1);
  });
});
