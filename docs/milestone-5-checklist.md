# Milestone 5 — Reporting, Hardening aur Production Release: live checklist

Har kaam mukammal hone par yahan `[x]` lagta hai. `🔄` = abhi chal raha hai.
Scope: [ITDR](ITDR.md) Milestone 5 (Weeks 11–12; Web, iOS, Android, Internal Admin Portal, Backend). Tafseel [FRD](CoreCheck-FRD-v1.0.docx) sections 5.2, 6, 18, 19, 20, 22, 23, 24, 25, 28 se.

**Abhi (2026-12-31):** Code ka kaam Phase 1 se 6 mukammal. Baqi wo hai jo accounts, asli phones, client ya production mangta hai: Phase 7 aur Phase 6 ke khule items. `[x]` wale items pichle milestones mein ban chuke hain.

> `[x]` = code mein maujood. M5 acceptance mein yeh bhi dobara test honge. `(kuch bana)` = hissa maujood hai, baqi kami sath likhi hai.

---

## Faisle (tay, 2026-12-29)

App chala kar aur code dekh kar recommended option chuna. Client kuch aur chahe to sirf wo line badlegi.

| Baat | Faisla | Wajah |
| --- | --- | --- |
| Reports ka dhancha | Ek report engine, 16 definitions (columns, filters, query); alag alag 16 screens nahi | Scope, filters aur export ek hi jagah test honge |
| Report scope | Wahi scope jo lists aur dashboard mein hai; team/discipline filter bhi | Card, list aur report ka number hamesha ek |
| Export limits | Excel/CSV 20,000 rows, PDF 2,000; zyada par "filter lagayein" ka message, chup chaap kaatna nahi | Render free server ki 512MB memory (50,000 rows par 430MB lagti thi); adhoora export ghalat fehmi paida karta hai |
| Dashboard | Ek hi page, role ke hisab se tarteeb aur cards; 5 alag dashboards nahi | Maujooda cards ke numbers sahi hain |
| User import | Plant import wala flow; ek file mein 500 rows; temporary PINs commit ke baad sirf ek dafa dikhen/download hon | PIN hash hota hai, dobara nahi dikh sakta (SEC-002) |
| Retention | Default 2 saal, Admin 1 se 10 saal rakh sake | AUD-005 |
| Cold storage mein kya | Mukammal/void checks, closed Defects, purane document versions, archived plant. Khula kaam, chalti plant aur us ka valid document kabhi nahi | Rozana ka kaam na toote |
| Cold storage kaise | Record par `cold_stored_at`; lists aur reports se bahar, alag Cold storage screen par. Files usi private bucket mein, sirf cold permission se | Data move karne se history aur links tootne ka khatra |
| Delete | Khud kuch delete nahi hota; audit entries hamesha rehti hain | AUD-004/006 |
| Upload security | Type, signature aur size check + metadata hatana (bana hua) + JavaScript/launch wali PDF reject. Antivirus service nahi | NFR-007 "scanned or validated" ki ijazat deta hai; exception design doc mein |
| Error monitoring | Sentry, `SENTRY_DSN` se on; na ho to band. PIN, naam, email nahi jate | Design doc section 8 |
| Hosting | Maujooda Render + Supabase + Brevo + Firebase | Lag chuke hain |
| Plant types khali | Khali = sab plant types par | Maujooda behaviour |
| Defect reopen | Sirf Manager/Admin | Appendix C |
| Warranty | 30 din ki tajweez, release note mein | ITDR: likhit mein tay hona hai |

**FRD/ITDR se tay (poochhne ki zaroorat nahi):**

- [x] Sirf fixed reports; custom report builder nahi (RPT-001)
- [x] Scheduled report emails MVP se bahar (RPT-007, FRD 27.1)
- [x] Plant import sirf naye records banata hai; merge/update nahi (IPL-001/007)
- [x] Support staff ka customer workspace access MVP se bahar (IAD-011, FRD 27.2)
- [x] Reports dekhna aur export: Supervisor, Manager, Admin (Appendix C)

---

## Phase 0 — Zameen saaf karna (sab se pehle)

