import { open } from '@op-engineering/op-sqlite';
import type {
  AnswerValue,
  CheckDetail,
  MobileSyncResponse,
} from '@corecheck/shared';
import type { LocalAnswer, LocalFile, Mutation, Rejection } from './model';

/**
 * The device's local database (MOB-003..005): the last downloaded checks, the
 * user's unsynced answers and photos, an ordered outbox of changes and what
 * the server refused. Everything survives restarts and sign-outs, so work
 * done offline is never lost; it is sent once the user is online again.
 *
 * Milestone 4 encrypts this with SQLCipher and a key held in the Keychain.
 */
const db = open({ name: 'corecheck.db' });

/** Bumped when the tables change; older device data is replaced. */
const SCHEMA_VERSION = '3';

const SCHEMA = [
  `create table if not exists settings (key text primary key, value text not null)`,
  `create table if not exists checks (id text primary key, data text not null)`,
  `create table if not exists answers (
     check_id text not null, question_id text not null, value text,
     comment text, answered_at text not null,
     primary key (check_id, question_id))`,
  `create table if not exists files (
     id text primary key, check_id text not null, question_id text not null,
     uri text not null, file_name text not null, mime text not null,
     captured_at text not null, uploaded integer not null default 0)`,
  `create table if not exists outbox (
     seq integer primary key autoincrement, id text not null unique,
     check_id text not null, payload text not null)`,
  `create table if not exists rejections (
     check_id text primary key, ref text not null, message text not null, at text not null)`,
  `create table if not exists tracked (check_id text primary key)`,
];

/** Tables of the Milestone 1 proof of concept, replaced by the above. */
const RETIRED = ['checks', 'answers', 'photos', 'outbox', 'rejections'];

let ready: Promise<void> | null = null;
export const initDatabase = (): Promise<void> => {
  ready ??= (async () => {
    await db.execute(
      `create table if not exists settings (key text primary key, value text not null)`,
    );
    if ((await getSetting('schema')) !== SCHEMA_VERSION) {
      for (const table of RETIRED)
        await db.execute(`drop table if exists ${table}`);
      await db.execute('drop table if exists files');
      await db.execute('drop table if exists tracked');
    }
    for (const statement of SCHEMA) await db.execute(statement);
    await setSetting('schema', SCHEMA_VERSION);
  })();
  return ready;
};

const rows = async <T>(
  sql: string,
  params: (string | number | null)[] = [],
): Promise<T[]> => (await db.execute(sql, params)).rows as unknown as T[];

// ------------------------------------------------------------- settings

export const getSetting = async (key: string): Promise<string | null> =>
  (
    await rows<{ value: string }>('select value from settings where key = ?', [
      key,
    ])
  )[0]?.value ?? null;

export const setSetting = (key: string, value: string) =>
  db.execute('insert or replace into settings (key, value) values (?, ?)', [
    key,
    value,
  ]);

// ---------------------------------------------------------------- checks

export const loadChecks = async (): Promise<CheckDetail[]> =>
  (await rows<{ data: string }>('select data from checks')).map(
    (row) => JSON.parse(row.data) as CheckDetail,
  );

/** Replaces the downloaded checks with the server's current, authorised set. */
export const replaceChecks = async (
  sync: MobileSyncResponse,
): Promise<void> => {
  await db.transaction(async (tx) => {
    await tx.execute('delete from checks');
    for (const check of sync.checks)
      await tx.execute('insert into checks (id, data) values (?, ?)', [
        check.id,
        JSON.stringify(check),
      ]);
  });
  await setSetting('meters', JSON.stringify(sync.meters));
};

/** Keeps one check just fetched online (e.g. from a QR code) on the device. */
export const saveCheck = async (check: CheckDetail): Promise<void> => {
  await db.execute('insert or replace into checks (id, data) values (?, ?)', [
    check.id,
    JSON.stringify(check),
  ]);
  await db.execute('insert or ignore into tracked (check_id) values (?)', [
    check.id,
  ]);
};

export const trackedIds = async (): Promise<string[]> =>
  (
    await rows<{ checkId: string }>('select check_id as checkId from tracked')
  ).map((row) => row.checkId);

export const meters = async (): Promise<MobileSyncResponse['meters']> =>
  JSON.parse(
    (await getSetting('meters')) ?? '[]',
  ) as MobileSyncResponse['meters'];

