import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Milestone 4: the email provider reports back what became of a message
 * (Brevo's transactional webhook). An address that hard-bounces, is invalid,
 * is blocked by the provider or whose owner marks a message as spam is
 * suppressed: CoreCheck stops emailing it, which protects the sender's
 * reputation and so every other customer's notifications. The delivery
 * history shows the message as bounced instead of sent (NTF-007).
 *
 * - email_suppressions: one row per address, platform-wide, because a
 *   mailbox that bounces does so whichever organisation writes to it. Not
 *   visible to the customer role; it asks through email_suppression(),
 *   which answers for one address only.
 * - notification_deliveries gain the status 'bounced', and an index on the
 *   provider's message id, which the webhook reports.
 */
const UP = /* sql */ `
create table corecheck.email_suppressions (
  email text primary key check (email = lower(email) and length(email) between 3 and 320),
  reason text not null
    check (reason in ('hard_bounce', 'invalid_email', 'blocked', 'spam')),
  detail text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function corecheck.email_suppression(address text)
  returns table (reason text, suppressed_at timestamptz)
  language sql stable
  security definer
  set search_path = ''
  as $$
    select s.reason, s.updated_at
      from corecheck.email_suppressions s
     where s.email = lower(trim(address))
  $$;
revoke all on function corecheck.email_suppression(text) from public;
grant execute on function corecheck.email_suppression(text) to corecheck_app;

alter table corecheck.notification_deliveries
  drop constraint notification_deliveries_status_check,
  add constraint notification_deliveries_status_check
    check (status in ('queued', 'sent', 'failed', 'skipped', 'cancelled', 'bounced'));
create index notification_deliveries_provider_idx
  on corecheck.notification_deliveries (provider_id) where provider_id is not null;
`;

const DOWN = /* sql */ `
drop index corecheck.notification_deliveries_provider_idx;
update corecheck.notification_deliveries set status = 'failed' where status = 'bounced';
alter table corecheck.notification_deliveries
  drop constraint notification_deliveries_status_check,
  add constraint notification_deliveries_status_check
    check (status in ('queued', 'sent', 'failed', 'skipped', 'cancelled'));
drop function corecheck.email_suppression(text);
drop table corecheck.email_suppressions;
`;

export class EmailSuppressions1762200000000 implements MigrationInterface {
  name = 'EmailSuppressions1762200000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(UP);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(DOWN);
  }
}
