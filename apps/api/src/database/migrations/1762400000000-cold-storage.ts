import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Milestone 5: retention and cold storage (FRD 20). A finished record past
 * the organisation's retention period is marked, not moved or deleted, so its
 * history, contributors and files stay attached (AUD-006, AUD-008). While
 * marked it cannot change, whichever code path tries: it must be retrieved
 * first.
 */
const UP = /* sql */ `
alter table corecheck.organisations
  add column retention_years integer not null default 2
    check (retention_years between 1 and 10);
-- The organisation may change this one setting of its own record.
create policy tenant_own_settings on corecheck.organisations
  for update to corecheck_app
  using (id = corecheck.current_org_id())
  with check (id = corecheck.current_org_id());
grant update (retention_years) on corecheck.organisations to corecheck_app;

create function corecheck.reject_cold_change() returns trigger
  language plpgsql
  as $$
begin
  if old.cold_stored_at is not null and new.cold_stored_at is not null then
    raise exception using errcode = 'CC004', message = 'RECORD_IN_COLD_STORAGE';
  end if;
  return new;
end
$$;

-- Answers and files follow the check or Defect they belong to.
create function corecheck.reject_cold_child_change() returns trigger
  language plpgsql
  as $$
declare
  v_parent uuid := (to_jsonb(coalesce(new, old)) ->> tg_argv[1])::uuid;
  v_cold boolean;
begin
  execute format('select cold_stored_at is not null from corecheck.%I where id = $1', tg_argv[0])
    into v_cold using v_parent;
  if v_cold then
    raise exception using errcode = 'CC004', message = 'RECORD_IN_COLD_STORAGE';
  end if;
  return coalesce(new, old);
end
$$;

do $$
declare
  t text;
  child text[];
begin
  foreach t in array array['checks', 'defects', 'plants', 'plant_document_versions'] loop
    execute format('alter table corecheck.%I
      add column cold_stored_at timestamptz,
      add column cold_retrieved_at timestamptz', t);
    execute format('create index %I on corecheck.%I (org_id, cold_stored_at)
      where cold_stored_at is not null', t || '_cold_idx', t);
    execute format('create trigger %I before update on corecheck.%I
      for each row execute function corecheck.reject_cold_change()', t || '_cold', t);
  end loop;
  foreach child slice 1 in array array[
    ['check_answers', 'checks', 'check_id'],
    ['check_evidence', 'checks', 'check_id'],
    ['check_submissions', 'checks', 'check_id'],
    ['defect_evidence', 'defects', 'defect_id'],
    ['plant_documents', 'plants', 'plant_id']
  ] loop
    execute format('create trigger %I before insert or update or delete on corecheck.%I
      for each row execute function corecheck.reject_cold_child_change(%L, %L)',
      child[1] || '_cold', child[1], child[2], child[3]);
  end loop;
end
$$;
`;

const DOWN = /* sql */ `
do $$
declare
  t text;
begin
  foreach t in array array['check_answers', 'check_evidence', 'check_submissions', 'defect_evidence', 'plant_documents'] loop
    execute format('drop trigger %I on corecheck.%I', t || '_cold', t);
  end loop;
  foreach t in array array['checks', 'defects', 'plants', 'plant_document_versions'] loop
    execute format('drop trigger %I on corecheck.%I', t || '_cold', t);
    execute format('alter table corecheck.%I drop column cold_stored_at, drop column cold_retrieved_at', t);
  end loop;
end
$$;
drop function corecheck.reject_cold_child_change();
drop function corecheck.reject_cold_change();
revoke update (retention_years) on corecheck.organisations from corecheck_app;
drop policy tenant_own_settings on corecheck.organisations;
alter table corecheck.organisations drop column retention_years;
`;

export class ColdStorage1762400000000 implements MigrationInterface {
  name = 'ColdStorage1762400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(UP);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(DOWN);
  }
}
