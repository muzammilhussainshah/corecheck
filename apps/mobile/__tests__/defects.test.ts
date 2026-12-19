import type { DefectDetail } from '@corecheck/shared';
import {
  buildDefectView,
  type DefectConflict,
  type DefectFile,
  type DefectMutation,
  goneDefects,
  orderedDefects,
  workBase,
  workChanged,
} from '../src/defects';

const defect = (overrides: Partial<DefectDetail> = {}): DefectDetail =>
  ({
    id: 'd1',
    ref: 'DEF-000001',
    severity: 'major',
    status: 'open',
    questionText: 'Brakes work',
    raisedAt: '2026-12-01T08:00:00.000Z',
    correctiveAction: null,
    repairNotes: null,
    workRecordedAt: null,
    workRecordedBy: null,
    evidence: [],
    capabilities: {
      assign: false,
      start: true,
      recordWork: false,
      startVerification: false,
      close: false,
      reopen: false,
    },
    ...overrides,
  }) as DefectDetail;

const file = (id: string, failed: string | null = null): DefectFile => ({
  id,
  defectId: 'd1',
  uri: `file:///${id}.jpg`,
  fileName: `${id}.jpg`,
  mime: 'image/jpeg',
  capturedAt: '2026-12-01T09:00:00.000Z',
  failed,
});

describe('Defect work on the device (DFW-001, DFW-002)', () => {
  it('shows a Defect started offline as In Progress, ready for work', () => {
    const open = buildDefectView(defect(), [], [], [], []);
    expect(open).toMatchObject({ status: 'open', canStart: true, canRecordWork: false });

    const started = buildDefectView(
      defect(),
      [{ id: 's1', type: 'start', defectId: 'd1', startedAt: '2026-12-01T09:00:00.000Z' }],
      [],
      [],
      [],
    );
    expect(started).toMatchObject({
      status: 'in_progress',
      startQueued: true,
      canStart: false,
      canRecordWork: true,
      pendingChanges: 1,
    });
  });

  it('shows the latest queued work over the server’s, and counts photos', () => {
    const queue: DefectMutation[] = [
      {
        id: 'w1',
        type: 'work',
        defectId: 'd1',
        correctiveAction: 'First',
        repairNotes: '',
        recordedAt: '2026-12-01T09:00:00.000Z',
        baseRecordedAt: null,
      },
      {
        id: 'w2',
        type: 'work',
        defectId: 'd1',
        correctiveAction: 'Second',
        repairNotes: 'Notes',
        recordedAt: '2026-12-01T09:10:00.000Z',
        baseRecordedAt: null,
      },
      { id: 'e1', type: 'evidence', defectId: 'd1', fileId: 'f1' },
    ];
    const view = buildDefectView(
      defect({ status: 'in_progress', correctiveAction: 'Server' }),
      queue,
      [file('f1'), file('f2', 'Too large')],
      [],
      [],
    );
    expect(view.work).toEqual({ correctiveAction: 'Second', repairNotes: 'Notes' });
    expect(view.workQueued).toBe(true);
    // Two work saves and two photos; the photo upload is counted once.
    expect(view.pendingChanges).toBe(4);
    expect(workChanged(view, { correctiveAction: 'Second ', repairNotes: 'Notes' })).toBe(false);
    expect(workChanged(view, { correctiveAction: 'Third', repairNotes: 'Notes' })).toBe(true);
  });

  it('stops work while a conflict waits for the user (MOB-007)', () => {
    const conflict: DefectConflict = {
      defectId: 'd1',
      ref: 'DEF-000001',
      mine: { correctiveAction: 'Mine', repairNotes: '', recordedAt: '2026-12-01T10:00:00.000Z' },
      theirs: {
        correctiveAction: 'Theirs',
        repairNotes: null,
        recordedBy: 'Mia',
        recordedAt: '2026-12-01T09:55:00.000Z',
      },
      at: '2026-12-01T10:05:00.000Z',
    };
    const view = buildDefectView(
      defect({
        status: 'in_progress',
        capabilities: { ...defect().capabilities, recordWork: true },
      }),
      [],
      [],
      [conflict],
      [],
    );
    expect(view.conflict).toBe(conflict);
    expect(view.canRecordWork).toBe(false);
    expect(view.pendingChanges).toBe(1);
  });

  it('bases an edit on the work downloaded with the Defect', () => {
    expect(workBase(defect({ workRecordedAt: '2026-12-01T09:00:00.000Z' }))).toBe(
      '2026-12-01T09:00:00.000Z',
    );
    expect(workBase(defect())).toBeNull();
  });

  it('puts Defects needing the user first, then by severity', () => {
    const minor = buildDefectView(defect({ id: 'a', severity: 'minor' }), [], [], [], []);
    const critical = buildDefectView(defect({ id: 'b', severity: 'critical' }), [], [], [], []);
    const refused = buildDefectView(defect({ id: 'c', severity: 'minor' }), [], [], [], [
      { defectId: 'c', ref: 'DEF-3', message: 'Closed', at: '' },
    ]);
    expect(orderedDefects([minor, critical, refused]).map((v) => v.defect.id)).toEqual([
      'c',
      'b',
      'a',
    ]);
  });

  it('forgets Defects the server no longer sends (MOB-AC-03)', () => {
    expect(goneDefects(['a', 'b', 'c'], ['b'])).toEqual(['a', 'c']);
  });
});
