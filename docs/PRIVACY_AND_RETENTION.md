# Privacy Operations, Data Retention, and Subprocessor Governance (#63)

**Policy Version:** `2026-11-20`
**Effective Date:** `20 November 2026`
**Public Notices:** `/privacy` (`apps/web/src/app/(auth)/privacy/page.tsx`), `/terms` (`apps/web/src/app/(auth)/terms/page.tsx`)

This document defines Talora's internal privacy operations, retention schedule, user-rights workflow, deployed processor inventory, consent versioning policy, and pre-rollout signoff requirements. It stays aligned with [`PRODUCT.md`](../PRODUCT.md) and [`DESIGN.md`](../DESIGN.md).

---

## 1. Plain-Language Privacy & Visibility Rules

1. **Separate verification facts**: Phone SMS verification, primary/personal email verification, and school-webmail verification are recorded as separate fields. School-webmail verification proves control of a mailbox matching an institution's configured `schoolEmailDomains`; it never verifies a student number or registration number.
2. **Personal-email access boundary**: Students without school webmail may register and enroll using a personal email, but private course, group, assignment, and material details remain restricted until school webmail is verified.
3. **Contact privacy**: Student phone numbers are private by default. Other group members' phone numbers are hidden. **Only a group leader's verified phone number** is disclosed in the group join or request context to students actively enrolled in the same offering.
4. **Roster scoping**: Students see only their own group's member list. Full class rosters and exports are accessible only to institution administrators and scoped class representatives assigned to that class.
5. **Log & telemetry hygiene**: `packages/observability` redacts passwords, JWTs, bearer headers, database/Redis connection strings, signed R2 URLs, email addresses, E.164 phone numbers, student numbers, and institutional registration numbers before error reporting or stdout logging.

---

## 2. Internal Retention & Deletion Schedule

| Category | Storage Location | Retention Period | Purge / Handling Mechanism | Notes / Legal Continuity |
| --- | --- | --- | --- | --- |
| Account identity & primary email | PostgreSQL `User` | Duration of active institutional participation | Account deactivated & contact fields cleared on approved deletion request | Attribution tied to submitted academic work may remain deactivated/preserved per institutional policy |
| School webmail & verification timestamp | PostgreSQL `User` | Duration of active account | Cleared on approved account deletion | Personal-email accounts retain `null` |
| Student & registration numbers | PostgreSQL `User`, `IdentifierClaim` | Preserved across institutional academic records | Reviewed/corrected via admin claim queue; pseudonymized on non-academic removal if permitted | Unique per institution |
| Phone number & SMS proof | PostgreSQL `User` | Duration of active account | Cleared on verified user deletion request | Private except offering-scoped group leader contact |
| Email OTP & reset tokens | PostgreSQL `User`, `PendingEmailChange` | **15 minutes** active TTL | Cleared on verification/reset; expired rows purged by `scripts/ops/retention-cleanup.cjs` | Stored hashed (`hashOtp`) |
| Password reset request queue | PostgreSQL `PasswordResetRequest` | Admin review history | Pending items processed or rejected by admin | Audit trail of admin actions |
| Mobile refresh sessions | PostgreSQL `MobileSession` | Session TTL + **30-day** post-expiry/revocation grace | Purged via `retention-cleanup.cjs` after 30 days | Increments `sessionVersion` on password/role change |
| Rate-limit counters | PostgreSQL `RateLimitBucket` | Short window (`expiresAt`) | Purged immediately once expired via `retention-cleanup.cjs` | PostgreSQL-backed (keyed by action + trusted proxy IP) |
| Enrollments, events & groups | PostgreSQL `Enrollment`, `EnrollmentEvent`, `Group`, `GroupMembership`, `GroupChangeRequest` | **Indefinite academic record** | Groups are **archived**, never hard-deleted (`sequenceNumber` never reused) | Preserves prior offerings and academic history |
| Assignments, submissions & materials | PostgreSQL `Assignment`, `Submission`, `CourseMaterial` + Cloudflare R2 | Coursework preserved with offering; rejected/deleted material files removed immediately | `DeleteObjectCommand` on R2 delete/reject; failed direct PUTs expire via 120s presigned TTL + bucket lifecycle cleanup | Only R2 course materials are persisted to object storage |
| Roster import spreadsheets | Transient HTTP memory | **0 seconds after request** | Parsed in RAM (2 MB / 2,000-row cap) and garbage-collected; never written to R2 | Exports stream on-demand with `Cache-Control: no-store` |
| In-app notifications | PostgreSQL `Notification` | Unread: retained until reviewed; Read: **180 days** | Read notifications older than 180 days purged by `retention-cleanup.cjs` | Delivery status tracked without storing email bodies |
| Audit trail | PostgreSQL `AuditLog` | Minimum **365 days** | Preserved across retention cleanup; contains redacted/synthetic IDs only | Never purged automatically without archival |
| Database backups & PITR | Neon / PostgreSQL host backups | **7–30 days** rolling encrypted snapshot/PITR window | Automated expiration managed on Postgres/Neon host; manual `pg_dump` rehearsal files deleted immediately upon verification | See [Operations Runbook](OPERATIONS_RUNBOOK.md) |

---

## 3. Data-Subject Rights Request Process

### Ownership & Contact Channel
- **Institution Privacy Contact**: Designated by each onboarded institution (`NEXT_PUBLIC_PRIVACY_CONTACT`) — primary owner for access, correction, export, and institutional retention decisions.
- **Platform Operations Owner**: Executes verified database export/deactivation steps and backup verification with institution signoff.

