# CoreCheck — Implementation, Technical Design & Requirements (ITDR)

> Client ka agreed document; har milestone ka scope aur acceptance yahi hai. Source: https://docs.google.com/document/d/14Varn3tC_obicsqTLTp2PzXo-t0XbfYuj7g5pkp_554/edit (copy 2026-12-09). FRD: [CoreCheck-FRD-v1.0.docx](CoreCheck-FRD-v1.0.docx), source https://docs.google.com/document/d/191RB16XXwfUpr6i-Xsoez-wlxtofCqkl/edit

## Document Purpose

This document defines the agreed implementation scope, platform coverage, technology stack, indicative timeframe, milestone pricing, and acceptance approach for CoreCheck. It is based on the client's revised milestone requirements.

## Project Overview

CoreCheck is a plant and equipment inspection and compliance management platform covering:

- Responsive Web Application
- iOS Mobile Application
- Android Mobile Application
- Internal CoreCheck Admin Portal

## Technology Stack

**Web Application**

- Next.js
- TypeScript
- Vite
- Tailwind CSS
- TanStack Query
- React Hook Form

**Mobile Applications**

- React Native
- TypeScript

**Backend and Database**

- Supabase
- PostgreSQL
- Supabase Auth, Storage, and Realtime
- Row Level Security (RLS)

**Deployment and Delivery**

- Vercel for the web application
- Supabase Cloud for backend and database
- iOS TestFlight release candidate
- Android APK release candidate
- Source-code repository and CI/CD pipeline
- Development, staging, and production environments

## Milestone Plan

### Milestone 1 — Architecture and Platform Foundation

Timeframe: Weeks 1–2

Price: USD 800

Platforms: Web Application, Internal Admin Portal, Backend

**Scope**

- Technical architecture and database/tenant-isolation design
- Supabase RLS and server-side permission design
- Offline synchronisation proof of concept
- Development, staging, and production environments
- Source-code repository and CI/CD setup
- Multi-customer organisation isolation
- Internal CoreCheck Admin portal
- Organisation creation and first Organisation Admin
- Seat limits, account dates, sites, locations, teams, and disciplines
- Standard and custom roles, permissions, and record-scope enforcement
- Generated username and PIN authentication
- Temporary PIN change, PIN reset, account lockout, and single-device sessions
- Authentication and security audit events
- Initial Figma design system and approved core user flows

**Acceptance Criteria**

- CoreCheck staff can create an isolated customer organisation.
- The first Organisation Admin can sign in and change the temporary PIN.
- Customer organisations cannot access one another's data.
- Server-side permissions and authorised site scopes are enforced.
- Seat limits prevent unauthorized user activation.
- Internal staff cannot access customer operational records.
- The offline-sync proof of concept demonstrates technical viability.
- Architecture, schema, and security documentation are delivered.

### Milestone 2 — Plant Reception and Compliance

Timeframe: Weeks 3–4

Price: USD 800

Platforms: Web Application, Backend

**Scope**

- Plant register, types, categories, and owned/hired plant
- Owner and hire company records
- Plant locations, areas, disciplines, and custom fields
- Unique System Asset ID; non-unique Plant Number and Serial Number
- QR code generation and plant profile/history
- Pending Reception plant creation and reception-check assignment
- Operative reception drafts, submission, correction, and approval
- Approved/Online and Restricted/Offline outcomes
- Quarantined, Not in Use, and Off-hired classifications
- Plant archival and restoration
- Document and certificate types, uploads, and verification
- Mandatory documents by plant type
- Expiry rules and compliance statuses
- Automatic restriction for missing or expired mandatory documents
- Configurable meter-reading types
- Plant import with preview, validation, duplicate warnings, corrections, and error report

**Acceptance Criteria**

- Operatives can create and submit a Pending Reception plant.
- Plant lifecycle follows the approved Functional Requirements Document (FRD).
- Duplicate System Asset IDs are blocked.
- Plant Number and Serial Number show warnings but are not treated as unique.
- Missing or expired mandatory documents prevent approval.
- Successful reception can place eligible plant Online; configured failures can place plant Offline.
- Plant workflow actions are auditable.
- Plant import supports preview, validation, corrections, and an error report.

### Milestone 3 — Templates, Scheduling and Inspections

Timeframe: Weeks 5–7

Price: USD 800

Platforms: Web Application, iOS, Android, Backend

**Scope**

- Draft, Published, and Archived templates
- Immutable published template versions and new-version workflow
- Question types, mandatory questions, comments, photos, files, and measurements
- Meter-reading questions, defect triggers, severity, offline/restriction triggers
- Approval requirements and separation-of-duties configuration
- Check-template import as Draft
- Daily, weekly, monthly, quarterly, annual, and custom schedules
- Separate schedule start dates and schedule assignment rules
- Check assignment/reassignment, individual rescheduling, due and overdue checks
- Pause schedules while plant is Offline and resume after return to service
- Responsive web and mobile check execution
- QR code scanning
- Draft inspection saving and evidence capture
- Multiple contributors, question-level attribution, and real-time collaboration
- First-valid-submission-wins behaviour
- Review, approval, rejection, and return for correction

