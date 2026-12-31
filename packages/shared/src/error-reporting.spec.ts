import { describe, expect, it } from 'vitest';
import { createErrorReporter, parseDsn, scrubMessage } from './error-reporting.js';

const DSN = 'https://abc123@o1.ingest.de.sentry.io/42';

describe('Error reporting (NFR-008)', () => {
  const setup = (dsn: string | undefined = DSN) => {
    const sent: Array<{ url: string; body: string }> = [];
    let time = 1_000_000;
    const report = createErrorReporter({
      dsn,
      app: 'web',
      environment: 'test',
      now: () => time,
      send: (url, { body }) => {
        sent.push({ url, body });
        return Promise.reject(new Error('offline'));
      },
    });
    return { sent, report, wait: (ms: number) => (time += ms) };
  };

  it('is off without a valid address', () => {
    const { sent, report } = setup('not a dsn');
    report({ error: new Error('x'), where: 'window' });
    expect(sent).toEqual([]);
    expect(parseDsn(undefined)).toBeNull();
  });

  it('sends the kind, place and code path of an error in Sentry’s format', () => {
    const { sent, report } = setup();
    const error = new TypeError('x is not a function');
    error.stack = [
      'TypeError: x is not a function',
      '    at save (https://app.test/_next/a.js?dpl=secret:10:5)',
      '    at https://app.test/_next/b.js:2:7',
    ].join('\n');
    report({ error, where: 'window' });
    expect(sent[0]!.url).toBe(
      'https://o1.ingest.de.sentry.io/api/42/envelope/?sentry_key=abc123&sentry_version=7',
    );
    const [, item, event] = sent[0]!.body
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(item).toEqual({ type: 'event' });
    expect(event).toMatchObject({
      tags: { app: 'web', where: 'window' },
      exception: {
        values: [
          {
            type: 'TypeError',
            value: 'x is not a function',
            stacktrace: {
              frames: [
                { filename: 'https://app.test/_next/b.js', lineno: 2 },
                { function: 'save', filename: 'https://app.test/_next/a.js' },
              ],
            },
          },
        ],
      },
    });
    expect(event).not.toHaveProperty('user');
    expect(event).not.toHaveProperty('request');
  });

  it('removes emails, quoted values and PINs but keeps record ids', () => {
    const id = '0b9d2c1e-1234-4abc-8def-446655440000';
    expect(
      scrubMessage(
        `Can't save ${id}: "Ola Smith" 'x' ola.s@example.com PIN 135792`,
      ),
    ).toBe(`Can't save ${id}: [removed] [removed] [removed] PIN [removed]`);
  });

  it('sends a repeating fault once a minute, and at most 20 kinds', () => {
    const { sent, report, wait } = setup();
    const kind = (n: number) => 'x'.repeat(n + 1);
    for (let n = 0; n < 50; n++) {
      report({ error: new Error(kind(0)), where: 'window' });
      report({ error: new Error(kind(n)), where: 'window' });
    }
    expect(sent).toHaveLength(20);
    wait(60_000);
    report({ error: new Error(kind(0)), where: 'window' });
    expect(sent).toHaveLength(21);
  });
});
