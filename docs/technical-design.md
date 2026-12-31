# CoreCheck — Technical Design (Milestones 1–3)

Covers the decisions FRD §25.1 requires before build approval, the NFR-004
targets, and how each Milestone 1 acceptance criterion is evidenced.

## 1. Architecture

| Part                                 | Technology                                                       | Hosting                          |
| ------------------------------------ | ---------------------------------------------------------------- | -------------------------------- |
| API (`apps/api`)                     | NestJS 12, TypeORM 1.x, Node 24                                  | Render (web service)             |
| Database                             | PostgreSQL 17 with row-level security                            | Supabase                         |
| Files                                | Local disk in M1 PoC; Supabase Storage (private buckets) from M2 | Supabase                         |
| Customer web (`apps/web`)            | Next.js 16, Mantine 9, Redux Toolkit Query                       | Vercel                           |
| Internal admin portal (`apps/admin`) | Next.js 16, Mantine 9                                            | Vercel (separate project/domain) |
| Mobile (`apps/mobile`)               | React Native 0.88 (bare CLI), SQLite (op-sqlite)                 | App Store / Google Play          |
| Shared rules (`packages/shared`)     | Permissions, statuses, zod validation, API types                 | —                                |

Browsers call `/api/*` on their own origin; Next rewrites it to the API, so
session cookies are first-party, `httpOnly`, `SameSite=Strict` (no CSRF), and
the API needs no CORS.

Environments: **development** (local Postgres via `npm run db:local`),
**staging** and **production** (one Supabase project, one Render service and
two Vercel projects each). Migrations run with `npm run db:migrate:prod`
before each API deploy.

## 2. Tenant isolation (TEN-001..004, NFR-001)

Three database privilege levels:

1. **Customer requests** run in one transaction as role `corecheck_app` with
   `corecheck.org_id` / `corecheck.user_id` set. Every customer table has an
   RLS policy `org_id = current_org_id()`; child rows reference parents by
   `(id, org_id)` composite keys, so cross-organisation links are impossible.
2. **Internal staff** run as `corecheck_platform`, which has no privileges on
   customer tables at all (IAD-011, IAD-AC-04). Staff see only organisations,
   user counts and Organisation Admin identities through two narrow
   `SECURITY DEFINER` functions.
3. **System** (table owner) is used only for sign-in, session checks and
   provisioning.

Tested by `test/tenant-isolation.int-spec.ts` (API and raw-SQL RLS probes).

## 3. Permissions and scope (FRD 3.2, 4, Appendix C)

- 64 permission codes = Appendix C rows + organisation settings; the five
  standard roles are seeded per organisation and locked; Admins build custom
  roles (e.g. read-only Viewer) from the same catalogue.
- Effective access = permission **and** record scope (sites, teams,
  disciplines). Managers act only on non-privileged users inside their sites;
  Supervisors see their teams; Admin is organisation-wide.
- Permissions and scope are read from the database on every request, so
  changes apply immediately (ROL-AC-03, MOB-AC-03).

## 4. Authentication, PINs and sessions (FRD 16)

| Rule          | Decision                                                                                                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Username      | first + last name + 2–3 digits, unique platform-wide                                                                                                                               |
| PIN           | 6 digits; weak patterns (111111, 123456, 121212…) refused                                                                                                                          |
| PIN storage   | HMAC-SHA256 with server pepper, then scrypt (N=2^15, r=8) + salt                                                                                                                   |
| Temporary PIN | random, shown once, valid 7 days, must be replaced before any access                                                                                                               |
| Lockout       | 5 consecutive failures → Locked; only an authorised reset/unlock lifts it                                                                                                          |
| Sessions      | opaque 256-bit tokens, SHA-256 stored; one live session per user (DB unique index); new sign-in ends the old one                                                                   |
| Timeouts      | web 30 min idle / 12 h max; mobile 30 days; staff 30 min / 8 h                                                                                                                     |
| Staff         | email + password (≥12 chars), lockout after 5 failures; TOTP MFA available behind `STAFF_MFA_REQUIRED` (off by default — not required by the FRD or ITDR; confirm with the client) |
| Rate limit    | 10 sign-in attempts / minute / IP, plus account lockout                                                                                                                            |
| Org state     | Suspended/Archived → no sign-in, sessions ended; before start date → no sign-in; after expiry → read-only                                                                          |

Every sign-in, failure, lockout, PIN change, reset, role/scope change and
provisioning action is written to `audit_events`, which a trigger makes
immutable for every role including the owner (AUD-004).

## 5. Seat limits (IAD-005)

Enforced by a database trigger: Active and Locked users hold seats; an
advisory lock serialises concurrent activations (tested with 5 parallel
requests for 1 seat).

## 6. Offline synchronisation proof of concept (FRD 21)

- Device keeps an outbox of mutations with device-generated ids and device
  timestamps in SQLite; work survives restarts and sign-outs.
- Sync order: photos → queued answers/submissions → snapshot pull.
- Server: replays answered from a stored result (idempotent); newest answer
  by device time wins; submission is a conditional `open → submitted`
  update, so the **first valid submission wins** and later ones get a clear
  message naming who submitted (MOB-006/007).
