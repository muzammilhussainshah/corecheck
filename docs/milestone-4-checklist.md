# Milestone 4 — Defects, Mobile Offline aur Notifications: live checklist

Har kaam mukammal hone par yahan `[x]` lagta hai. `🔄` = abhi chal raha hai.
Branch: `milestone4`. Scope: [ITDR](ITDR.md) Milestone 4 (Weeks 8–10; Web, iOS, Android, Backend). Tafseel [FRD](CoreCheck-FRD-v1.0.docx) sections 13, 17, 21 se.

**Abhi:** M4 ka code mukammal: notification engine (in-app, email, push), mobile offline Defects, encryption, failed-sync recovery, conflicts. Brevo aur Firebase live hain, iOS build customer ko di ja chuki hai. Baqi: ek blocked email address, iOS/Android par poora offline + push journey, web Defect journey + notifications browser test, demo data, customer ki acceptance.

> M3 mein jo pehle de diya gaya (Defects, in-app notifications, dashboard, CSV export) customer ke mutabiq M4/M5 ka kaam hai — M4 acceptance mein yeh dobara test honge.

---

## Faisle baqi (client se)

- [x] Brevo aur Firebase lag gaye: live record mein dono ki asli message IDs hain (2026-12-29 ko dekha)
- [ ] Tasdeeq: Brevo sender domain par SPF/DKIM, Firebase mein Apple APNs key, aur accounts client ke naam par (ITDR)
- [ ] Brevo ne 2026-12-19 ko kam az kam ek address block kiya ("unsubscribed user"); us ke baad 4 emails nahi gayin. Asli user ho to Brevo ki list aur CoreCheck ki `email_suppressions` dono se hatana
- [ ] Interpretations: Appendix B plant types (khali = sab), DFW-011 Supervisor reopen (abhi Appendix C: sirf Manager/Admin)

**FRD/ITDR se tay (poochhne ki zaroorat nahi):**

- [x] Channels: email, in-app aur native push; SMS nahi (NTF-001, FRD 26)
- [x] Admin org ke triggers, mandatory recipients, channels aur escalation set kare; user sirf non-mandatory band kar sake (NTF-003/004, Appendix C)
- [x] Har event par notification; digest / scheduled report emails MVP se bahar (FRD 27.1)
- [x] Reports, exports, dashboards, imports, audit views, monitoring, backups, upload security, store release → **M5** (ITDR)

---

## Phase 1 — Defects aur return to service (M3 mein bana; M4 acceptance ke liye dobara jaanch)

- [x] Template-triggered Defect, Minor/Major/Critical, Open/In Progress/Closed
- [x] Assignment, corrective work, repair notes, evidence
- [x] Mandatory verification check + configurable approval
- [x] Separation of duties; Major/Critical par default ON
- [x] Audited override, closure, reopening
- [x] Plant restriction aur Return-to-Service; RTS ke baad schedule restart
- [ ] Customer ke M3 findings ke baad poora Defect journey web par dobara chalana (browser test `milestone-3.spec.ts` + manual)
- [x] M4 ke Defect acceptance criteria ki evidence table design doc mein (section 19)

## Phase 2 — Mobile offline (FRD 21)

Pehle se bana (M3):

- [x] Local database (op-sqlite) aur scope wale checks ka download (MOB-003)
- [x] Offline checks: jawab, comments, photos, device time (MOB-004/005)
- [x] Outbox + connection par automatic sync; photo dobara bhejne par ek hi baar (MOB-AC-02)
- [x] First-submission-wins aur saaf conflict message (MOB-006/007, MOB-AC-04)
- [x] Access hatne par agli sync par checks device se hat jate hain (MOB-AC-03)
- [x] Checks list par basic sync status ("x changes to sync", "Last synced")

Milestone 4 mein:

- [x] **Offline Defect work:** assigned Defects device par download; list + detail; In Progress, corrective work, repair notes, evidence photos offline; sab outbox se sync. Verification check shuru karna online (server check banata hai), phir device par bharna
- [x] API: `/mobile/defects` (scope ke mutabiq), start par device time + idempotent, work par device time + base time, photo par clientId (ek hi baar), refusal ka saaf message
- [x] **Failed-sync recovery:** failed photo alag mark (wajah ke sath), Retry/Remove; submission photo ka intezar karti hai; incomplete submission par jawab qaim; sirf final refusal par us record ka kaam hatta hai
- [x] **Sync status screen:** pending items type ke hisab se, aakhri sync, attention wale items aur unke actions, "Sync now"
- [x] **Conflict resolution:** Defect work par dono versions dikha kar choice (Keep mine / Keep theirs); check jawab par "newer answer kept" notice
- [x] **Local-data protection:** SQLCipher (op-sqlite `sqlcipher`), key Keychain / Keystore mein; purani unencrypted DB `sqlcipher_export` se migrate, unsynced kaam ke sath
- [x] Sign-out (unsynced warning ke baad), doosra user sign-in, account deactivate / org close par local data saaf
- [x] Automatic sync: sign-in, connection wapas, app foreground, har 2 minute (app khuli ho), push aane par — OS background task (app band) nahi; design doc section 20
- [x] Tests: mobile `sync.test.ts` (9), `defects.test.ts` (6); API `mobile-defects.int-spec.ts` (4)
- [ ] iOS (TestFlight) + Android (APK) build par poora offline journey: airplane mode → check + Defect work → online → sync

## Phase 3 — Notification engine (FRD 17)

