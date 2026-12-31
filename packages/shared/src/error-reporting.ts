/**
 * Unexpected errors sent to Sentry (NFR-008), from the API, both web apps and
 * the mobile app. Only what is needed to find the fault goes: the kind of
 * error, its scrubbed message, where it happened and the code path. Never the
 * user, organisation, request, cookies or form values, which is why this
 * small sender is used instead of an SDK that collects them by default.
 */

export interface ErrorReport {
  error: unknown;
  /** The part of the app, e.g. "Errors" or "window". */
  where: string;
}

export type ErrorReporter = (report: ErrorReport) => void;

interface ReporterOptions {
  /** Sentry's DSN; without one nothing is sent. */
  dsn: string | undefined;
  app: 'api' | 'web' | 'admin' | 'mobile';
  environment: string;
  send?: (
    url: string,
    init: { method: string; body: string },
  ) => Promise<unknown>;
  now?: () => number;
}

/** The most sent a minute, so a repeating fault cannot flood the account. */
const MAX_PER_MINUTE = 20;

const UUID = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
const PERSONAL = new RegExp(
  [
    `(${UUID})`,
    '[^\\s"\'<>()]+@[^\\s"\'<>()]+\\.\\w+',
    '"[^"]*"',
    // Not an apostrophe inside a word: "can't", "user's".
    "(?<!\\w)'[^']*'",
    '\\d{4,}',
  ].join('|'),
  'gi',
);

/** Removes what could name a person or hold a PIN; record ids stay. */
export const scrubMessage = (text: string): string =>
  text
    .replace(PERSONAL, (_match, id?: string) => id ?? '[removed]')
    .slice(0, 500);

export const parseDsn = (dsn: string | undefined): { url: string } | null => {
  const match = /^(https?):\/\/(\w+)(?::\w+)?@([^/]+)(\/.*)?\/(\d+)\/?$/.exec(
    dsn?.trim() ?? '',
  );
  if (!match) return null;
  const [, protocol, key, host, path = '', project] = match;
  return {
    url: `${protocol}://${host}${path}/api/${project}/envelope/?sentry_key=${key}&sentry_version=7`,
  };
};

/** Code locations from a V8, Hermes, Firefox or Safari stack, newest last. */
const framesOf = (stack: string) =>
  stack
    .split('\n')
    .map((line) => {
      const match =
        /^\s*at (?:(.+?) \()?(?:address at )?(.+?):(\d+):(\d+)\)?$/.exec(
          line,
        ) ?? /^(.*?)@(.+?):(\d+):(\d+)$/.exec(line.trim());
      if (!match) return null;
      const [, name, file, lineno, colno] = match;
      return {
        function: name || '?',
        // A page address can carry a search; the file is enough.
        filename: file!.replace(/[?#].*$/, ''),
        lineno: Number(lineno),
        colno: Number(colno),
      };
    })
    .filter((frame) => frame !== null)
    .slice(0, 50)
    .reverse();

const describe = (error: unknown) => {
  if (error instanceof Error)
    return { type: error.name, value: error.message, stack: error.stack ?? '' };
  return { type: 'Error', value: String(error), stack: '' };
};

const eventId = (): string =>
  Array.from({ length: 32 }, () =>
    Math.floor(Math.random() * 16).toString(16),
  ).join('');

export const createErrorReporter = ({
  dsn,
  app,
  environment,
  send = (url, init) => fetch(url, init),
  now = Date.now,
}: ReporterOptions): ErrorReporter => {
  const target = parseDsn(dsn);
  if (!target) return () => undefined;
  let windowStart = 0;
  let seen = new Set<string>();
  return ({ error, where }) => {
    try {
      const { type, value: message, stack } = describe(error);
      const value = scrubMessage(message);
      const at = now();
      if (at - windowStart >= 60_000) {
        windowStart = at;
        seen = new Set();
      }
      const key = `${where}|${type}|${value}`;
      if (seen.has(key) || seen.size >= MAX_PER_MINUTE) return;
      seen.add(key);

      const id = eventId();
      const frames = framesOf(stack);
      const event = {
        event_id: id,
        timestamp: at / 1000,
        platform: app === 'api' ? 'node' : 'javascript',
        level: 'error',
        environment,
        // Sentry must not add the sender's address as the user.
        sdk: {
          name: 'corecheck',
          version: '1',
          settings: { infer_ip: 'never' },
        },
        tags: { app, where },
        exception: {
          values: [
            { type, value, ...(frames.length && { stacktrace: { frames } }) },
          ],
        },
      };
      const body = [
        { event_id: id, sent_at: new Date(at).toISOString() },
        { type: 'event' },
        event,
      ]
        .map((part) => JSON.stringify(part))
        .join('\n');
      send(target.url, { method: 'POST', body }).catch(() => undefined);
    } catch {
      // Reporting a fault must never cause another.
    }
  };
};
