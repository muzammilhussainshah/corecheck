import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Milestone 5: user import (FRD 19.3). As with plant, an upload is kept as
 * rows and creates nothing until committed; each row records its outcome and
 * the user it created (IMP-007). Temporary PINs are never stored here.
 */
const UP = /* sql */ `
create table corecheck.user_imports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references corecheck.organisations (id),
  file_name text not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint user_imports_id_org_key unique (id, org_id),
  foreign key (created_by, org_id) references corecheck.users (id, org_id)
);
create index user_imports_org_time_idx on corecheck.user_imports (org_id, created_at desc);

create table corecheck.user_import_rows (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  import_id uuid not null,
  row_number integer not null,
  data jsonb not null,
  status text not null
    check (status in ('valid', 'warning', 'invalid', 'imported', 'skipped')),
  problems jsonb not null default '[]'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  -- A row with a possible duplicate goes in only once someone confirms it.
  confirmed boolean not null default false,
  user_id uuid,
  constraint user_import_rows_number_key unique (import_id, row_number),
  foreign key (import_id, org_id) references corecheck.user_imports (id, org_id),
  foreign key (user_id, org_id) references corecheck.users (id, org_id)
);

do $$
declare
  t text;
begin
  foreach t in array array['user_imports', 'user_import_rows'] loop
    execute format('alter table corecheck.%I enable row level security', t);
    execute format(
      'create policy tenant_isolation on corecheck.%I to corecheck_app
         using (org_id = corecheck.current_org_id())
         with check (org_id = corecheck.current_org_id())',
      t
    );
  end loop;
end
$$;

grant select, insert on corecheck.user_imports to corecheck_app;
grant select, insert, update on corecheck.user_import_rows to corecheck_app;
`;

const DOWN = /* sql */ `
drop table corecheck.user_import_rows;
drop table corecheck.user_imports;
`;

export class UserImports1762300000000 implements MigrationInterface {
  name = 'UserImports1762300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(UP);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(DOWN);
  }
}
