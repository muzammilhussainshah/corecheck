import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Milestone 4: notifications reach people by email and native push as well
 * as in the app (NTF-001), under rules an Admin sets (NTF-003), personal
 * preferences for what is not mandatory (NTF-004), and a delivery history
 * Managers and Admins can read (NTF-007). Offline Defect work on the mobile
 * app sends its repair photos with the device's id, so a resend is stored
 * once, as check photos already are.
 *
 * - notifications gain the urgency and required action they announce
 *   (NTF-005), the site they concern (to scope delivery history), an event
 *   id shared by everyone told of one event (escalation works per event),
 *   and whether they show in the app at all.
 * - notification_rules: one row per organisation and trigger once an Admin
 *   changes it; without a row the default applies (every channel, optional).
 * - notification_preferences: a user's choice per trigger and channel.
 * - notification_deliveries: one row per person and channel, retried until
 *   sent or given up, kept as history.
 * - device_push_tokens: a mobile app's push token, tied to the session it
 *   was registered in, so a push never reaches a device whose session ended.
 */
const UP = /* sql */ `
alter table corecheck.notifications
  add column action text,
  add column urgency text not null default 'normal'
    check (urgency in ('normal', 'high', 'critical')),
  add column event_id uuid not null default gen_random_uuid(),
  add column site_id uuid,
  add column show_in_app boolean not null default true,
  add column escalated boolean not null default false,
  add column escalated_at timestamptz,
  add constraint notifications_id_org_key unique (id, org_id),
  add constraint notifications_site_fkey foreign key (site_id, org_id)
    references corecheck.sites (id, org_id);
create index notifications_event_idx on corecheck.notifications (event_id);
create index notifications_waiting_idx on corecheck.notifications (kind, created_at)
  where escalated_at is null and not escalated;
create index notifications_entity_idx on corecheck.notifications (entity_id, kind);

create table corecheck.notification_rules (
  org_id uuid not null references corecheck.organisations (id),
  kind text not null,
  channels text[] not null
    check (cardinality(channels) >= 1
           and channels <@ array['in_app', 'email', 'push']::text[]),
  mandatory boolean not null default false,
  recipient_role_ids uuid[] not null default '{}',
  escalate_after_hours integer check (escalate_after_hours between 1 and 720),
  escalate_role_ids uuid[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (org_id, kind),
  foreign key (updated_by, org_id) references corecheck.users (id, org_id)
);

create table corecheck.notification_preferences (
  org_id uuid not null,
  user_id uuid not null,
  kind text not null,
  channel text not null check (channel in ('in_app', 'email', 'push')),
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, channel),
  foreign key (user_id, org_id) references corecheck.users (id, org_id)
);

create table corecheck.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  notification_id uuid not null,
  user_id uuid not null,
  channel text not null check (channel in ('in_app', 'email', 'push')),
  status text not null
    check (status in ('queued', 'sent', 'failed', 'skipped', 'cancelled')),
  detail text,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  provider_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  foreign key (notification_id, org_id) references corecheck.notifications (id, org_id),
  foreign key (user_id, org_id) references corecheck.users (id, org_id)
);
create index notification_deliveries_queue_idx
  on corecheck.notification_deliveries (next_attempt_at) where status = 'queued';
create index notification_deliveries_created_idx
  on corecheck.notification_deliveries (org_id, created_at desc);
create index notification_deliveries_notification_idx
  on corecheck.notification_deliveries (notification_id);

create table corecheck.device_push_tokens (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  user_id uuid not null,
  session_id uuid not null references corecheck.user_sessions (id),
  platform text not null check (platform in ('ios', 'android')),
  token text not null check (length(token) between 20 and 4096),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  foreign key (user_id, org_id) references corecheck.users (id, org_id)
);
-- A device token belongs to one signed-in session at a time, platform-wide.
create unique index device_push_tokens_token_key on corecheck.device_push_tokens (token);
create index device_push_tokens_user_idx on corecheck.device_push_tokens (user_id);

alter table corecheck.defect_evidence add column client_id text
  check (client_id is null or length(client_id) between 8 and 64);
create unique index defect_evidence_client_id_key
  on corecheck.defect_evidence (defect_id, client_id) where client_id is not null;

do $$
declare
  t text;
begin
  foreach t in array array[
    'notification_rules', 'notification_preferences', 'notification_deliveries',
    'device_push_tokens'
  ] loop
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

grant select, insert, update on
  corecheck.notification_rules, corecheck.notification_deliveries
  to corecheck_app;
grant select, insert, update, delete on
  corecheck.notification_preferences, corecheck.device_push_tokens
  to corecheck_app;
`;

const DOWN = /* sql */ `
drop index corecheck.defect_evidence_client_id_key;
alter table corecheck.defect_evidence drop column client_id;
drop table corecheck.device_push_tokens;
drop table corecheck.notification_deliveries;
drop table corecheck.notification_preferences;
drop table corecheck.notification_rules;
drop index corecheck.notifications_entity_idx;
drop index corecheck.notifications_waiting_idx;
drop index corecheck.notifications_event_idx;
alter table corecheck.notifications
  drop constraint notifications_site_fkey,
  drop constraint notifications_id_org_key,
  drop column escalated_at,
  drop column escalated,
  drop column show_in_app,
  drop column site_id,
  drop column event_id,
  drop column urgency,
  drop column action;
`;

export class NotificationDelivery1762100000000 implements MigrationInterface {
  name = 'NotificationDelivery1762100000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(UP);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(DOWN);
  }
}