- [x] `milestone5` branch
- [x] Dependency security updates: `next` 16.5.3, NestJS 12.8, `multer` 2.5, `body-parser` 2.4, `axios` 1.23, `cross-spawn` 7.1.2, `ws`, `joi`, `follow-redirects`. `npm audit` (production): critical 1 → 0, high 17 → 10, moderate 7 → 3
- [x] Bachi hui 13 warnings (`exceljs`, React Native Firebase, `react-native-svg` ke andar) app ke istemal mein nahi aatin; wajah design doc section 9 mein. npm ka hal purane major version par jana hai, wo nahi kiya
- [x] Local `.env` local database par (`npm run db:local -w @corecheck/api`); remote wali settings `apps/api/.env.remote` mein (git se bahar), chalane ke liye `ENV_FILE=.env.remote`
- [x] CI workflow (`.github/workflows/ci.yml`): lint, typecheck, unit, integration (2 hisse), build, critical audit
- [x] Integration tests fail hone par bhi exit code 0 dete thay (embedded-postgres ka exit hook); theek kiya, warna CI jhoota pass dikhata
- [ ] GitHub par CI ka pehla run dekhna (push ke baad)

## Phase 1 — Reports aur exports (FRD 18)

**Banawat:** `packages/shared` mein report catalogue + filter schema · API `reports` module: `GET /reports`, `GET /reports/:key`, `GET /reports/:key/export?format=xlsx|csv|pdf` · web `/reports` (catalogue) aur `/reports/[key]` (filters, table, export). `DataTable`, `FilterPanel`, `csvCell` aur maujooda list queries dobara istemal.

Abhi `/reports` page placeholder hai. Permissions `reports.view` / `reports.export` maujood hain.

**Buniyad**

- [x] Report catalogue page: sirf ijazat wali reports
- [x] Reports API: permission + site scope server par (RPT-002); bina permission direct URL par access denied (RPT-AC-03)
- [ ] Team / discipline scope reports par (RPT-002) — abhi scope lists aur dashboard jaisa hai: user ki sites
- [x] Combinable filters (RPT-003), har report par us ke kaam wale: date range, site, area, plant, type, category, make/model, owner, ownership, plant status, template, check status, result, assignee, discipline, Defect status/severity, document type/status, reception status, completed by, Asset ID, Plant Number, Serial
- [x] Report row se asli record kholna (RPT-004)
- [x] Ek export service: Excel, CSV aur PDF (RPT-005)
- [x] Har export par report ka naam, filters, waqt aur user (RPT-006); export audit mein
- [x] Bari report par row limit ka saaf message (Excel/CSV 20,000, PDF 2,000). Purana list export ab bhi 5,000 par rukta hai

**16 standard reports (FRD 18.1)**

- [x] Plant Register
- [x] Plant Reception Report
- [x] Check History
- [x] Due Checks
- [x] Overdue Checks
- [x] Check Compliance
- [x] Completed Checks
- [x] Failed Checks
- [x] Defect Register
- [x] Open Defects
- [x] Closed Defects
- [x] Plant Status Report
- [x] Document and Certificate Register
- [x] Expiring Documents
- [x] Missing Documents
- [x] Plant Maintenance and Check History

**Pehle se bana**

- [x] Checks aur Defects list ka CSV export, screen wale filters aur scope ke sath (LST-004)
- [x] Plant Register ka Excel/CSV export; CSV injection se bachao
- [x] Ek check ka PDF export

## Phase 2 — Dashboard (FRD 6)

- [x] Due today / this week / this month, overdue, recently completed checks (DSH-003/004/005)
- [x] Open Defects severity ke hisab se, Critical icon ke sath (DSH-006, DSH-AC-04)
- [x] Online / Restricted totals (DSH-002)
- [x] Awaiting review, failed aur Defect raise karne wale checks (DSH-009)
- [x] Cards se filter lagi hui list khulti hai (DSH-011); site scope aur org time zone (DSH-AC-02/03)
- [x] DSH-001 — pending, awaiting approval aur incomplete mandatory information wale plant
- [x] DSH-007 — Missing (kitne plant par), expired aur expiring alag alag
- [x] DSH-008 — status changes mein Quarantined / Not in Use / Off-hired bhi likha aata hai
- [x] DSH-010 — possible duplicates aur missing information
- [x] Role ke hisab se dashboard (6.2): Operative/Technician ka apna kaam pehle; Supervisor, Manager aur Admin ko sites/teams/disciplines ka check workload; notification delivery ki nakamiyan
- [x] DSH-AC-01 ka automated test (`dashboard.int-spec.ts`): har card = list ka total, 5 roles aur custom Viewer (pehle 2026-12-29 ko demo data par haath se: 5 roles × 18 cards, 90/90 barabar)
- [x] "Recently completed checks" ka Result column ab scroll ke baghair nazar aata hai
- [x] Kaam ke cards upar; role/sites/seats cards chhote, Manage shortcuts neeche
- [x] DSH-012: (kuch bana) har card ki list par filter nazar aata hai aur hata sakte hain; har card par badalne/hatane ka browser test baqi; ab har card ka browser test bhi (`e2e/tests/milestone-5.spec.ts`)