- Pull returns only checks in current scope; the device deletes everything
  else (revoked access, MOB-AC-03).
- Photos: type checked by magic bytes; EXIF/GPS, IPTC, XMP and comments
  stripped server-side; picker requests no metadata (EVD-004).
- Evidence: `test/poc-sync.int-spec.ts` (7 tests) and mobile `model.test.ts`.
- Milestone 4 hardening: section 18.

## 7. Measurable targets (NFR-004)

| Area         | Target                                                                         |
| ------------ | ------------------------------------------------------------------------------ |
| Availability | 99.5 % monthly                                                                 |
| API latency  | p95 < 500 ms reads, < 1 s writes                                               |
| Sync         | queued work synced ≤ 60 s after connectivity returns (excluding large uploads) |
| Uploads      | photos ≤ 10 MB (devices send ≤ 1600 px JPEG)                                   |
| Backup       | Supabase daily backups, 7 days (Pro); RPO 24 h, RTO 4 h                        |
| Monitoring   | Render/Vercel logs, request id on every error, health check `/health`          |

## 8. Providers (FRD 26)

Email: Brevo. Push: Firebase Cloud Messaging, which reaches iOS through
APNs. Both are the client's accounts (ITDR); until they are set the API uses
log drivers (section 18). Storage:
Supabase Storage. Error monitoring: Sentry, through a small sender of our own
(`packages/shared/src/error-reporting.ts`) instead of its SDK, which collects
requests, addresses and form values unless told not to. On when a DSN is set.

## 9. Documented security exceptions (SEC-005)

- No antivirus service scans uploads. Files are type-validated, photos lose
  their metadata, and a PDF with a script or launch action is refused
  (`common/pdf-check.ts`), also when it hides in a compressed object stream. An
  encrypted PDF's streams cannot be read, so only its open part is checked.
- Local mobile database: encrypted with SQLCipher since Milestone 4
  (section 18); a development build without SQLCipher says so on its Sync
  screen.
- IP rate limit trusts `X-Forwarded-For` behind the proxy; account lockout
  is the primary brute-force control.
- Dependency advisories left open (reviewed 2026-12-31; the only fix npm
  offers is an old major version). None is reachable from CoreCheck code:
  - `unzipper`, `uuid` (through `exceljs`): `unzipper` is loaded only for the
    streaming workbook reader, which is not used, and `uuid` is called
    without the affected buffer argument.
  - `@grpc/grpc-js` (through React Native Firebase > `firebase` >
    Firestore): the app uses only native messaging, not Firestore.
  - `domutils`, `css-what`, `css-select` (through `react-native-svg`): used
    only for CSS in SVG files; the app draws fixed icon paths.
  Recheck before release and whenever those packages publish an update.

## 10. Milestone 1 acceptance evidence

| ITDR acceptance criterion                                       | Evidence                                                       |
| --------------------------------------------------------------- | -------------------------------------------------------------- |
| Staff create an isolated customer organisation                  | `platform.int-spec.ts`, browser test `e2e/milestone-1.spec.ts` |
| First Organisation Admin signs in and changes the temporary PIN | `auth.int-spec.ts`, browser test                               |
| Organisations cannot access one another's data                  | `tenant-isolation.int-spec.ts` (API + RLS)                     |
| Server-side permissions and site scope enforced                 | `access-control.int-spec.ts` (14 tests)                        |
| Seat limits prevent unauthorised activation                     | `seats.int-spec.ts` incl. concurrency                          |
| Internal staff cannot access customer records                   | `tenant-isolation.int-spec.ts`, `platform.int-spec.ts`         |
| Offline-sync PoC demonstrates viability                         | `poc-sync.int-spec.ts`, mobile app, `model.test.ts`            |
| Architecture, schema and security documentation                 | this document + migration `1760500000000-initial-schema.ts`    |

Run everything: `npm run check` (lint, typecheck, unit + integration tests,
build) and `npm run test:e2e` (browser journey; needs built apps).

## 11. Milestone 1 scope items not closed in code

| ITDR scope / FRD item                                    | Status                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Initial Figma design system and approved core user flows | The client Figma covers the sign-in screens, PIN entry, toasts and the header Quick actions; these are built to it. The other screens follow the CoreStock pattern in code (`packages/ui`: theme, tables, filter panel, forms, status badges, loader). Figma frames for those flows and client sign-off are still open. |
| Development, staging and production environments         | Development (local) and production (Render + Supabase) are running. Staging deploys from the `staging` branch to its own Supabase project and Render services; see `docs/environments.md`.                                                                                                                              |
| Seat-limit and expiry notifications (IAD-005, IAD-006)   | Shown in the app: Managers/Admins see "all seats in use" and an expiry warning 30 days ahead; the event is audited. Email delivery comes with the notifications milestone (Brevo).                                                                                                                                      |
| Plant usage in the internal portal (IAD-004)             | Closed in Milestone 2: the portal shows a plant total per organisation, a count only (`organisation_plant_counts()`).                                                                                                                                                                                                   |
| Web hosting on Vercel                                    | Needs a Vercel Pro team (the repository belongs to a private GitHub organisation); Render can host the two Next.js apps instead.                                                                                                                                                                                        |

