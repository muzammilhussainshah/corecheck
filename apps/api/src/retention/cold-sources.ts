import { type ColdKind, RETRIEVED_DAYS } from '@corecheck/shared';

interface ColdSource {
  table: string;
  /** Joins from the record `r` to its plant `p`. */
  joins: string;
  /** When the record was finished; its retention period runs from here. */
  finishedAt: string;
  /** Finished, and nothing still open depends on it. */
  finished: string;
  ref: string;
  title: string;
  files: string;
}

/**
 * The records that move to cold storage (AUD-006). Open work, plant in use
 * and its current documents never do, however old.
 */
export const COLD_SOURCES: Record<ColdKind, ColdSource> = {
  check: {
    table: 'checks',
    joins: `join corecheck.plants p on p.id = r.plant_id
      join corecheck.check_template_versions tv on tv.id = r.template_version_id
      join corecheck.check_templates tp on tp.id = tv.template_id`,
    finishedAt: `coalesce(greatest(r.completed_at, r.reviewed_at, r.cancelled_at), r.updated_at)`,
    finished: `r.status in ('completed', 'rejected', 'cancelled')
      and not exists (select 1 from corecheck.defects d
                       where d.status <> 'closed'
                         and (d.check_id = r.id or d.verification_check_id = r.id or d.id = r.defect_id))`,
    ref: `'CHK-' || lpad(r.ref_no::text, 6, '0')`,
    title: 'tp.name',
    files: `(select count(*)::int from corecheck.check_evidence e where e.check_id = r.id and e.removed_at is null)`,
  },
  defect: {
    table: 'defects',
    joins: 'join corecheck.plants p on p.id = r.plant_id',
    finishedAt: 'coalesce(r.closed_at, r.updated_at)',
    finished: `r.status = 'closed'`,
    ref: `'DEF-' || lpad(r.ref_no::text, 6, '0')`,
    title: 'r.question_text',
    files: `(select count(*)::int from corecheck.defect_evidence e where e.defect_id = r.id and e.removed_at is null)`,
  },
  plant: {
    table: 'plants',
    joins: 'join corecheck.plants p on p.id = r.id',
    finishedAt: 'r.archived_at',
    finished: `r.archived_at is not null
      and not exists (select 1 from corecheck.defects d where d.plant_id = r.id and d.status <> 'closed')
      and not exists (select 1 from corecheck.checks c where c.plant_id = r.id
                       and c.status not in ('completed', 'rejected', 'cancelled'))`,
    ref: 'r.asset_id',
    title: 'r.name',
    files: `(select count(*)::int from corecheck.plant_documents d
               join corecheck.plant_document_versions v on v.document_id = d.id where d.plant_id = r.id)`,
  },
  document: {
    table: 'plant_document_versions',
    joins: `join corecheck.plant_documents pd on pd.id = r.document_id
      join corecheck.document_types dt on dt.id = pd.document_type_id
      join corecheck.plants p on p.id = pd.plant_id`,
    // Replaced, or its document or plant archived: whichever came first.
    finishedAt: `least(
      (select min(n.uploaded_at) from corecheck.plant_document_versions n
        where n.document_id = r.document_id and n.version > r.version),
      pd.archived_at, p.archived_at)`,
    finished: `(r.id is distinct from pd.current_version_id
      or pd.archived_at is not null or p.archived_at is not null)`,
    ref: 'r.file_name',
    title: `dt.name || ' version ' || r.version`,
    files: '1',
  },
};

/** Past the period, and not lately retrieved. `years` is a SQL value. */
export const dueCondition = (kind: ColdKind, now: string, years: string) => {
  const { finished, finishedAt } = COLD_SOURCES[kind];
  return `r.cold_stored_at is null and ${finished}
    and ${finishedAt} < ${now}::timestamptz - make_interval(years => ${years})
    and (r.cold_retrieved_at is null
         or r.cold_retrieved_at < ${now}::timestamptz - interval '${RETRIEVED_DAYS} days')`;
};
