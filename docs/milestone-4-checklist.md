# Milestone 4 — Defects, Mobile Offline aur Notifications: live checklist

Har kaam mukammal hone par yahan `[x]` lagta hai. `🔄` = abhi chal raha hai.
Branch: `milestone4`. Scope: [ITDR](ITDR.md) Milestone 4 (Weeks 8–10; Web, iOS, Android, Backend). Tafseel [FRD](CoreCheck-FRD-v1.0.docx) sections 13, 17, 21 se.

**Abhi:** plan ITDR se milaya. Defects ka kaam M3 mein pehle hi ho chuka; asal baqi kaam mobile offline (Defects, encryption, retry/conflict) aur email + push notifications hai.

> M3 mein jo pehle de diya gaya (Defects, in-app notifications, dashboard, CSV export) customer ke mutabiq M4/M5 ka kaam hai — M4 acceptance mein yeh dobara test honge.

---

## Faisle baqi (client se)

- [ ] Brevo account + sender domain (SPF/DKIM) aur Firebase project + Apple APNs key client ke account par banenge — ITDR: client cloud services aur credentials control karta hai, third-party fees alag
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
- [ ] M4 ke Defect acceptance criteria ki evidence table design doc mein

## Phase 2 — Mobile offline (FRD 21)

Pehle se bana (M3):

- [x] Local database (op-sqlite) aur scope wale checks ka download (MOB-003)
- [x] Offline checks: jawab, comments, photos, device time (MOB-004/005)
- [x] Outbox + connection par automatic sync; photo dobara bhejne par ek hi baar (MOB-AC-02)
- [x] First-submission-wins aur saaf conflict message (MOB-006/007, MOB-AC-04)
- [x] Access hatne par agli sync par checks device se hat jate hain (MOB-AC-03)
- [x] Checks list par basic sync status ("x changes to sync", "Last synced")

Baqi:

- [ ] **Offline Defect work:** assigned Defects device par download; list + detail; In Progress, corrective work, repair notes, evidence photos offline; verification check device par bharna; sab outbox se sync
- [ ] API: `/mobile/defects` (scope ke mutabiq), Defect work par device time + clientId (idempotent), refusal (closed / reassigned / access gaya) ka saaf message
- [ ] **Failed-sync recovery:** har failed item (photo, jawab, submission) alag dikhe, "Retry" button, inspection kabhi na khoye (ITDR AC: failed evidence upload retry)
- [ ] **Sync status screen:** pending items, aakhri sync, failed items aur wajah, manual "Sync now"
- [ ] **Conflict resolution:** ek sawal par server par naya jawab aaya ho to user ko dono dikhana aur choice dena (abhi chupke se newer wins); submitted/returned check ka handling
- [ ] **Local-data protection:** SQLCipher (op-sqlite `sqlcipher`), key iOS Keychain / Android Keystore mein; purani unencrypted DB ka migration bina outbox khoye; key gum → data saaf + dobara sign-in
- [ ] Sign-out / access revoke / org suspend par local data aur photos device se saaf (unsynced kaam hone par warning)
- [ ] Background sync (iOS BGTask, Android WorkManager) + connectivity wapas aane par foran; target ≤ 60 s (NFR-004)
- [ ] Tests: mobile model (defect outbox, retry, conflict, wipe), API integration (`mobile-defects.int-spec.ts`), encryption check
- [ ] iOS (TestFlight) + Android (APK) build par poora offline journey: airplane mode → check + Defect work → online → sync

## Phase 3 — Notification engine (FRD 17)