## 12. Milestone 2 design (FRD 7, 9, 12, 14, 19)

- **Configuration and register.** Plant types, categories, companies, custom
  fields, meter types and document types are tenant tables under the usual
  `tenant_isolation` policy. System Asset IDs are unique per organisation;
  Plant and Serial Numbers only warn.
- **Lifecycle.** Status is one value (Pending Reception, Awaiting Approval,
  Approved/Online, Restricted/Offline). Restriction reasons sit beside it and
  archiving is a timestamp, so restoring returns the earlier status. Every
  change is audited against the plant, which feeds its History tab.
- **Documents.** Each upload is a version; earlier files and verification
  history are kept. Status is worked out by database views from the current
  version and today's date in the organisation's time zone, never stored.
  Files are read only through the API after a scope check.
- **Compliance.** A missing, expired or rejected mandatory document blocks
  approval and restricts approved plant, on change and on an hourly sweep. An
  override needs a reason and a review date.
- **Reception.** Published template versions are frozen in the database. A
  check pins the version it was assigned, and each submission is copied with
  its answers, evidence and who gave them.
- **Meters.** Corrections sit beside the reading, keeping the original value,
  reason, person and time.
- **Import.** An upload is stored as rows and creates nothing. Rows are checked
  against configuration and the register, corrected in the app without
  re-uploading, and created through the same path as a manual plant. New
  records only; existing plant is never merged. A possible duplicate lists
  every matching plant, and the row can be confirmed or left out in favour of
  the existing plant.
- **Required details.** Admin can make Plant Number, Serial Number, make or
  model mandatory (`plant_settings`). They may still be added after
  registration, but a missing one, or a missing required custom field, stops
  automatic approval and is shown to the reviewer.

## 13. Milestone 2 acceptance evidence

| ITDR acceptance criterion                                         | Evidence                                                              |
| ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| Operative creates Pending Reception plant and submits reception   | `reception.int-spec.ts`                                               |
| Plant lifecycle follows the FRD                                   | `plants.int-spec.ts`, `reception.int-spec.ts`                         |
| Duplicate System Asset ID blocked                                 | `plants.int-spec.ts`, `imports.int-spec.ts`                           |
| Plant Number and Serial Number only warn                          | `plants.int-spec.ts`, `imports.int-spec.ts`                           |
| Missing or expired mandatory document prevents approval           | `documents.int-spec.ts`, `reception.int-spec.ts`, browser test        |
| Successful reception goes Online; configured failure goes Offline | `reception.int-spec.ts`, browser test `e2e/tests/milestone-2.spec.ts` |
| Plant workflow actions audited                                    | `meters.int-spec.ts`, `reception.int-spec.ts`, browser test (History) |
| Import preview, validation, corrections and error report          | `imports.int-spec.ts`                                                 |
| Plant data and files isolated between organisations               | `plant-isolation.int-spec.ts`, `documents.int-spec.ts`                |

## 14. Milestone 2 items open

