import type { PlantAttention } from '@corecheck/shared';

/**
 * Plant records needing attention (DSH-001, DSH-007, DSH-010), as conditions
 * on "p" (plants). The register's filter and the dashboard's counts share
 * them, so a count always equals the list it opens (DSH-AC-01).
 */
export const PLANT_ATTENTION_SQL: Record<PlantAttention, string> = {
  // As PlantsService.missingDetails: what must be filled in before approval.
  missing_information: `(
    exists (select 1
              from corecheck.plant_settings ps
             cross join lateral jsonb_array_elements_text(ps.required_fields) as f(key)
             where ps.org_id = p.org_id
               and coalesce(case f.key when 'plantNumber' then p.plant_number
                                       when 'serialNumber' then p.serial_number
                                       when 'make' then p.make
                                       when 'model' then p.model end, '') = '')
    or exists (select 1
                 from corecheck.plant_custom_fields cf
                where cf.org_id = p.org_id and cf.required and cf.archived_at is null
                  and coalesce(p.custom_values->>cf.id::text, '') = ''))`,
  // Another record in use has the same number. Archiving one settles it.
  possible_duplicate: `(
    exists (select 1 from corecheck.plants o
             where o.org_id = p.org_id and o.id <> p.id and o.archived_at is null
               and o.plant_number is not null
               and lower(o.plant_number) = lower(p.plant_number))
    or exists (select 1 from corecheck.plants o
                where o.org_id = p.org_id and o.id <> p.id and o.archived_at is null
                  and o.serial_number is not null
                  and lower(o.serial_number) = lower(p.serial_number)))`,
  missing_documents: `exists (
    select 1 from corecheck.plant_requirement_states r
     where r.plant_id = p.id and r.state = 'missing')`,
};