**Acceptance Criteria**

- Only Admin can configure templates and recurring schedules.
- Published templates cannot be retrospectively changed.
- Started/completed checks retain their original template version.
- Recurring schedules generate correct checks and due dates.
- Managers and Supervisors can manage generated work without changing recurring rules.
- Multiple users can contribute while preserving attribution.
- Mandatory questions and evidence prevent incomplete submission.
- Later submissions cannot overwrite an earlier accepted submission.
- The agreed inspection journey works on web, iOS, and Android.

### Milestone 4 — Defects, Mobile Offline and Notifications

Timeframe: Weeks 8–10

Price: USD 800

Platforms: Web Application, iOS, Android, Backend

**Scope**

- Template-triggered defect creation
- Minor, Major, and Critical severity
- Open, In Progress, and Closed statuses
- Assignment, corrective work, repair notes, and evidence
- Mandatory defect-verification checks and configurable approval
- Separation of duties, including default separation for Major and Critical defects
- Audited override, defect closure, and reopening
- Plant restriction and Return-to-Service workflow
- Schedule restart after return to service
- Mobile local database and authorised-data download
- Offline checks and defect work
- Queued evidence uploads and automatic synchronisation
- Visible sync status, failed-sync recovery, and conflict resolution
- Access-revocation handling and local-data protection
- First-submission-wins enforcement
- Email, in-app, and native push notifications
- Mandatory notification rules, preferences, and delivery history

**Acceptance Criteria**

- Defects are created only when the relevant template trigger is enabled.
- A defect cannot close before mandatory verification.
- Separation-of-duties rules prevent users from approving their own verification where enabled.
- Closing a defect does not automatically return plant to service.
- Original failures remain visible after override or closure.
- Inspections can be completed offline and synchronised later.
- Later offline submissions cannot overwrite an earlier accepted submission.
- Revoked access is enforced when the device reconnects.
- Failed evidence uploads can be retried without losing the inspection.
- Required email, in-app, and push notifications are delivered.

### Milestone 5 — Reporting, Hardening and Production Release

Timeframe: Weeks 11–12

Price: USD 800

Platforms: Web Application, iOS, Android, Internal Admin Portal, Backend

**Scope**

- Role-sensitive dashboards and interactive dashboard cards
- Dashboard-to-register drill-downs
- Approved fixed report catalogue and combined filters
- Excel, CSV, and PDF exports
- User, plant, and template imports with validation/correction workflows
- Audit-history views, immutable audit controls, and configurable retention
- Cold storage and retrieval
- Organisation expiry/read-only access and suspension/lockout
- Storage and usage visibility
- Accessibility and performance reviews
- Tenant-isolation security testing
- Upload and file-security controls
- Backup and recovery testing
- Monitoring, error logging, and full regression testing
- Product-owner user acceptance testing (UAT)
- App Store and Google Play release candidates
- Production deployment
- Technical and user documentation
- Source-code and infrastructure handover
- Post-release defect warranty commencement

**Acceptance Criteria**

- Dashboard figures match underlying filtered records.
- Reports enforce permissions and site scope.
- Required reports export correctly to Excel, CSV, and PDF.
- Imports follow approved validation rules.
- Expired organisations receive read-only access and suspended organisations cannot sign in.
- Audit records cannot be modified or deleted through the applications.
- Main reception, inspection, defect, and return-to-service journeys pass on web, iOS, and Android.
- No unresolved Critical or High-severity defects remain at release sign-off.
- Production deployment and handover are complete.
- The client controls repositories, cloud services, app-store accounts, and production credentials.

## Project Summary

Total timeframe: 12 weeks

Total milestone price: USD 4,000

- Milestone 1: USD 800 | Weeks 1–2
- Milestone 2: USD 800 | Weeks 3–4
- Milestone 3: USD 800 | Weeks 5–7
- Milestone 4: USD 800 | Weeks 8–10
- Milestone 5: USD 800 | Weeks 11–12

## Platform Coverage Summary

- Responsive Web Application: Milestones 1–5
- Internal CoreCheck Admin Portal: Milestones 1 and 5, with related organisation administration as required
- iOS Application: Milestones 3–5
- Android Application: Milestones 3–5
- Backend, database, tenant isolation, authentication, and security: Milestones 1–5

## Assumptions and Scope Control

- The above timeframe and prices are a proposed allocation of the original 12-week, USD 4,000 project budget across the client's revised five milestones.
- Milestone scope and acceptance tests are based on the client's revised requirements. Final implementation details will follow the approved FRD, architecture, and Figma flows.
- Any material feature, platform, integration, or acceptance requirement not described in this document should be reviewed and agreed in writing before implementation.
- Milestone approval is based on completion of the listed scope and acceptance criteria.
- Third-party subscription fees, app-store fees, and other external service charges are excluded unless separately agreed.
- The post-release warranty period and exact response terms should be agreed in writing before production release.