| Item               | Status                                                                                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Staging sign-off   | Not yet deployed. Needs `STORAGE_DRIVER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `WEB_APP_URL` on Render, then `db:migrate`; see `docs/environments.md`. |
| Checks and Defects | Closed in Milestone 3 (sections 15–17): the Checks and Defects tabs are live, and a reception answer with a defect trigger raises a Defect.                                 |

## 15. Milestone 3 design (FRD 10, 11, 12, 13)

Migration `1761700000000-checks-and-defects.ts`.

- **Templates.** Purposes: reception, operational, technical, maintenance,
  Defect verification. A version also holds who and what it applies to
  (plant types, categories, disciplines, teams, users; empty means no limit),
  the separation-of-duties rule, whether corrective action or repair
  evidence is mandatory, and a suggested recurrence. Questions gain single
  selection (choices and failing choices) and conditional follow-ups that
  may only follow an earlier question; a follow-up not asked is never
  mandatory and cannot fail. Versions saved before Milestone 3 read the same
  (`normaliseQuestion`). Duplicate makes a new Draft. Publishing can move
  checks of earlier versions that nobody has started or answered onto the new
  version; anything started keeps its version.
- **Schedules.** One schedule per plant and template, daily to annual or a
  custom interval, from its own start date. A schedule keeps one check
  waiting at a time (unique index); the next is due one interval after the
  completion date (or the last due date on a fixed cycle). Weekly work opens
  on the Monday of its week, monthly and longer on the first of the month, in
  the organisation's time zone. The trigger `plant_schedules_follow_status`
  pauses schedules and withdraws unstarted generated checks (kept as
  cancelled, audited) when plant leaves service, and resumes them one
  interval after the return-to-service date, whichever code path changed the
  status. `corecheck.schedule_interval` and `checks/recurrence.ts` calculate
  intervals the same way (tested against each other). `ScheduleSweepService`
  runs every `SCHEDULE_SWEEP_MINUTES` (default 15) per organisation under
  row-level security: generate, make Due, notify Overdue once.
- **Checks.** Statuses: Scheduled, Due, In Progress, Submitted/Awaiting
  Review, Returned, Completed, Rejected, Cancelled; Overdue is worked out from
  the due date, never stored. Answers are saved per question, so several
  people can work at once; every change is kept in `check_answer_changes`
  (append-only), with the reason when made after submission. Submission
  locks the row first: the first valid submission wins and later ones get
  `ALREADY_SUBMITTED`. Each submission is copied with its answers and
  evidence. On submission a failed offline trigger restricts the plant and a
  defect trigger raises a Defect; meter questions are recorded when the check
  completes. Approval follows the schedule (SCH-011) or, for assigned checks,
  the template. The web check screen saves only what the user changed and
  refreshes every 10 seconds while the check is open.
- **Defects.** Raised only by `DefectRaiser` from a recorded failed answer
  (check or reception), at most once per answer. Open → In Progress →
  Closed, reopen by Manager/Admin. Closing needs the Defect's verification
  check completed (approved where the template requires approval) and the
  mandatory corrective work. Separation of duties: nobody who answered,
  changed, added evidence to or submitted the verification may approve it;
  with no one else able to, Managers and Admins are notified and the Defect
  waits. An authorised override records its reason. A Defect whose question
  also took plant Offline blocks return to service until closed, unless a
  holder of `defects.override_restriction` overrides with a reason. Closing
  never returns plant to service.
- **Template import (FRD 19.4).** Migration
  `1761800000000-template-imports.ts`. One spreadsheet row per question;
  rows with the same Template Name make one template, template-wide columns
  taken from its first row. Every row is checked as a question (type,
  mandatory, evidence, triggers, follow-up) and against the plant types,
  disciplines and meter types it names; existing template names are refused.
  Rows are corrected in the app and the whole file re-checked; a template is
  created only when all its rows are ready, through the same path as one made
  by hand, always as a Draft (ITM-001). Error report as CSV.
- **Dashboard (FRD 6).** `GET /dashboard`: plant awaiting reception or
  approval and Online/Offline, checks due today/this week/this month,
  overdue, awaiting review, failed and Defect-raising checks in the last 7
  days, open Defects by severity, plant with mandatory documents not valid,
  expired and expiring documents, recently completed checks (plant, type,
  completed by, time, result) and recent plant status changes. Each count
  uses the same conditions as the list it opens, and the lists read those
  filters from the address so they can be changed or cleared there.
- **List exports (LST-004).** Checks and Defects lists export as CSV from
  the same query, filters and scope (`reports.export`), audited.
- **Mobile inspections (FRD 12, FRD 21).** The native app replaces the
  Milestone 1 proof of concept. It downloads, through `GET /mobile/checks`,
  every check the user can work on (assigned to them, their team or
  discipline) in full, plus any it already holds that they may still work on,
  e.g. opened from a QR code; a check the server no longer sends is removed
  from the device (MOB-AC-03). All question types, conditional follow-ups,
  comments and photos are answered on the device and saved locally first;
  submission is checked against the same rules the API uses
  (`evaluateAnswers`, now in the shared package). An outbox sends work in
  order when a connection exists: answers carry the device time they were
  given (the newer of two answers to one question stands, a future time is
  never recorded), photos carry the device's id so a resend is stored once,
  and a refused submission (`ALREADY_SUBMITTED`, a returned check, removed
  access) is shown to the user and its queued work dropped (MOB-006/007).
  Scanning a plant's QR code (`react-native-camera-kit`; the code can also
  be typed) resolves the plant through `GET /plants/qr/:token`, which keeps
  the scope check, and lists its due and overdue checks. Migration
  `1761900000000-check-evidence-client-id.ts`. Encryption of the device
  database and background sync remain Milestone 4 hardening.
- **Notifications.** In-app only (`notifications` table, header bell):
  check due/assigned, overdue, returned, awaiting review, Defect raised,
  assigned and closed, verification awaiting approval, no separate approver. Email and
  push come with the notifications milestone.

## 16. Milestone 3 acceptance evidence

| FRD acceptance criterion                                               | Evidence                                                                 |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| A Draft template cannot generate a production check (TMP-AC-01)        | `checks.int-spec.ts`                                                     |
| Published versions stay reproducible (TMP-AC-02)                       | `checks.int-spec.ts`, `reception.int-spec.ts`                            |
| A new version never changes a started check (TMP-AC-03)                | `checks.int-spec.ts`                                                     |
| A defect trigger raises a Defect only on its trigger answer (TMP-AC-04) | `checks.int-spec.ts`, browser test `e2e/tests/milestone-3.spec.ts`      |
| Recurring rules generate at the right interval and date (SCH-AC-01)    | `checks.int-spec.ts`, `recurrence.spec.ts`                               |
| Offline plant pauses schedules, history kept (SCH-AC-02)               | `checks.int-spec.ts`                                                     |
| Return to service resumes from that date (SCH-AC-03)                   | `checks.int-spec.ts`                                                     |
| A Supervisor reschedules one check, rule unchanged (SCH-AC-04)         | `checks.int-spec.ts`                                                     |
| Mandatory unanswered question blocks submission (CHK-AC-01)            | `checks.int-spec.ts`, browser test                                       |
| Two contributors keep attribution (CHK-AC-02)                          | `checks.int-spec.ts`                                                     |
| A second submission cannot overwrite the first (CHK-AC-03)             | `checks.int-spec.ts`                                                     |
| Editing a submitted check keeps the original and reason (CHK-AC-04)    | `checks.int-spec.ts`                                                     |
| Failed answer without trigger raises no Defect (DEF-AC-01)             | `checks.int-spec.ts`                                                     |
| No closure before verification (DEF-AC-02)                             | `checks.int-spec.ts`, browser test                                       |
| No approving your own verification under separation (DEF-AC-03)       | `checks.int-spec.ts`, browser test                                       |
| Closing does not return plant to service (DEF-AC-04)                   | `checks.int-spec.ts`, browser test                                       |
| Overrides keep the failure and the overriding user (DEF-AC-05)         | `checks.int-spec.ts`, browser test                                       |
| Check, schedule and Defect data isolated between organisations         | `checks-isolation.int-spec.ts`                                           |
| Template import: preview, correction, Drafts only (ITM-001..003)       | `template-imports.int-spec.ts`, browser test                             |
| Dashboard counts equal their lists, scoped, in the org time zone (DSH-AC-01..03) | `checks.int-spec.ts`, `checks-isolation.int-spec.ts`, browser test |
| List exports use the list's filters and scope (LST-004)                | `checks.int-spec.ts`                                                     |
| Mobile: checks downloaded for the user, kept while workable, removed when access ends (MOB-003, MOB-AC-03) | `mobile-checks.int-spec.ts` |
| Mobile: offline answers keep device time; newer answer stands (MOB-005) | `mobile-checks.int-spec.ts` |
| Mobile: evidence stays with its question; a resend is kept once (MOB-AC-02) | `mobile-checks.int-spec.ts` |
| Mobile: a later conflicting submission is refused with a clear message (MOB-AC-04) | `mobile-checks.int-spec.ts`, mobile `model.test.ts` |
| Mobile: QR scan finds the plant and its checks within scope (PLT-AC-04) | `mobile-checks.int-spec.ts`, mobile `model.test.ts` |

## 17. Milestone 3 items open

| Item                         | Status                                                                                                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mobile hardening (M4)        | Done in Milestone 4 (section 18). |
| Email and push notifications | Done in Milestone 4 (section 18); live sending needs the client's Brevo and Firebase accounts.                                                                                         |
| Staging sign-off             | Run `db:migrate` on staging; set `SCHEDULE_SWEEP_MINUTES` if 15 minutes is not wanted.                                                                                                  |
| Reports (FRD 18)             | The standard reports (Check History, Defect Register and the others) are not built; the Reports page is a placeholder. The Checks and Defects lists export as CSV with their filters. Confirm the reports milestone. |
| Interpretations to confirm   | Appendix B lists applicable plant types as required: an empty list is read as "all plant types". DFW-011 lets Supervisors reopen Defects but Appendix C does not: Appendix C is followed (Manager and Admin). Collaboration refreshes every 10 seconds rather than live push (CHK-003). |

## 18. Milestone 4 design (FRD 13, 17, 21)

### Notifications (FRD 17)

- **One event, one row per recipient.** `notify()` runs in the transaction of
  the change that causes it: it writes a `notifications` row per recipient
  (kind, title, body, required action, urgency, link, site) and a
  `notification_deliveries` row per channel. A rolled-back change sends
  nothing. In-app rows are delivered at once; email and push rows are queued.
- **Rules (NTF-003).** `notification_rules` holds, per organisation and
  trigger: channels, mandatory, extra recipient roles (within the record's
  site) and escalation (hours, roles). No row means every channel, optional.
  Admins edit them on Manage › Notifications (`notifications.configure`);
  changes are audited.
- **Preferences (NTF-004).** `notification_preferences` (user × trigger ×
  channel) only turn off what is not mandatory; the server refuses the rest
  (`NOTIFICATION_MANDATORY`). Users choose on My profile › Notifications.
- **Sending (NTF-006).** `DeliverySweepService` runs every
  `NOTIFICATION_DELIVERY_SECONDS` under an advisory lock, one transaction per
  organisation, taking queued rows with `FOR UPDATE SKIP LOCKED`. Before each
  send it checks the recipient is still active and can still see the record's
  site; if not the row is cancelled with the reason. Failures retry after 1,
  5, 15 and 60 minutes and are marked failed after 5 attempts.
- **Bounces and complaints.** Brevo's transactional webhook posts to
  `POST /webhooks/brevo` (public, rate-limit exempt, authenticated by
  `BREVO_WEBHOOK_SECRET` as a bearer token or basic-auth password, compared
  in constant time). Hard bounces, invalid addresses, provider blocks and
  spam reports add the address to `email_suppressions` (platform-wide: a
  mailbox bounces whichever organisation writes to it) and mark the delivery
  with that provider message id `bounced`. The customer role cannot read the
  table; delivery asks `corecheck.email_suppression(address)` before each
  email and records a suppressed one as failed with the reason, while in-app
  and push carry on. Changing the user's address is the way back. Soft
  bounces are left to Brevo's own retries.
- **Escalation.** For overdue checks, checks awaiting review, Defects raised
  or assigned and verifications awaiting approval: once the rule's hours pass
  and the record is still waiting, the escalation roles who were not told are
  notified once, marked Escalated, with higher urgency; audited.
- **Content (NTF-005).** Title names the plant and record; body the event;
  the required action is separate; urgency follows Defect severity and
  overdue/restricted states. Emails (HTML and text) link to the record and to
  the user's preferences; push carries only title, body and the record link.
- **New triggers (NTF-002).** Plant status changed (to those who can return
  plant to service), document expiring within its warning period and
  expired, seat limit reached and organisation expiring (IAD-005/006, to
  those who manage users).
- **Current access (NTF-006, MOB-008).** The in-app list shows only
  notifications about sites the user can still see, so one sent before
  access was removed is not shown afterwards; queued email and push are
  re-checked before sending.
- **History (NTF-007).** Manage › Notification history lists every delivery
  with status, attempts and reason, for Managers and Admins
  (`audit.view_operational`) within their sites.
- **Providers.** `EmailSender` (Brevo transactional API) and `PushSender`
  (FCM HTTP v1 with a service-account JWT; tokens the provider reports
  invalid are deleted). The `log` drivers stand in until the client's
  accounts exist; in production they record the delivery as skipped.
- **Push tokens.** `device_push_tokens` ties a token to a mobile session:
  only live sessions are sent to, and sign-out deletes it. A token
  registered again moves to the new session, across organisations.

### Mobile offline (FRD 21)

- **Encrypted store (MOB-008).** The device database is SQLCipher
  (op-sqlite); a 256-bit key is made on the device on first use and kept in
  the Keychain / Android Keystore (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`). The
  unencrypted database of earlier versions is exported into the encrypted one
  with `sqlcipher_export`, unsynced work included, then deleted.