## Phase 3 — Imports (FRD 19)

- [x] Plant import: template, preview, in-app correction, valid rows commit, report, duplicates (`imports.int-spec.ts`)
- [x] Check template import: sirf Draft banta hai (`template-imports.int-spec.ts`)
- [x] **User import** (IUS-001 to IUS-004, `user-imports.int-spec.ts`):
  - [x] Excel/CSV template: role, sites, teams, disciplines ki allowed values (IMP-002)
  - [x] Preview, app mein correction, valid rows commit, error report (IMP-003 to IMP-006)
  - [x] Username + temporary PIN khud bane aur admin ko ek dafa milen (IUS-002)
  - [x] Ghalat ya bina ijazat role/site/team/discipline par row reject (IUS-003)
  - [x] Manager privileged role na de sake (IUS-004)
  - [x] Seat limit se zyada active users na banen (IAD-005)
- [x] IMP-007 jaanch: importer, waqt, file, row outcomes aur bane hue record IDs teeno imports mein (row par `plant_id` / `template_id` / `user_id`)

## Phase 4 — Audit, retention aur cold storage (FRD 20)

- [x] Audit entries badli ya delete nahi ho saktin, database trigger se (AUD-004, `audit.int-spec.ts`)
- [x] Before/after values ke sath audit (AUD-002)
- [x] Admin ke liye audit page: search, category, date
- [x] Manager ke liye **operational audit**, apni sites ke andar (Appendix C); security events alag, sirf Admin (`audit-operational.int-spec.ts`)
- [x] AUD-003 jaanch: har zaroori event audit hota hai. Ek kami mili aur theek hui: doosre shakhs ki der se aayi submission ka inkaar ab audit hota hai
- [x] Audit history ka export: Excel/CSV, 20,000 entries tak, khud export bhi audit hota hai
- [x] Retention setting (Manage › Data retention): default 2 saal, 1–10, badlao audit ho (AUD-005); badalne se pehle dikhata hai kitne records move honge (`cold-storage.int-spec.ts`)
- [x] Migration: `organisations.retention_years`, aur checks, defects, document versions, plants par `cold_stored_at` + index
- [x] Cold storage job: rozana, organisation by organisation, `ScheduleSweepService` jaisa lock; dobara chalne par nuqsan nahi; delete kabhi nahi (AUD-006)
- [x] Attachments aur evidence parent record ke sath (AUD-008); contributors aur history qaim (AUD-AC-02)
- [x] Manager/Admin: cold record dhoondna, wapas lana, export, scope ke andar (AUD-007); wapas laya record 90 din istemal mein rehta hai
- [x] "Record moved to cold storage" ka saaf message (FRD 24.1)
- [x] Archived organisation par uski retention policy (IAD-009)

## Phase 5 — Organisation access aur usage (FRD 23)

- [x] Expired organisation read-only, dekh aur export kar sakti hai (IAD-007, `platform.int-spec.ts`)
- [x] Suspended organisation sign in nahi kar sakti, chalte sessions band (IAD-008)
- [x] Seat limit aur expiry ki notifications (M4)
- [x] Internal portal mein user, plant aur storage usage (IAD-004)
- [x] Expired org mein naye M5 screens jaanch: reports/export chalein, import/retention band (`milestone-5-access.int-spec.ts`)
- [ ] Expired aur suspended journey: web Chrome mein theek; asli phone par baqi

## Phase 6 — Security aur hardening (FRD 24, 25, 28)

- [x] Upload: size limit, file signature check, photos se metadata/GPS hatana
- [x] Tenant isolation tests: API + RLS (M1–M4)
- [x] Tenant isolation naye hisson par: reports, exports, user import, cold storage (NFR-001, REL-003) — `milestone-5-access.int-spec.ts`, 16 reports aur unke exports samet
- [x] JavaScript/launch action wali PDF reject + test; design doc section 9 update (SEC-005, NFR-007) (`pdf-check.spec.ts`)
- [x] Accessibility review: keyboard, labels, focus, rang ke baghair status (NFR-006) — automated scan + manual — axe scan 26 screens par saaf (`accessibility.spec.ts`), rang aur header theek kiye; keyboard Checks page par dekha. Screen reader aur mobile app nahi dekhi
- [x] Performance: p95 < 500 ms reads, < 1 s writes; reports bare data par; zaroori indexes — 50,000 checks par reads 303 ms, writes 31 ms (local); Render par naapna baqi
- [ ] Error monitoring (Sentry): code chaaron apps mein tayyar, web se bhejna test kiya; Sentry account aur DSN baqi ([operations](operations.md))
- [ ] Uptime alert `/health` par
- [ ] Backup se restore: local copy par mashq 34 second, `verify-database.ts` bana; asli Supabase par mashq baqi (target RPO 24 h, RTO 4 h)
- [ ] Release se pehle `npm audit` dobara (2026-12-31: critical 0; 10 high, sab ki wajah likhi hai): koi Critical/High bina wajah baqi na ho
- [ ] API ka thanda start: 2026-12-29 ko pehli request 68 second mein aayi, jagne ke baad 0.8. Release se pehle Render par always-on instance

