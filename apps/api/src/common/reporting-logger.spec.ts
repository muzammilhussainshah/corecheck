import type { ErrorReport } from '@corecheck/shared';
import { ReportingLogger } from './reporting-logger.js';

describe('ReportingLogger', () => {
  const sent: ErrorReport[] = [];
  const logger = new ReportingLogger((report) => sent.push(report));
  beforeEach(() => {
    sent.length = 0;
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  });
  afterEach(() => vi.restoreAllMocks());

  it('reports a failed request as the error it was', () => {
    const cause = new TypeError('plant is undefined');
    logger.error('Unhandled error on GET /plants', cause.stack, 'Errors');
    expect(sent[0]).toMatchObject({
      where: 'Errors',
      error: {
        name: 'TypeError',
        message: 'plant is undefined',
        stack: cause.stack,
      },
    });
  });

  it('reports failed background work, but not warnings', () => {
    logger.error('Retention run failed: timeout', 'RetentionSweepService');
    logger.warn('Slow', 'Anything');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      where: 'RetentionSweepService',
      error: { message: 'Retention run failed: timeout' },
    });
  });
});