- **Local data lifetime.** Signing out first tries to sync; anything still
  unsent is named and the user confirms before it is deleted. The user's data
  is removed on sign-out, when another person signs in on the device, and
  when the server reports the account deactivated or the organisation closed.
  An expired or replaced session keeps the work for the same user.
- **Defect work offline.** `GET /mobile/defects` returns the user's open and
  in-progress Defects within scope plus those the device holds that the user
  may still work on; anything missing is removed from the device. Start,
  corrective work and repair photos are queued in order. Start keeps the
  device time and is idempotent; photos carry a device id so a resend is kept
  once; work carries its device time and the recorded time it was based on.
- **Conflicts (MOB-007).** Work someone else recorded after the device's
  base is refused with `WORK_CONFLICT` and theirs; the app shows both and the
  user keeps theirs or forces theirs out. The user's own newer edit is never
  replaced by an older one. For checks the newer answer stands and the device
  now tells the user whose answer was kept; the first submission wins.
- **Failure recovery.** Each failed item is handled alone: a photo the
  server will not take (or that fails three times on the server) is kept and
  marked, with Retry and Remove; a submission waits while any of its photos is
  still on the device; a submission found incomplete keeps its answers for
  the user to finish; only a final refusal (submitted first by someone else,
  no longer the user's) drops that record's queued work, and says so. When
  the organisation is read-only or suspended, a new PIN is required or the
  server is busy, nothing is dropped: the queue waits and the user is told.
- **Submitted record stays visible (MOB-007).** A check someone else
  submitted first, or any check the user cannot work on, opens read-only
  from the refusal message, the Sync screen or a plant.
- **Evidence (MOB-002, DFW-003).** The Defect screen shows the failed
  answer's photos and the repair photos (online), and says when the
  verification needs corrective action or repair evidence.
- **Sync status.** Home screens show online state, changes waiting and items
  needing attention; the Sync screen lists what is waiting by type and every
  problem with its actions.
- **When it syncs.** At sign-in, when the connection returns, when the app
  returns to the foreground, every 2 minutes while open, when a push arrives
  while open, and on "Sync now" / pull to refresh.
- **Push and alerts.** React Native Firebase registers the session's token
  (permission asked on iOS and Android 13+); a tap opens the check or Defect.
  The Alerts tab lists in-app notifications, kept for offline viewing.

## 19. Milestone 4 acceptance evidence

| ITDR acceptance criterion | Evidence |
| --- | --- |
| Defects raised only when the template trigger is on | `checks.int-spec.ts` (M3) |
| No closure before mandatory verification | `checks.int-spec.ts`, browser test (M3) |
| No approving your own verification under separation | `checks.int-spec.ts`, browser test (M3) |
| Closing a Defect does not return plant to service | `checks.int-spec.ts`, browser test (M3) |
| The original failure stays visible after override or closure | `checks.int-spec.ts`, browser test (M3) |
| Inspections completed offline sync later | `mobile-checks.int-spec.ts`, `mobile-defects.int-spec.ts`, mobile `sync.test.ts` |
| A later offline submission does not overwrite the first | `mobile-checks.int-spec.ts`, mobile `sync.test.ts` |
| Revoked access is enforced when the device reconnects | `mobile-checks.int-spec.ts`, `mobile-defects.int-spec.ts` (reassigned, closed, site removed), mobile `sync.test.ts`, `defects.test.ts` |
| Failed evidence uploads can be retried without losing the inspection | mobile `sync.test.ts` ("keeps the inspection when a photo is refused…") |
| Required email, in-app and push notifications are delivered | `notifications.int-spec.ts` (13 tests: channels, mandatory, preferences, scope re-check, retry and give-up, invalid tokens, escalation, history, new triggers) |

## 20. Milestone 4 items open

| Item | Status |
| --- | --- |
| Provider accounts | Brevo (sender domain with SPF/DKIM) and the Firebase project with the APNs key are the client's (ITDR). Until then email and push are recorded as not sent. Setup: `docs/environments.md`. |
| iOS build | Pods must be reinstalled on a Mac (`pod install`): React Native Firebase links static frameworks, and SQLCipher replaces SQLite. |
| Background sync while the app is closed | Not added: sync runs whenever the app is open or reopened (see "When it syncs"). OS background tasks can follow if the client wants them. |
| Staging sign-off | Run `db:migrate` on staging and set the notification variables. |

## 21. Milestone 5 design (FRD 6, 18, 19, 20)

### Reports

- **One engine, many definitions.** `packages/shared/src/reports.ts` lists each
  report (name, permission, filters); `apps/api/src/reports/report-queries.ts`
  holds its tables, columns and filter SQL. Permission, scope, paging, exports
  and audit are written once, in `ReportsService`. The web pages are built from
  the same definitions.
- **Scope (RPT-002)** is the lists' and dashboard's: the user's sites, unless
  the role sees the whole organisation. Opening a report needs `reports.view`
  and the permission for its records; exporting also needs `reports.export`.
- **Same records on screen and in the file (RPT-AC-02).** Both run the same
  query. A filter the report does not have is refused, never ignored.
- **Export limits.** Excel and CSV 20,000 rows, PDF 2,000. A longer report is
  refused with a message, never shortened. Measured on a development PC with
  Check History: at 50,000 rows the API process reached about 430 MB for Excel,
  too close to the 512 MB of the Render free plan; just under 20,000 rows it
  reached 277 MB. Excel and PDF rows are written in batches so other requests
  are not held up (longest wait during the 50,000-row export: 2.1 s before,
  0.1 s after). Not measured on Render, whose CPU is slower.
- **Audit.** Each export is recorded as `report.exported` with the report,
  format, filters and row count.
- **Same meanings as the lists and dashboard.** Due, Overdue, Failed, expiring
  and missing use the conditions the Checks list, Documents page and dashboard
  use; `reports-standard.int-spec.ts` compares the counts.
- **Check Compliance** counts checks per site and template. Its period is that
  of Check History (date submitted, or due when not submitted), so a row opens
  exactly the checks it counts. Completion rate = completed / (completed +
  awaiting review + rejected + overdue): scheduled, cancelled and not yet
  overdue checks are left out. Failure rate = failed / submitted.
- **Status and maintenance history** read the audit history, which cannot be
  changed, plus the plant's own registration date (imported plant has no audit
  entry of its own). Operational checks are left to Check History.
