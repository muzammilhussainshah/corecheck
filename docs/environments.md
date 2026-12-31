# Environments

| Environment | Git branch | Database                     | API (Render)            | Web / Admin                                         |
| ----------- | ---------- | ---------------------------- | ----------------------- | --------------------------------------------------- |
| Development | any        | local (`npm run db:local`)   | `localhost:4000`        | `localhost:3100` / `:3200`                          |
| Staging     | `staging`  | Supabase `corecheck-staging` | `corecheck-api-staging` | `corecheck-web-staging` / `corecheck-admin-staging` |
| Production  | `main`     | Supabase `corecheck`         | `corecheck-api`         | `corecheck-web` / `corecheck-admin`                 |

Work moves one way: development → `staging` (client testing) → `main`
(production). Render deploys each branch automatically on push, and the API
runs pending database migrations on start, so a migration reaches staging
before it reaches production.

Each environment has its own database and its own secrets. `PIN_PEPPER` and
`MFA_ENCRYPTION_KEY` must differ between staging and production; changing
either later invalidates every PIN or authenticator in that environment.

## Render services

All services: Root Directory empty (repository root), runtime Node, Health
Check Path `/health` for the API.

**API**

- Build: `npm ci --include=dev && npx turbo run build --filter=@corecheck/api`
- Start: `npm run db:migrate:prod -w @corecheck/api && npm run start:prod -w @corecheck/api`
- Environment: `NODE_ENV=production`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`,
  `DATABASE_URL`, `DATABASE_SSL=verify`, `DATABASE_CA_CERT`, `PIN_PEPPER`,
  `MFA_ENCRYPTION_KEY`, and `WEB_APP_URL` = that environment's web app address
  (plant QR codes point at `<WEB_APP_URL>/q/<token>`), `STORAGE_DRIVER=supabase`,
  `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (Supabase > Project Settings >
  API; plant documents go to the private `corecheck-files` bucket, created on
  first upload). Optional: `SCHEDULE_SWEEP_MINUTES` (default 15) — how
  often scheduled checks are generated, made Due and flagged Overdue;
  `RETENTION_SWEEP_HOURS` (default 24) — how often old records move to cold
  storage; `SENTRY_DSN` — error monitoring ([operations.md](operations.md)). See
  `apps/api/.env.example` for the rest.
- Notifications (Milestone 4): `EMAIL_DRIVER=brevo`, `BREVO_API_KEY`,
  `EMAIL_FROM_ADDRESS` (a sender verified in Brevo, with SPF/DKIM on its
  domain), optional `EMAIL_FROM_NAME` (default CoreCheck) and
  `EMAIL_REPLY_TO`; `BREVO_WEBHOOK_SECRET` (a random string, at least 24
  characters) with a Brevo transactional webhook pointing at
  `<API>/webhooks/brevo`, events Hard bounce, Invalid email, Blocked and
  Marked as spam, authenticated with that secret as a bearer token;
  `PUSH_DRIVER=fcm` and `FCM_SERVICE_ACCOUNT` (the Firebase
  service-account JSON, raw or base64). Optional `NOTIFICATION_DELIVERY_SECONDS`
  (default 30, 0 turns the sender off) — how often queued email and push
  messages are sent, retried and escalated. Until the providers are set the
  drivers stay `log`: in-app notifications work, email and push are recorded
  in the delivery history as not sent, and the API logs a warning. The API refuses to
  start in production without Supabase storage: a Render disk is wiped on
  every deploy.

**Web** (customer app) and **Admin** (internal portal)

- Build: `npm ci --include=dev && npx turbo run build --filter=@corecheck/web`
  (or `@corecheck/admin`)
- Start: `cd apps/web && npx next start -p $PORT` (or `apps/admin`)
- Environment: `BACKEND_URL` = that environment's API URL, e.g.
  `https://corecheck-api-staging.onrender.com`. The browser calls `/api/*` on
  the web origin and Next forwards it there, so the API needs no CORS setup.

## Mobile push setup (Milestone 4)

Push needs the client's Firebase project (Firebase Cloud Messaging, which
also reaches iOS through APNs):

1. In Firebase add the Android app `com.corecheck.app` and the iOS app
   `com.corecheck.app`. Put `google-services.json` in `apps/mobile/android/app/`
   and `GoogleService-Info.plist` in `apps/mobile/ios/CoreCheck/` (added to the
   CoreCheck target in Xcode). Neither file is committed.
2. Upload the Apple APNs authentication key (.p8) in Firebase > Project
   settings > Cloud Messaging.
3. Create a service account key (Firebase > Project settings > Service
   accounts) and set it as the API's `FCM_SERVICE_ACCOUNT` with `PUSH_DRIVER=fcm`.
4. iOS: `cd apps/mobile/ios && pod install` (pods are linked as static
   frameworks for React Native Firebase); the app has the Push Notifications
   entitlement and the remote-notification background mode.

A build without the two Firebase files still builds and runs, with push off.

## Running a command against staging from a laptop

Put the staging values in `apps/api/.env.staging` (ignored by git), then:

```sh
cd apps/api
# First staff owner for the staging admin portal
ENV_FILE=.env.staging npm run staff:create -- --email you@example.com --name "Your Name"
# Demo organisation and users (refused for any remote database unless named)
ENV_FILE=.env.staging DEMO_SEED_TARGET=postgres.<ref>@<host> npm run seed:demo
```

`seed:demo` refuses a remote database unless `DEMO_SEED_TARGET` names it, so a
`.env` that points at production cannot be seeded by mistake.

## Releasing

1. Merge or push the change to `staging`; wait for Render to deploy.
2. Test on the staging web and admin URLs.
3. Merge `staging` into `main`; Render deploys production.
4. Fixes found in production go to `staging` first, then `main`, so the two
   branches never drift apart.
