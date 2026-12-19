import {
  type CheckDetail,
  normaliseQuestion,
  type TemplateQuestion,
} from '@corecheck/shared';
import {
  askedQuestions,
  batches,
  buildView,
  latestAnswers,
  type LocalAnswer,
  type LocalFile,
  type Mutation,
  revokedIds,
  submitProblems,
  tokenFromCode,
} from '../src/model';

const q = (question: Partial<TemplateQuestion> & { id: string }) =>
  normaliseQuestion({ text: question.id, ...question });

const QUESTIONS = [
  q({
    id: 'brakes',
    text: 'Brakes work',
    type: 'pass_fail',
    requireComment: 'on_fail',
  }),
  q({
    id: 'why',
    text: 'What is wrong?',
    type: 'text',
    showIf: { questionId: 'brakes', when: 'fail', values: [] },
  }),
  q({
    id: 'fuel',
    text: 'Fuel',
    type: 'single_select',
    options: ['Full', 'Low'],
    failOptions: ['Low'],
  }),
  q({ id: 'photo', text: 'Photo of the cab', type: 'photo' }),
  q({ id: 'notes', text: 'Notes', type: 'text', mandatory: false }),
];

const check = (overrides: Partial<CheckDetail> = {}): CheckDetail =>
  ({
    id: 'check-1',
    ref: 'CHK-000001',
    questions: QUESTIONS,
    answers: [],
    evidence: [],
    ...overrides,
  }) as CheckDetail;

const answer = (
  questionId: string,
  value: LocalAnswer['value'],
  comment: string | null = null,
): LocalAnswer => ({
  checkId: 'check-1',
  questionId,
  value,
  comment,
  answeredAt: '2026-12-01T09:00:00.000Z',
});

const photo: LocalFile = {
  id: 'photo-1',
  checkId: 'check-1',
  questionId: 'photo',
  uri: 'file:///photo.jpg',
  fileName: 'photo.jpg',
  mime: 'image/jpeg',
  capturedAt: '2026-12-01T09:00:00.000Z',
  uploaded: false,
  failed: null,
  attempts: 0,
};

describe('mobile inspection rules', () => {
  it('lets an answer given on the device win over the downloaded one', () => {
    const view = buildView(
      check({
        answers: [
          {
            questionId: 'fuel',
            value: 'Full',
            comment: null,
            answeredBy: 'Sam',
            answeredAt: '2026-12-01T08:00:00.000Z',
          },
        ],
      }),
      [answer('fuel', 'Low')],
      [photo],
      [],
      [],
    );
    expect(view.answers.fuel?.value).toBe('Low');
    expect(view.localFiles).toHaveLength(1);
    expect(view.pendingChanges).toBe(1);
  });

  it('asks a follow-up only when its condition is met (TMP-009)', () => {
    const asked = (local: LocalAnswer[]) =>
      askedQuestions(buildView(check(), local, [], [], [])).map(
        (item) => item.id,
      );
    expect(asked([])).not.toContain('why');
    expect(asked([answer('brakes', 'pass')])).not.toContain('why');
    expect(asked([answer('brakes', 'fail')])).toContain('why');
  });

  it('names every gap before a submission is queued, as the API would (CHK-006)', () => {
    const view = (local: LocalAnswer[], files: LocalFile[] = []) =>
      buildView(check(), local, files, [], []);
    expect(submitProblems(view([]))).toEqual([
      'Answer: Brakes work',
      'Answer: Fuel',
      'Add a photo or file: Photo of the cab',
    ]);
    // Failing the brakes needs a comment and asks the follow-up.
    expect(
      submitProblems(
        view([answer('brakes', 'fail'), answer('fuel', 'Full')], [photo]),
      ),
    ).toEqual(['Add a comment: Brakes work', 'Answer: What is wrong?']);
    expect(
      submitProblems(
        view(
          [
            answer('brakes', 'fail', 'Spongy'),
            answer('why', 'Pads worn'),
            answer('fuel', 'Full'),
          ],
          [photo],
        ),
      ),
    ).toEqual([]);
  });

  it('sends queued work in order, with answers to one check together and a submission after them', () => {
    const a = (
      id: string,
      checkId: string,
      questionId: string,
      value: string,
    ): Mutation => ({
      id,
      type: 'answer',
      checkId,
      questionId,
      value,
      comment: null,
      answeredAt: '2026-12-01T09:00:00.000Z',
    });
    const outbox: Mutation[] = [
      a('1', 'c1', 'fuel', 'Low'),
      a('2', 'c1', 'fuel', 'Full'),
      a('3', 'c1', 'brakes', 'pass'),
      {
        id: '4',
        type: 'submit',
        checkId: 'c1',
        submittedAt: '2026-12-01T09:01:00.000Z',
      },
      a('5', 'c2', 'fuel', 'Low'),
    ];
    const result = batches(outbox);
    expect(result.map((batch) => batch.kind)).toEqual([
      'answers',
      'submit',
      'answers',
    ]);
    const first = result[0]!;
    if (first.kind !== 'answers') throw new Error('expected answers');
    // The later answer to the same question replaces the earlier one.
    expect(
      latestAnswers(first.mutations).map((m) => [m.questionId, m.value]),
    ).toEqual([
      ['fuel', 'Full'],
      ['brakes', 'pass'],
    ]);
  });

  it('forgets checks the server no longer sends (MOB-AC-03)', () => {
    expect(revokedIds(['a', 'b', 'c'], ['a', 'c'])).toEqual(['b']);
  });

  it('reads the plant token from a CoreCheck QR code and nothing else', () => {
    const token = 'AbCdEfGh12345678_-xyz';
    expect(tokenFromCode(`https://app.corecheck.example/q/${token}`)).toBe(
      token,
    );
    expect(
      tokenFromCode(`https://app.corecheck.example/q/${token}?from=label`),
    ).toBe(token);
    expect(tokenFromCode(`  ${token}  `)).toBe(token);
    expect(tokenFromCode('https://example.com/promo')).toBeNull();
    expect(tokenFromCode('hello')).toBeNull();
  });
});