- **Volume.** On a development PC with 50,000 checks, 16,600 Defects and 70,000
  audit entries, p95 over 35 screens was 303 ms for reads and 31 ms for writes
  (targets 500 ms and 1 s). The slowest is the maintenance history, 524 ms at
  28,000 rows. Ten users at once: 676 ms. Not yet measured on Render.

### Dashboard (FRD 6)

- **Figures and links in one place.** `dashboardFigures()` in
  `packages/shared/src/dashboard.ts` gives each figure its value and list. The
  link's query is the list API's own, so `dashboard.int-spec.ts` follows every
  one as every role and compares totals (DSH-AC-01).
- **One page, ordered by permission (FRD 6.2).** Someone who performs checks
  but does not review them sees their own work first, and what they completed.
  Everyone else sees check workload by site, team and discipline. Custom roles
  fall on one side or the other by the same rule.
- **Workload** lists the ten busiest of each kind: the user's own teams and
  disciplines, or every one with work at their sites when they are in none.
- **Plant data.** Missing information, possible duplicates and missing
  documents are filters of the Plant Register (`plant-attention.ts`). A
  duplicate counts only against plant that is not archived, so archiving one
  settles it. Plant is not assigned to people, so "assigned plant" is the plant
  at the user's sites.

### User import (FRD 19.3)