## Phase 7 — Testing, UAT aur release

- [ ] M4 ke baqi items band ([Milestone 4 checklist](milestone-4-checklist.md))
- [x] Browser tests: reports, dashboard drill-down, user import, retention
- [x] Full regression (2026-12-31): API 270 + 72, shared 40, mobile 23, browser 9 tests pass; asli phone alag item hai
- [ ] Reception → inspection → Defect → return to service (REL-004): web pass; iOS aur Android baqi
- [x] Exports asli records se milana (REL-005) — reports ke tests; CSV browser se bhi
- [ ] UAT client ke sath; koi Critical/High bug baqi nahi
- [ ] FRD se farq: list tayyar ([frd-differences](frd-differences.md)), client ki manzoori baqi (REL-007)
- [ ] App Store aur Google Play release candidates (listing, screenshots, privacy forms)
- [ ] Production deploy + migrations + smoke test
- [x] Design doc: Milestone 5 design + acceptance evidence (section 21, 22)
- [x] User guide (Admin, Manager, Operative) aur technical docs ([user-guide](user-guide.md), [operations](operations.md))
- [ ] Handover: repo, Render, Supabase, Brevo, Firebase, Apple, Google aur domain client ke control mein; purani keys rotate
- [ ] Warranty shuru hone ki tareekh likhit mein

---

## Acceptance criteria (ITDR Milestone 5)

- [x] Dashboard ke figures filtered records se milte hain
- [x] Reports permissions aur site scope lagati hain
- [x] Zaroori reports Excel, CSV aur PDF mein sahi export hoti hain
- [x] Imports approved validation rules par chalte hain (plant, templates, users)
- [x] Expired organisations read-only, suspended sign in nahi kar saktin (`platform.int-spec.ts`)
- [x] Audit records applications se badle ya delete nahi ho sakte (`audit.int-spec.ts`)
- [ ] Reception, inspection, Defect aur return-to-service journeys web, iOS aur Android par pass
- [ ] Release par koi Critical/High Defect baqi nahi
- [ ] Production deployment aur handover mukammal
- [ ] Repositories, cloud services, app-store accounts aur production credentials client ke control mein

---

## Tarteeb

| # | Kaam | Mukammal kab |
| --- | --- | --- |
| 1 | Phase 0 | Tests pass, audit mein wajah ke baghair Critical/High nahi |
| 2 | Report engine + 3 reports (Plant Register, Check History, Defect Register), teeno formats | Filters, scope aur export ke integration tests pass |
| 3 | Baqi 13 reports | Har report ka test: rows = asli records |
| 4 | Dashboard ki kami | Card = list automated test, har role |
| 5 | User import | IUS-001 to 004 aur seat limit tests |
| 6 | Operational audit + export | Manager sirf apni sites ke events dekhe |
| 7 | Retention + cold storage | Purana record cold ho, mile, wapas aaye; kuch delete na ho |
| 8 | Phase 5 aur 6 hardening | Security, accessibility, performance aur restore ke nateeje likhe hon |
| 9 | Phase 7: regression, UAT, stores, production, handover | ITDR acceptance ke saare `[x]` |

Reports pehle kyunke sab se bara hissa hai aur operational audit ka export aur cold storage ka export usi engine par banenge.

---

## Progress log

- 2026-12-29: Plan ITDR M5 aur FRD se bana, maujooda code se mila kar.
- 2026-12-29: App local temporary database par 5 roles se dekhi; faisle, banawat aur tarteeb likhi. Phase 0 mila (npm audit).
- 2026-12-29: Phase 0: dependency updates, CI, local database, test exit code. API 286, mobile 23, shared 36 tests pass; web aur admin build pass.
- 2026-12-31: Retention, cold storage, PDF check, error reporting, accessibility, speed, browser tests, guides aur handover doc. Baqi: UAT, stores, production, accounts.
- 2026-12-31: Cross-check. Kami mili aur bani: Manage > Organisation page (NAV-003); MFA band hone par staff ka sign-in audit aur "Last sign-in" mein nahi aata tha. UI: tables, buttons, read-only forms, phone ka Manage menu, 404 page, dashboard loading/error, login ki tasveer ab CoreCheck ki.