### Identity Verification & Workflow
1. **Receive request**: Requester submits an access, correction, export, or deletion request through the designated `PRIVACY_CONTACT_CHANNEL` (or via in-app identifier claim queue for student/registration number corrections).
2. **Verify identity (no single-identifier trust)**: Confirm identity using an active authenticated session or direct response from the verified primary email or verified school webmail on file. **Student numbers and registration numbers alone MUST NOT be used as proof of identity or recovery keys.**
3. **Track SLA**: Acknowledge within **5 business days**; complete resolution (or explain legal/academic retention exception) within **30 calendar days**.
4. **Conflict handling for academic records**:
   - **Duplicate identifiers**: Handled strictly via `IdentifierClaim` review by the institution administrator without disclosing another user's email, phone, or profile.
   - **Deletion vs. academic continuity**: If a student has active or historical enrollments, archived group memberships, or graded submissions required for institutional auditability, deactivate login access (`isActive = false`, increment `sessionVersion`, revoke `MobileSession`), clear verification tokens and private phone number where permitted, and preserve the institutional attribution record rather than corrupting offering history.
5. **Record audit trail**: Log every completed rights action in `AuditLog` using user IDs and action codes only — never log exported personal data, tokens, or file payloads.

---

## 4. Data Processor (Subprocessor) Inventory

Only the services listed below are connected in the codebase. Introducing any new third-party processor, analytics SDK, or AI provider requires updating [`apps/web/src/lib/policy.ts`](../apps/web/src/lib/policy.ts), this document, and institutional approval **before** enabling credentials.

| Service | Purpose | Personal / Roster Data Sent | Activation & Bounds |
| --- | --- | --- | --- |
| **PostgreSQL (Neon / managed Postgres)** | System-of-record transactional storage | All core account, academic structure, enrollment, group, and audit records | Active on every deployment (`DATABASE_URL`); encrypted TLS + host disk encryption |
| **Vercel** | Next.js web UI & serverless API compute | HTTPS request metadata, authenticated session cookies/tokens, redacted runtime logs | Active web deployment host |
| **Transactional Email (SMTP / Brevo relay)** | Verification OTPs, password resets, email-change confirmation, assignment notices | Recipient email, user full name, verification code or assignment summary (assignments sent via `BCC`) | Triggered only on transactional email actions (`SMTP_*`, `EMAIL_FROM`) |
| **Firebase Authentication (Phone OTP)** | SMS phone possession proof & public JWKS JWT verification | E.164 phone number submitted by user during SMS OTP challenge | Client widget + RS256 verification against Google public JWKS (`NEXT_PUBLIC_FIREBASE_PROJECT_ID`); test numbers do **not** establish live carrier SMS delivery |
| **Cloudflare R2** | Private course-material object storage | Uploaded instructional files (`pdf`, `md`, `doc`, `docx`, `ppt`, `pptx` up to 10 MB) | Scoped by offering & signed 120s/60s presigned URLs; student rosters and spreadsheets are **never** stored in R2 |
| **Google Gemini API (Optional AI parser)** | Section-based irregular roster spreadsheet fallback | Bounded array of extracted spreadsheet cells only | **Strictly opt-in** per import (`allowExternalAI=true`), **hard-capped at 250 rows / 50 KB** on execute and 30 rows on preview (`GEMINI_API_KEY`) |
| **Redis (Optional legacy worker)** | Background queue when legacy worker runs | Queue job metadata | Used only by optional `apps/worker` (`REDIS_URL`); synchronous web imports and rate limiting do **not** require Redis |

---

## 5. Consent & Policy Versioning

- Every consent acceptance (signup via `POST /api/v1/auth/register` or onboarding via `PATCH /api/v1/users/[id]`) sets `User.acceptedTerms = true` and records a `POLICY_CONSENT_RECORDED` row in `AuditLog` containing `{ policyVersion, channel }`.
- Accepting platform terms **does not** act as blanket consent to:
  - Send roster spreadsheets to external AI (controlled per import via explicit `allowExternalAI` opt-in).
  - Display a student's phone number to peers (private except offering-scoped group leader join/request context).
  - Treat student/registration numbers as verified by school webmail.
- **Updating policy versions**: When making material changes to collected fields, visibility, retention, or subprocessors:
  1. Update `POLICY_VERSION` and `POLICY_EFFECTIVE_DATE` in [`apps/web/src/lib/policy.ts`](../apps/web/src/lib/policy.ts).
  2. Update `/privacy`, `/terms`, and this runbook together.
  3. Communicate material updates to institutions before enforcing a new policy version.

---

## 6. First-Institution Rollout Signoff Checklist

Before importing live student rosters into a production environment:
- [ ] Institution designates an official privacy & support contact and populates `NEXT_PUBLIC_PRIVACY_CONTACT` / `NEXT_PUBLIC_APP_URL`.
- [ ] Legal/institutional reviewer signs off on `/privacy`, `/terms`, retention windows, and the Cloudflare R2 / SMTP / Firebase / optional Gemini processor disclosures above.
- [ ] Verified carrier SMS delivery has been tested on real recipient devices if SMS onboarding is enabled (never infer SMS readiness from Firebase test numbers).
- [ ] Automated Neon/PostgreSQL backups and retention cleanup dry-run/apply schedule are verified per the [Operations Runbook](OPERATIONS_RUNBOOK.md).
- [ ] Only synthetic fixtures are used in local seeds (`packages/database/prisma/seed.ts`), screenshots, tests, and documentation.
