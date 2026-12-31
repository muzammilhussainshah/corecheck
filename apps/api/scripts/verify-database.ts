/**
 * Checks a database after a restore, before the apps are pointed at it, and
 * prints totals to compare with the original. Changes nothing.
 *
 *   ENV_FILE=.env.restored tsx scripts/verify-database.ts
 */
import '../src/config/load-env-file.js';
import { DataSource } from 'typeorm';
import { validateEnv } from '../src/config/env.js';
import { buildDataSourceOptions } from '../src/database/data-source-options.js';

const dataSource = await new DataSource(
  buildDataSourceOptions(validateEnv(process.env)),
).initialize();
const rows = <T>(sql: string) => dataSource.query(sql) as Promise<T[]>;
const problems: string[] = [];

if (await dataSource.showMigrations())
  problems.push('Migrations are missing: run db:migrate.');

for (const { name } of await rows<{ name: string }>(
  `select c.relname as name from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     join pg_attribute a on a.attrelid = c.oid and a.attname = 'org_id'
    where n.nspname = 'corecheck' and c.relkind = 'r' and not c.relrowsecurity`,
))
  problems.push(`Row-level security is off on ${name}.`);

for (const role of ['corecheck_app', 'corecheck_platform'])
  if (!(await rows(`select 1 from pg_roles where rolname = '${role}'`)).length)
    problems.push(`The database role ${role} is missing.`);

for (const trigger of ['audit_events_immutable', 'checks_cold'])
  if (
    !(
      await rows(
        `select 1 from pg_trigger where tgname = '${trigger}' and tgenabled <> 'D'`,
      )
    ).length
  )
    problems.push(`The trigger ${trigger} is missing or off.`);

const totals: Record<string, string> = {};
for (const table of [
  'organisations',
  'users',
  'plants',
  'checks',
  'check_answers',
  'defects',
  'plant_document_versions',
  'audit_events',
]) {
  const [row] = await rows<{ n: string }>(
    `select count(*)::text as n from corecheck.${table}`,
  );
  totals[table] = row!.n;
}
const [latest] = await rows<{ at: Date | null }>(
  'select max(occurred_at) as at from corecheck.audit_events',
);
console.table(totals);
console.log(
  `Latest activity: ${latest!.at?.toISOString() ?? 'none'}. Work after this is not in the backup.`,
);
await dataSource.destroy();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Database is ready to use.');
