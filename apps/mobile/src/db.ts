import { type DB, isSQLCipher, open } from '@op-engineering/op-sqlite';
import * as Keychain from 'react-native-keychain';
import type {
  AnswerValue,
  CheckDetail,
  DefectDetail,
  MobileDefectsResponse,
  MobileSyncResponse,
} from '@corecheck/shared';
import type {
  DefectConflict,
  DefectFile,
  DefectMutation,
  DefectNotice,
} from './defects';
import type { LocalAnswer, LocalFile, Mutation, Rejection } from './model';

/**
 * The device's local database (MOB-003..005): the last downloaded checks and
 * Defects, the user's unsynced answers, work and photos, ordered outboxes of
 * changes and what the server refused. Everything survives restarts, so work
 * done offline is never lost; it is sent once the user is online again.
 *
 * It is encrypted with SQLCipher (MOB-008): the key is made on the device on
 * first use and kept only in the Keychain / Android Keystore. A database left
 * unencrypted by an earlier version is copied into the encrypted one, with
 * any unsynced work, and then deleted.
 */
const NAME = 'corecheck-secure.db';
/** The unencrypted database of versions before Milestone 4. */
const LEGACY_NAME = 'corecheck.db';
const KEY_SERVICE = 'corecheck.database';

let db: DB | null = null;
const conn = (): DB => {
  if (!db) throw new Error('The local database is not open yet.');
  return db;
};

