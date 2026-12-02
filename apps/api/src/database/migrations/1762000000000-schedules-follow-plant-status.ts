import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Milestone 3 acceptance (tracker 9 and 10): a schedule follows its plant
 * whatever status the plant had before. Previously only a plant leaving
 * Approved/Online paused its schedules, so a schedule made for a plant that
 * was already Restricted, or still in reception, showed as Active and never
 * generated a check. Existing schedules in that position are paused here and
 * resume, with their first check, when the plant returns to service.
 */
const UP = /* sql */ `
create or replace function corecheck.plant_schedules_follow_status() returns trigger
  language plpgsql
  as $$
declare
  today date;
begin
  if new.status is not distinct from old.status
     and (new.archived_at is null) = (old.archived_at is null) then
    return new;
  end if;
  select (now() at time zone o.time_zone)::date into today
    from corecheck.organisations o where o.id = new.org_id;
  today := coalesce(today, current_date);

  if new.status <> 'approved' or new.archived_at is not null then
    -- Out of service by any route (a failed check, a restriction, archiving):
    -- every schedule of the plant pauses, whatever the status was before.
    update corecheck.check_schedules
       set plant_paused_at = now()
     where plant_id = new.id and plant_paused_at is null;
    with withdrawn as (
      update corecheck.checks
         set status = 'cancelled', cancelled_at = now(),
             cancel_reason = 'Schedule paused: the plant is out of service'
       where plant_id = new.id and schedule_id is not null
         and status in ('scheduled', 'due')
      returning id, org_id, ref_no
    )
    insert into corecheck.audit_events
      (scope, org_id, actor_type, actor_name, action, entity_type, entity_id, summary, metadata)
    select 'tenant', w.org_id, 'system', 'Check schedule', 'check.cancelled', 'check', w.id::text,
           'Cancelled CHK-' || lpad(w.ref_no::text, 6, '0') || ': schedule paused while the plant is out of service',
           jsonb_build_object('plantId', new.id, 'automatic', true)
      from withdrawn w;
  else
    -- Back in service: a schedule that has run before continues one
    -- interval after today (SCH-AC-03); one that never ran starts on its
    -- start date, or today if that has passed.
    update corecheck.check_schedules s
       set plant_paused_at = null,
           next_due_on = case
             when exists (select 1 from corecheck.checks c where c.schedule_id = s.id)
               then greatest(
                 s.start_on,
                 (today + corecheck.schedule_interval(s.frequency, s.custom_unit, s.custom_count))::date)
             else greatest(s.start_on, today)
           end
     where s.plant_id = new.id and s.plant_paused_at is not null;
    update corecheck.check_schedules s
       set next_due_on = today
     where s.plant_id = new.id and s.plant_paused_at is null and s.next_due_on < today
       and not exists (
         select 1 from corecheck.checks c
          where c.schedule_id = s.id and c.status in ('scheduled', 'due', 'in_progress'));
  end if;
  return new;
end
$$;

update corecheck.check_schedules s
   set plant_paused_at = now()
  from corecheck.plants p
 where p.id = s.plant_id
   and s.plant_paused_at is null
   and s.archived_at is null
   and (p.status <> 'approved' or p.archived_at is not null);
`;

const DOWN = /* sql */ `
create or replace function corecheck.plant_schedules_follow_status() returns trigger
  language plpgsql
  as $$
declare
  today date;
begin
  if new.status is not distinct from old.status
     and (new.archived_at is null) = (old.archived_at is null) then
    return new;
  end if;
  select (now() at time zone o.time_zone)::date into today
    from corecheck.organisations o where o.id = new.org_id;

  if (old.status = 'approved' and old.archived_at is null)
     and (new.status <> 'approved' or new.archived_at is not null) then
    update corecheck.check_schedules
       set plant_paused_at = now()
     where plant_id = new.id and plant_paused_at is null;
    with withdrawn as (
      update corecheck.checks
         set status = 'cancelled', cancelled_at = now(),
             cancel_reason = 'Schedule paused: the plant is out of service'
       where plant_id = new.id and schedule_id is not null
         and status in ('scheduled', 'due')
      returning id, org_id, ref_no
    )
    insert into corecheck.audit_events
      (scope, org_id, actor_type, actor_name, action, entity_type, entity_id, summary, metadata)
    select 'tenant', w.org_id, 'system', 'Check schedule', 'check.cancelled', 'check', w.id::text,
           'Cancelled CHK-' || lpad(w.ref_no::text, 6, '0') || ': schedule paused while the plant is out of service',
           jsonb_build_object('plantId', new.id, 'automatic', true)
      from withdrawn w;
  elsif new.status = 'approved' and new.archived_at is null then
    update corecheck.check_schedules s
       set plant_paused_at = null,
           next_due_on = greatest(
             s.start_on,
             (today + corecheck.schedule_interval(s.frequency, s.custom_unit, s.custom_count))::date)
     where s.plant_id = new.id and s.plant_paused_at is not null;
    update corecheck.check_schedules s
       set next_due_on = today
     where s.plant_id = new.id and s.plant_paused_at is null and s.next_due_on < today
       and not exists (
         select 1 from corecheck.checks c
          where c.schedule_id = s.id and c.status in ('scheduled', 'due', 'in_progress'));
  end if;
  return new;
end
$$;
`;

export class SchedulesFollowPlantStatus1762000000000 implements MigrationInterface {
  name = 'SchedulesFollowPlantStatus1762000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(UP);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(DOWN);
  }
}
