import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Milestone 3, mobile inspections: a file sent by the mobile app carries the
 * device's id for it, so a resend after a lost reply is stored once.
 */
const UP = /* sql */ `
alter table corecheck.check_evidence add column client_id text
  check (client_id is null or length(client_id) between 8 and 64);
create unique index check_evidence_client_id_key
  on corecheck.check_evidence (check_id, client_id) where client_id is not null;
`;

const DOWN = /* sql */ `
drop index corecheck.check_evidence_client_id_key;
alter table corecheck.check_evidence drop column client_id;
`;

export class CheckEvidenceClientId1761900000000 implements MigrationInterface {
  name = 'CheckEvidenceClientId1761900000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(UP);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(DOWN);
  }
}