- [x] In-app notifications + header bell (M3): check due/assigned, overdue, returned, awaiting review, Defect raised/assigned/closed, verification awaiting approval
- [x] Naye triggers: plant status change, document expiring / expired, seat limit, organisation expiry (NTF-002, IAD-005/006)
- [x] Database: `notification_rules` — channels, mandatory, recipient roles, escalation (NTF-003) — RLS
- [x] Database: `notification_preferences`, sirf non-mandatory par (NTF-004) — RLS
- [x] Database: `notification_deliveries` (channel, status, attempts, provider id, wajah) — RLS
- [x] `notify()` event ki transaction mein; worker retry with backoff (1/5/15/60 min, 5 attempts), `SKIP LOCKED`
- [x] Escalation: rule ke ghante guzarne par record ab bhi waiting ho to escalation roles ko ek dafa
- [x] Content: plant/record, event, urgency, zaroori action (NTF-005)
- [x] Bhejne se pehle recipient ki current permission/scope dobara check (NTF-006)
- [x] Web: Manage › Notifications (channels, mandatory, also tell, escalation)
- [x] Web: My profile › Notifications (mandatory locked); bell mein urgency, escalated, action + preferences link
- [x] Web: Manage › Notification history Manager/Admin ke liye, scope ke andar (NTF-007)
- [x] Mobile: Alerts tab (offline mein aakhri list)
- [x] Tests: `notifications.int-spec.ts` (13)

## Phase 4 — Email (Brevo)

- [x] Brevo transactional client, API key secret, sender/reply-to config; dev/test mein log driver
- [x] HTML + plain-text email har trigger ke liye, record aur preferences ka link
- [x] Seat-limit aur org expiry Managers/Admins ko (IAD-005/006)
- [x] Bounce/complaint webhook → address suppress (`POST /webhooks/brevo`, `BREVO_WEBHOOK_SECRET`)
- [x] Tests: log driver se recipients, content, retry

## Phase 5 — Native push (FCM + APNs)

- [x] Mobile: `@react-native-firebase/messaging`, permission (iOS, Android 13+), token register/refresh → `POST /mobile/devices`
- [x] Sign-out → token server se delete; device par naya token
- [x] API: FCM HTTP v1; invalid token par delete
- [x] Payload: title, body, record link; tap → check / Defect screen (app band ho tab bhi)
- [x] Push aane par sync (app khuli ho)
- [x] Android: `google-services.json` na ho to bhi build; "corecheck" notification channel. iOS: entitlement, background mode, `FirebaseApp.configure()` sirf plist hone par
- [x] Tests: token lifecycle (`notifications.int-spec.ts`)

## Phase 6 — Testing aur delivery

- [x] Tenant isolation: naye tables par RLS aur cross-org refusal (`notifications.int-spec.ts`, `mobile-defects.int-spec.ts`)
- [ ] Browser test: overdue → email fake outbox → link se check; mandatory rule; delivery history
- [x] Mobile: app version 1.4.1 (git); iOS build customer ko di gayi (user ne bataya)
- [ ] Dono builds par offline + push journey ki tasdeeq
- [ ] Demo data: notification rules, preferences
- [x] Design doc: Milestone 4 design + acceptance evidence (sections 18–20); section 6/9/17 ke "M4" items band
- [x] Lint, typecheck, saare unit/integration tests pass (2026-12-29: API 286, mobile 23, shared 36; mobile lint par 1 warning). Browser tests is mein shamil nahi
- [x] Hosted API par Brevo webhook secret set, aur database mein M4 ki notification tables maujood (2026-12-29)
- [ ] Hosted web/admin par aakhri version ki jaanch (M2/M3 ke staging items bhi)

---

## Acceptance criteria (ITDR Milestone 4)

- [x] Defects sirf tab bante hain jab template trigger on ho (M3: `checks.int-spec.ts`)
- [x] Mandatory verification se pehle Defect close nahi hota (M3)
- [x] Separation on ho to user apni verification approve nahi kar sakta (M3)
- [x] Defect close karne se plant khud return to service nahi hota (M3)
- [x] Override ya closure ke baad original failure nazar aata hai (M3)
- [x] Inspections offline mukammal hokar baad mein sync hoti hain (checks + Defect work)
- [x] Baad ki offline submission pehli accepted submission ko overwrite nahi karti (M3: `mobile-checks.int-spec.ts`)
- [x] Device reconnect par revoked access enforce (checks, Defects, local data wipe)
- [x] Failed evidence upload inspection khoye baghair retry ho sakta hai (mobile `sync.test.ts`)
- [x] Zaroori email, in-app aur push notifications deliver hoti hain (`notifications.int-spec.ts`; live: Brevo ne 6 emails aur Firebase ne 2 push accept kiye, 2026-12-29 tak)

---

## Progress log

- Plan bana (pehle technical design se).
- ITDR (`docs/ITDR.md`) aur FRD (`docs/CoreCheck-FRD-v1.0.docx`) repo mein save kiye; plan ITDR M4 se milaya. Reports, production hardening aur store release M5 mein gaye.
- M4 code: notification engine + Brevo/FCM, web settings/preferences/history, mobile offline Defects, SQLCipher, failed-sync recovery, conflicts, Alerts tab, push. API 285 tests, mobile 21 tests.
- Cross-check (ITDR + FRD 13/17/21): fixes — in-app list current access par (NTF-006/MOB-008); read-only/suspended org ya PIN change par mobile queue drop nahi hoti; submitted check mobile par read-only dekhna (MOB-007); Defect screen par failure aur repair photos + mandatory hints (MOB-002, DFW-003). API 285, mobile 22 tests.
- 2026-12-29: status update — Brevo/Firebase live record se tasdeeq, saare unit/integration tests pass. Agla: [Milestone 5](milestone-5-checklist.md).