- **Same flow as plant import**: template, preview, correction in the app,
  import of the ready rows, CSV report of the rest. At most 500 users a file.
  Email is an optional extra column beyond IUS-001.
- **Same rules as the Add User form.** Rows are created by
  `UsersService.create`, so role privilege, site scope and seats cannot differ
  from adding one user. As on that form, any active team or discipline may be
  assigned; only roles and sites are limited by who is importing.
- **Every change rechecks the whole file**, because leaving out or correcting
  one row can free an email or name for another. A name already in use warns and
  needs confirming; an email already in use rejects the row.
- **Temporary PINs** are only in the commit response (`no-store`). They are
  never saved with the import, so the page keeps them open until the user says
  they are saved. A lost PIN is replaced with Reset PIN.
- **Batches.** Hashing a PIN takes about 0.1 s by design, so one commit creates
  at most 20 users and returns how many remain; the page repeats it. If a batch
  fails, the PINs already received stay on screen.
- **Seats.** When none is free, active rows stay Ready with the reason, and
  Inactive rows still go in. The refusal is audited once per file.
- **Who sees an import.** Files name people, so a user limited to their own
  sites sees only the files they uploaded; organisation-wide roles see all.

### Audit history (FRD 20)

- **Two views, one page.** Operational: plant, documents, meters, reception,
  schedules, checks, Defects and report exports. Security: everything else.
  The category decides (`AUDIT_CATEGORIES`). An Admin reads both; a Manager only
  the operational view.