/** Bumped when the tables change. */
const SCHEMA_VERSION = '4';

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
     captured_at text not null, uploaded integer not null default 0,
     failed text, attempts integer not null default 0)`,
  `create table if not exists outbox (
     seq integer primary key autoincrement, id text not null unique,
     check_id text not null, payload text not null)`,
  `create table if not exists rejections (
     check_id text primary key, ref text not null, message text not null, at text not null)`,
  `create table if not exists tracked (check_id text primary key)`,
  // Defect work (FRD 21, DFW).
  `create table if not exists defects (id text primary key, data text not null)`,
  `create table if not exists defect_tracked (defect_id text primary key)`,
  `create table if not exists defect_outbox (
     seq integer primary key autoincrement, id text not null unique,
     defect_id text not null, payload text not null)`,
  `create table if not exists defect_files (
     id text primary key, defect_id text not null, uri text not null,
     file_name text not null, mime text not null, captured_at text not null,
     failed text)`,
  `create table if not exists defect_conflicts (
     defect_id text primary key, payload text not null)`,
  `create table if not exists defect_notices (
     defect_id text primary key, ref text not null, message text not null, at text not null)`,
];

/** Columns added since a table was first made, for databases that already have it. */
const ADDED_COLUMNS: Array<[table: string, column: string]> = [
  ['files', 'failed text'],
  ['files', 'attempts integer not null default 0'],
];

/** Every table holding the user's data: emptied when the user changes. */
const USER_TABLES = [
  'checks',
  'answers',
  'files',
  'outbox',
  'rejections',
  'tracked',
  'defects',
  'defect_tracked',
  'defect_outbox',
  'defect_files',
  'defect_conflicts',
  'defect_notices',
];

/** Settings kept for the next person: only the server address. */
const DEVICE_SETTINGS = ['server', 'schema'];

const quote = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** Random bytes from SQLite's generator (OpenSSL under SQLCipher), as hex. */
const randomKey = async (): Promise<string> => {
  const scratch = open({ name: 'corecheck-key.tmp' });
  try {
    const result = await scratch.execute('select hex(randomblob(32)) as key');
    return (result.rows[0] as { key: string }).key;
  } finally {
    scratch.delete();
  }
};

/** The database key, made on first use and kept in the Keychain. */
const databaseKey = async (): Promise<string> => {
  const stored = await Keychain.getGenericPassword({ service: KEY_SERVICE });
  if (stored) return stored.password;
  const key = await randomKey();
  await Keychain.setGenericPassword('database', key, {
    service: KEY_SERVICE,
    accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
  return key;
};

/**
 * Copies an unencrypted database from an earlier version into the encrypted
 * one, so unsynced work survives the upgrade, then deletes it.
 */
const migrateLegacy = async (key: string): Promise<void> => {
  const legacy = open({ name: LEGACY_NAME });
  const tables = await legacy.execute(
    `select count(*) as n from sqlite_master where type = 'table'`,
  );
  if (!(tables.rows[0] as { n: number }).n) {
    legacy.delete();
    return;
  }
  // A copy half made by an interrupted upgrade is started again.
  open({ name: NAME, encryptionKey: key }).delete();
  const path = legacy.getDbPath().replace(/[^/\\]+$/, NAME);
  await legacy.execute(
    `attach database ${quote(path)} as secure key ${quote(key)}`,
  );
  await legacy.execute(`select sqlcipher_export('secure')`);
  await legacy.execute('detach database secure');
  legacy.delete();
};

const addMissingColumns = async () => {
  for (const [table, column] of ADDED_COLUMNS) {
    const name = column.split(' ')[0]!;
    const columns = (await conn().execute(`pragma table_info(${table})`))
      .rows as Array<{
      name: string;
    }>;
    if (!columns.some((item) => item.name === name))
      await conn().execute(`alter table ${table} add column ${column}`);
  }
};

let ready: Promise<void> | null = null;
export const initDatabase = (): Promise<void> => {
  ready ??= (async () => {
    if (isSQLCipher()) {
      const key = await databaseKey();
      try {
        await migrateLegacy(key);
      } catch (error) {
        // Keep the old file for the next start rather than lose its work.
        console.warn(
          '[db] Could not encrypt the earlier local database',
          error,
        );
      }
      db = open({ name: NAME, encryptionKey: key });
    } else {
      // A development build without SQLCipher.
      db = open({ name: LEGACY_NAME });
    }
    for (const statement of SCHEMA) await conn().execute(statement);
    await addMissingColumns();
    await setSetting('schema', SCHEMA_VERSION);
  })();
  return ready;
};

/** Whether the device's database is encrypted (shown in the sync details). */
export const encrypted = (): boolean => isSQLCipher();

const rows = async <T>(
  sql: string,
  params: (string | number | null)[] = [],
): Promise<T[]> => (await conn().execute(sql, params)).rows as unknown as T[];

const run = (sql: string, params: (string | number | null)[] = []) =>
  conn().execute(sql, params);

// ------------------------------------------------------------- settings

export const getSetting = async (key: string): Promise<string | null> =>
  (
    await rows<{ value: string }>('select value from settings where key = ?', [
      key,
    ])
  )[0]?.value ?? null;

export const setSetting = (key: string, value: string) =>
  run('insert or replace into settings (key, value) values (?, ?)', [
    key,
    value,
  ]);

/**
 * Removes everything the signed-in user had on the device (MOB-008): on
 * sign-out, when someone else signs in, and when the account is closed.
 */
export const wipeUserData = async (): Promise<void> => {
  await conn().transaction(async (tx) => {
    for (const table of USER_TABLES) await tx.execute(`delete from ${table}`);
    await tx.execute(
      `delete from settings where key not in (${DEVICE_SETTINGS.map(() => '?').join(', ')})`,
      DEVICE_SETTINGS,
    );
  });
};

/** Changes on the device not yet accepted by the server. */
export const unsyncedCount = async (): Promise<number> => {
  const [counts] = await rows<{ n: number }>(
    `select (select count(*) from outbox)
          + (select count(*) from files where uploaded = 0)
          + (select count(*) from defect_outbox)
          + (select count(*) from defect_conflicts) as n`,
  );
  return counts?.n ?? 0;
};

// ---------------------------------------------------------------- checks

export const loadChecks = async (): Promise<CheckDetail[]> =>
  (await rows<{ data: string }>('select data from checks')).map(
    (row) => JSON.parse(row.data) as CheckDetail,
  );

/** Replaces the downloaded checks with the server's current, authorised set. */
export const replaceChecks = async (
  sync: MobileSyncResponse,
): Promise<void> => {
  await conn().transaction(async (tx) => {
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
  await run('insert or replace into checks (id, data) values (?, ?)', [
    check.id,
    JSON.stringify(check),
  ]);
  await run('insert or ignore into tracked (check_id) values (?)', [check.id]);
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
      await run(`delete from ${table} where check_id = ?`, [id]);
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
              file_name as fileName, mime, captured_at as capturedAt, uploaded,
              failed, attempts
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
    await run(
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
  await run('delete from rejections where check_id = ?', [mutation.checkId]);
  await run('insert into outbox (id, check_id, payload) values (?, ?, ?)', [
    mutation.id,
    mutation.checkId,
    JSON.stringify(mutation),
  ]);
};

export const removeFromOutbox = (ids: string[]) =>
  Promise.all(ids.map((id) => run('delete from outbox where id = ?', [id])));

/** Drops answers the server refused, so the check shows the server's again. */
export const dropAnswers = async (checkId: string, questionIds: string[]) => {
  for (const questionId of questionIds)
    await run('delete from answers where check_id = ? and question_id = ?', [
      checkId,
      questionId,
    ]);
};

/**
 * Drops everything queued for a check once the server refused it for good:
 * someone else submitted first (MOB-007), or the user may no longer work on it.
 */
export const dropQueued = async (checkId: string): Promise<void> => {
  await run('delete from outbox where check_id = ?', [checkId]);
  await run('delete from answers where check_id = ?', [checkId]);
  await run('delete from files where check_id = ? and uploaded = 0', [checkId]);
};

export const addFile = (
  file: Omit<LocalFile, 'uploaded' | 'failed' | 'attempts'>,
) =>
  run(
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
  run('delete from files where id = ? and uploaded = 0', [id]);

export const markFileUploaded = (id: string) =>
  run('update files set uploaded = 1, failed = null where id = ?', [id]);

/** A photo the server would not take: kept, with why, for the user to retry or remove. */
export const markFileFailed = (id: string, reason: string) =>
  run('update files set failed = ? where id = ?', [reason, id]);

export const countFileAttempt = (id: string) =>
  run('update files set attempts = attempts + 1 where id = ?', [id]);

/** Sends a failed photo again at the next sync. */
export const retryFile = (id: string) =>
  run('update files set failed = null, attempts = 0 where id = ?', [id]);

export const recordRejection = (rejection: Rejection) =>
  run(
    'insert or replace into rejections (check_id, ref, message, at) values (?, ?, ?, ?)',
    [rejection.checkId, rejection.ref, rejection.message, rejection.at],
  );

export const dismissRejection = (checkId: string) =>
  run('delete from rejections where check_id = ?', [checkId]);

/** Drops local answers the server now holds, once nothing for the check is queued. */
export const clearSyncedWork = async (): Promise<void> => {
  await run(
    `delete from answers where not exists (
       select 1 from outbox o where o.check_id = answers.check_id)`,
  );
  await run('delete from files where uploaded = 1');
};

// --------------------------------------------------------------- defects

export const loadDefects = async (): Promise<DefectDetail[]> =>
  (await rows<{ data: string }>('select data from defects')).map(
    (row) => JSON.parse(row.data) as DefectDetail,
  );

/** Replaces the downloaded Defects with the server's current, authorised set. */
export const replaceDefects = async (
  sync: MobileDefectsResponse,
): Promise<void> => {
  await conn().transaction(async (tx) => {
    await tx.execute('delete from defects');
    for (const defect of sync.defects)
      await tx.execute('insert into defects (id, data) values (?, ?)', [
        defect.id,
        JSON.stringify(defect),
      ]);
  });
};

/** Keeps one Defect as the server just returned it. */
export const saveDefect = async (
  defect: DefectDetail,
  track = false,
): Promise<void> => {
  await run('insert or replace into defects (id, data) values (?, ?)', [
    defect.id,
    JSON.stringify(defect),
  ]);
  if (track)
    await run('insert or ignore into defect_tracked (defect_id) values (?)', [
      defect.id,
    ]);
};

export const trackedDefectIds = async (): Promise<string[]> =>
  (
    await rows<{ id: string }>('select defect_id as id from defect_tracked')
  ).map((row) => row.id);

/** Removes everything held for Defects the user may no longer work on. */
export const forgetDefects = async (ids: string[]): Promise<void> => {
  for (const id of ids) {
    await run('delete from defects where id = ?', [id]);
    for (const table of [
      'defect_tracked',
      'defect_outbox',
      'defect_files',
      'defect_conflicts',
    ])
      await run(`delete from ${table} where defect_id = ?`, [id]);
  }
};

export const loadDefectOutbox = async (): Promise<DefectMutation[]> =>
  (
    await rows<{ payload: string }>(
      'select payload from defect_outbox order by seq',
    )
  ).map((row) => JSON.parse(row.payload) as DefectMutation);

export const queueDefectMutation = async (
  mutation: DefectMutation,
): Promise<void> => {
  await run('delete from defect_notices where defect_id = ?', [
    mutation.defectId,
  ]);
  await run(
    'insert into defect_outbox (id, defect_id, payload) values (?, ?, ?)',
    [mutation.id, mutation.defectId, JSON.stringify(mutation)],
  );
};

export const removeDefectMutation = (id: string) =>
  run('delete from defect_outbox where id = ?', [id]);

/** Drops everything queued for a Defect the server refused for good. */
export const dropDefectQueue = async (defectId: string): Promise<void> => {
  await run('delete from defect_outbox where defect_id = ?', [defectId]);
  await run('delete from defect_files where defect_id = ?', [defectId]);
  await run('delete from defect_conflicts where defect_id = ?', [defectId]);
};

export const loadDefectFiles = async (): Promise<DefectFile[]> =>
  rows<DefectFile>(
    `select id, defect_id as defectId, uri, file_name as fileName, mime,
            captured_at as capturedAt, failed
       from defect_files`,
  );

/** A repair photo, kept until the server has it, and its upload queued. */
export const addDefectFile = async (
  file: Omit<DefectFile, 'failed'>,
  mutationId: string,
): Promise<void> => {
  await run(
    `insert into defect_files (id, defect_id, uri, file_name, mime, captured_at)
     values (?, ?, ?, ?, ?, ?)`,
    [
      file.id,
      file.defectId,
      file.uri,
      file.fileName,
      file.mime,
      file.capturedAt,
    ],
  );
  await queueDefectMutation({
    id: mutationId,
    type: 'evidence',
    defectId: file.defectId,
    fileId: file.id,
  });
};

export const removeDefectFile = async (id: string): Promise<void> => {
  await run('delete from defect_files where id = ?', [id]);
  for (const mutation of await loadDefectOutbox())
    if (mutation.type === 'evidence' && mutation.fileId === id)
      await removeDefectMutation(mutation.id);
};

export const markDefectFileFailed = (id: string, reason: string) =>
  run('update defect_files set failed = ? where id = ?', [reason, id]);

/** Sends a failed repair photo again at the next sync. */
export const retryDefectFile = async (
  id: string,
  mutationId: string,
): Promise<void> => {
  const [file] = await rows<{ defectId: string }>(
    'select defect_id as defectId from defect_files where id = ?',
    [id],
  );
  if (!file) return;
  await run('update defect_files set failed = null where id = ?', [id]);
  await queueDefectMutation({
    id: mutationId,
    type: 'evidence',
    defectId: file.defectId,
    fileId: id,
  });
};

export const loadDefectConflicts = async (): Promise<DefectConflict[]> =>
  (await rows<{ payload: string }>('select payload from defect_conflicts')).map(
    (row) => JSON.parse(row.payload) as DefectConflict,
  );

export const saveDefectConflict = (conflict: DefectConflict) =>
  run(
    'insert or replace into defect_conflicts (defect_id, payload) values (?, ?)',
    [conflict.defectId, JSON.stringify(conflict)],
  );

export const clearDefectConflict = (defectId: string) =>
  run('delete from defect_conflicts where defect_id = ?', [defectId]);

export const loadDefectNotices = async (): Promise<DefectNotice[]> =>
  rows<DefectNotice>(
    'select defect_id as defectId, ref, message, at from defect_notices',
  );

export const recordDefectNotice = (notice: DefectNotice) =>
  run(
    'insert or replace into defect_notices (defect_id, ref, message, at) values (?, ?, ?, ?)',
    [notice.defectId, notice.ref, notice.message, notice.at],
  );

export const dismissDefectNotice = (defectId: string) =>
  run('delete from defect_notices where defect_id = ?', [defectId]);
