import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Milestone 5: a record's own history, and the reports built from histories,
 * no longer read the organisation's whole audit trail (NFR-004).
 */
export class AuditRecordIndex1762500000000 implements MigrationInterface {
  name = 'AuditRecordIndex1762500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `create index audit_events_record_idx on corecheck.audit_events
         (org_id, entity_type, entity_id, occurred_at desc)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('drop index corecheck.audit_events_record_idx');
  }
}