- **Scope.** For someone limited to sites, an entry shows when its record's
  plant is now at one of their sites, as with the plant's own history. Imports
  and exports span sites, so only the user's own are shown.
- **Once per event.** Work on a check, Defect or schedule is also written to
  its plant's history; the operational view leaves that copy out.
- **Export** is Excel or CSV up to 20,000 entries, needs `reports.export`, and
  is itself recorded. PDF is not offered: before and after values do not fit.
- **Refused submissions** (CHK-007) are recorded in a transaction of their own,
  because the refused request is rolled back.

### Retention and cold storage (FRD 20)

- **Marked, not moved.** A finished record past `organisations.retention_years`
  (default 2, 1 to 10) gets `cold_stored_at`. Nothing is copied or deleted, so
  answers, contributors, history and files stay attached (AUD-006, AUD-008).
- **What is finished** is defined once, in `retention/cold-sources.ts`:
  completed, rejected or cancelled checks with no open Defect, closed Defects,
  archived plant with no open work, and replaced document versions. Open work,
  plant in use and current documents never qualify.
- **Daily run** (`RETENTION_SWEEP_HOURS`, 0 is off), under a database lock, in
  batches of their own transactions, for every organisation including suspended
  and archived ones (IAD-009). Each batch is recorded in the audit history.
- **Out of everyday use.** Lists, dashboard and reports leave cold records out.
  Opening one by link gives 409 `RECORD_IN_COLD_STORAGE` with who can retrieve
  it (FRD 24.1); holders of `cold_storage.retrieve` can read it.
- **Read-only.** Database triggers refuse changes to a cold record, its answers
  and its evidence, whichever code path tries.
- **Retrieving** clears the mark within the user's site scope, brings a plant's
  current documents with it, and keeps the record in use for 90 days.
- Measured on 50,000 checks (local): lists and settings under 400 ms; a first
  run that moved 30,800 records took 30 s in the background.

### Accessibility (NFR-006)

`e2e/tests/accessibility.spec.ts` runs axe (WCAG 2.1 A and AA) on 26 screens.
The first run found weak text contrast, two mislabelled header buttons and
tables that could not be scrolled by keyboard; all are fixed in `packages/ui`.
Tab order and visible focus were checked by keyboard on the Checks page. Not
done: a screen-reader review, and the mobile app.

## 22. Milestone 5 acceptance evidence

| ITDR acceptance criterion | Evidence |
| --- | --- |
| Dashboard figures match the filtered records | `dashboard.int-spec.ts` (every figure, 6 roles); browser test |
| Reports enforce permissions and site scope | `reports.int-spec.ts`, `reports-standard.int-spec.ts`, `milestone-5-access.int-spec.ts` |
| Reports export correctly to Excel, CSV and PDF | `reports.int-spec.ts`, `reports-standard.int-spec.ts`; browser test (CSV) |
| Imports follow the approved validation rules | `imports.int-spec.ts`, `template-imports.int-spec.ts`, `user-imports.int-spec.ts`; browser tests. A 500-user file took 42 s |
| Expired organisations read-only, suspended cannot sign in | `platform.int-spec.ts`, `milestone-5-access.int-spec.ts`; checked in Chrome |
| Audit records cannot be changed or deleted by the apps | `audit.int-spec.ts` |
| Reception, inspection, Defect and return-to-service journeys | Web: browser tests for Milestones 2 and 3. **iOS and Android: open** |
| No Critical or High Defect open at release | **Open:** needs client testing (UAT) |
| Production deployment and handover | **Open:** [operations.md](operations.md) |
| Accounts and credentials under the client's control | **Open:** [operations.md](operations.md) |