/** Removes everything held for checks the user may no longer work on. */
export const forgetChecks = async (ids: string[]): Promise<void> => {
  for (const id of ids)
    for (const table of ['answers', 'files', 'outbox', 'tracked'])
      await db.execute(`delete from ${table} where check_id = ?`, [id]);
};

// ---------------------------------------------------- local work and outbox

export const loadAnswers = async (): Promise<LocalAnswer[]> =>
  (
    await rows<{
      checkId: string;
      questionId: string;
      value: string | null;
      comment: string | null;
      answeredAt: string;
    }>(
      `select check_id as checkId, question_id as questionId, value, comment,
              answered_at as answeredAt from answers`,
    )
  ).map((row) => ({
    ...row,
    value: row.value === null ? null : (JSON.parse(row.value) as AnswerValue),
  }));

export const loadFiles = async (): Promise<LocalFile[]> =>
  (
    await rows<Omit<LocalFile, 'uploaded'> & { uploaded: number }>(
      `select id, check_id as checkId, question_id as questionId, uri,
              file_name as fileName, mime, captured_at as capturedAt, uploaded
         from files`,
    )
  ).map((file) => ({ ...file, uploaded: file.uploaded === 1 }));

export const loadOutbox = async (): Promise<Mutation[]> =>
  (
    await rows<{ payload: string }>('select payload from outbox order by seq')
  ).map((row) => JSON.parse(row.payload) as Mutation);

export const loadRejections = async (): Promise<Rejection[]> =>
  rows<Rejection>(
    'select check_id as checkId, ref, message, at from rejections',
  );

/** Records a change locally and queues it, with the device time (MOB-005). */
export const queueMutation = async (mutation: Mutation): Promise<void> => {
  if (mutation.type === 'answer')
    await db.execute(
      `insert or replace into answers
         (check_id, question_id, value, comment, answered_at) values (?, ?, ?, ?, ?)`,
      [
        mutation.checkId,
        mutation.questionId,
        mutation.value === null ? null : JSON.stringify(mutation.value),
        mutation.comment,
        mutation.answeredAt,
      ],
    );
  await db.execute('delete from rejections where check_id = ?', [
    mutation.checkId,
  ]);
  await db.execute(
    'insert into outbox (id, check_id, payload) values (?, ?, ?)',
    [mutation.id, mutation.checkId, JSON.stringify(mutation)],
  );
};

export const removeFromOutbox = (ids: string[]) =>
  Promise.all(
    ids.map((id) => db.execute('delete from outbox where id = ?', [id])),
  );

/** Drops everything queued for a check, e.g. once the server refused it. */
export const dropQueued = async (checkId: string): Promise<void> => {
  await db.execute('delete from outbox where check_id = ?', [checkId]);
  await db.execute('delete from answers where check_id = ?', [checkId]);
  await db.execute('delete from files where check_id = ? and uploaded = 0', [
    checkId,
  ]);
};

export const addFile = (file: Omit<LocalFile, 'uploaded'>) =>
  db.execute(
    `insert into files (id, check_id, question_id, uri, file_name, mime, captured_at, uploaded)
     values (?, ?, ?, ?, ?, ?, ?, 0)`,
    [
      file.id,
      file.checkId,
      file.questionId,
      file.uri,
      file.fileName,
      file.mime,
      file.capturedAt,
    ],
  );

export const removeFile = (id: string) =>
  db.execute('delete from files where id = ? and uploaded = 0', [id]);

export const markFileUploaded = (id: string) =>
  db.execute('update files set uploaded = 1 where id = ?', [id]);

export const recordRejection = (rejection: Rejection) =>
  db.execute(
    'insert or replace into rejections (check_id, ref, message, at) values (?, ?, ?, ?)',
    [rejection.checkId, rejection.ref, rejection.message, rejection.at],
  );

export const dismissRejection = (checkId: string) =>
  db.execute('delete from rejections where check_id = ?', [checkId]);

/** Drops local answers the server now holds, once nothing for the check is queued. */
export const clearSyncedWork = async (): Promise<void> => {
  await db.execute(
    `delete from answers where not exists (
       select 1 from outbox o where o.check_id = answers.check_id)`,
  );
  await db.execute('delete from files where uploaded = 1');
};
