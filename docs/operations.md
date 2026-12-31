# Operations and handover

For whoever runs CoreCheck in production. Environments and variables:
[environments.md](environments.md). Design: [technical-design.md](technical-design.md).

## Before the first production release

- [ ] Render: a paid, always-on instance for the API. On the free plan the
      first request after a quiet spell took 68 seconds (29 December 2026).
- [ ] Supabase: Pro plan, for daily backups kept 7 days.
- [ ] Brevo: sender domain with SPF and DKIM. Firebase: the Apple APNs key.
- [ ] Error monitoring and uptime alert (below).
- [ ] New `PIN_PEPPER` and `MFA_ENCRYPTION_KEY`, used nowhere else and stored in
      the client's password manager. Losing either locks every user out.
- [ ] A restore drill on the real Supabase project (below).

Release: merge into `main`. The API applies database migrations as it starts.
Then check `/health`, sign in to the web app and the admin portal, open a
report, export it, upload a document and submit a check from a phone.

**Going back.** Redeploy the previous version in Render. Milestone 5's database
changes only add to the schema, so the previous version runs on it.

## Monitoring

**Uptime.** Point any uptime service at `<API>/health`, every 5 minutes, with an
alert to at least two people.

**Errors (Sentry).** Create a project in an EU region and set its DSN:

| App | Where |
| --- | --- |
| API | `SENTRY_DSN` on Render |
| Web, Admin | `NEXT_PUBLIC_SENTRY_DSN`, then rebuild |
| Mobile | `sentryDsn` in `apps/mobile/app.json`, then rebuild |

Empty means nothing is sent. In Sentry turn on **Prevent Storing of IP
Addresses**. Reports hold the kind of error, a message with emails, quoted
values and numbers removed, and the code location; never a user or a request.
An error shown to a user has a reference: search the Render log for it.

**Daily work.** The API itself raises scheduled checks, sends notifications and
moves old records to cold storage. It must keep running for these to happen.

## Backup and restore

Targets: lose at most 24 hours of work (RPO), be running again in 4 hours (RTO).

1. Stop the API in Render, so nobody works on data about to be replaced.
2. Supabase > Database > Backups: restore the wanted day, preferably into a new
   project so the damaged one can still be examined.
3. Put the new connection details in a file and check it:
   `ENV_FILE=.env.restored npx tsx scripts/verify-database.ts` in `apps/api`.
   It checks migrations, tenant isolation, database roles and the audit
   protection, and prints totals and the time of the latest activity.
4. Set `DATABASE_URL` in Render, start the API, and do the release checks above.
5. Tell users the time after which work must be entered again.

Uploaded files are in Supabase Storage, which **database backups do not
include**. Decide with the client whether to copy the `corecheck-files` bucket
elsewhere on a schedule; today nothing does.

**Rehearsal, 31 December 2026.** A copy of a 200 MB database (50,000 checks,
70,000 audit entries) was put in place, verified and serving the API in 34
seconds on a development PC. This proves the checks and the last steps, not
Supabase's own restore, which must be rehearsed on the real project.

## Handover to the client

| Account | Hand over | Then change |
| --- | --- | --- |
| Git repository | Ownership | Remove former members |
| Render | Workspace ownership | API keys |
| Supabase | Organisation ownership | Database password, service key |
| Brevo | Account ownership | API key, webhook secret |
| Firebase | Project ownership | Service account key |
| Apple Developer, Google Play | Account holder | Upload and signing keys kept by the client |
| Domain and DNS | Registrar account | |
| CoreCheck admin portal | A client owner with MFA | Disable the developer's accounts |

Do not change `PIN_PEPPER` or `MFA_ENCRYPTION_KEY` at handover: every PIN and
authenticator would stop working. Pass them on securely instead.