- [x] In-app notifications + header bell (M3): check due/assigned, overdue, returned, awaiting review, Defect raised/assigned/closed, verification awaiting approval
- [ ] Naye triggers: plant status change, document approaching expiry, document expired (NTF-002)
- [ ] Database: org notification rules — har trigger ke channels, mandatory recipients, mandatory flag, escalation (NTF-003) — RLS
- [ ] Database: user preferences (trigger × channel), sirf non-mandatory par (NTF-004) — RLS
- [ ] Database: `notification_deliveries` (channel, status queued/sent/failed, attempts, provider id, error) — RLS
- [ ] `notify()` event ki transaction mein delivery rows likhe (rollback = kuch nahi jata); worker retry with backoff, `SKIP LOCKED`, do dafa nahi
- [ ] Escalation: e.g. overdue X ghante baad agle level ko
- [ ] Content: plant/record, event, urgency, zaroori action; unauthorised data nahi (NTF-005)
- [ ] Bhejne se pehle recipient ki current permission/scope dobara check (NTF-006)
- [ ] Web: Admin › Notification settings (triggers, recipients, channels, mandatory, escalation)
- [ ] Web: Profile › Notifications (optional preferences; mandatory locked)
- [ ] Web: Delivery history Manager/Admin ke liye, scope ke andar (NTF-007)
- [ ] Mobile: in-app notifications list (offline mein jama, connection par update)
- [ ] Tests: recipients scope mein, mandatory band nahi hoti, preferences, retry, tenant isolation

## Phase 4 — Email (Brevo)

- [ ] Brevo transactional client, API key secret, sender/reply-to config; dev/test mein fake driver
- [ ] HTML + plain-text templates (CoreCheck branding) har trigger ke liye, web app ka sahi link
- [ ] Seat-limit aur org expiry emails Managers/Admins ko (IAD-005/006, M1 se pending)
- [ ] Bounce/complaint webhook → address suppress
- [ ] Tests: fake outbox, recipients, link

## Phase 5 — Native push (FCM + APNs)

- [ ] Mobile: `@react-native-firebase/messaging`, permission (iOS, Android 13+), token register/refresh → `POST /mobile/devices`
- [ ] Sign-out / access khatam → token delete
- [ ] API: FCM HTTP v1; invalid token par delete
- [ ] Payload mein sirf title + record id; tap → sahi check / Defect screen (app band ho tab bhi)
- [ ] Push aane par background sync
- [ ] Tests: token lifecycle, revoke, payload, deep-link model

## Phase 6 — Testing aur delivery

- [ ] Tenant isolation tests mein naye tables (rules, preferences, deliveries, device tokens, mobile defect work)
- [ ] Browser test: overdue → email fake outbox → link se check; mandatory rule; delivery history
- [ ] Mobile: iOS + Android release candidate (version 1.4.0), offline + push journey
- [ ] Demo data: notification rules, preferences
- [ ] Design doc: Milestone 4 design + acceptance evidence; section 6/9 ke "M4" items band
- [ ] Lint, typecheck, saare tests pass
- [ ] Staging par deploy + `db:migrate` (M2/M3 se bhi pending) + Brevo/Firebase secrets (`docs/environments.md`)

---

## Acceptance criteria (ITDR Milestone 4)

- [x] Defects sirf tab bante hain jab template trigger on ho (M3: `checks.int-spec.ts`)
- [x] Mandatory verification se pehle Defect close nahi hota (M3)
- [x] Separation on ho to user apni verification approve nahi kar sakta (M3)
- [x] Defect close karne se plant khud return to service nahi hota (M3)
- [x] Override ya closure ke baad original failure nazar aata hai (M3)
- [ ] Inspections offline mukammal hokar baad mein sync hoti hain — checks ✅ (M3), Defect work baqi
- [x] Baad ki offline submission pehli accepted submission ko overwrite nahi karti (M3: `mobile-checks.int-spec.ts`)
- [ ] Device reconnect par revoked access enforce — checks ✅ (M3), Defects + local data wipe baqi
- [ ] Failed evidence upload inspection khoye baghair retry ho sakta hai
- [ ] Zaroori email, in-app aur push notifications deliver hoti hain

---

## Progress log

- Plan bana (pehle technical design se).
- ITDR (`docs/ITDR.md`) aur FRD (`docs/CoreCheck-FRD-v1.0.docx`) repo mein save kiye; plan ITDR M4 se milaya. Reports, production hardening aur store release M5 mein gaye.
