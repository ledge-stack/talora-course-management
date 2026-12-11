# Talora Operations Runbook (#63)

This runbook documents production/staging operational procedures: secrets rotation, migration & backup/restore rehearsals, health verification, external delivery failure triage, incident escalation, and safe first-institution onboarding.

All destructive and maintenance database scripts are consolidated in [`scripts/ops/`](../scripts/ops/README.md), fail closed in `production`, default to dry-run, print a credential-redacted target, and require explicit typed confirmation (`--apply --confirm=...`).

---

## 1. Secrets Management & Rotation

Never store production credentials in tracked files, `.env.example`, test fixtures, logs, or screenshots (`npm run security:secrets` enforces secret hygiene on CI and locally).

| Secret / Config | Blast Radius on Rotation | Zero/Low-Downtime Rotation Steps |
| --- | --- | --- |
| `JWT_SECRET` (min 32 chars) | Invalidates existing signed web cookies and mobile bearer JWTs (users re-authenticate cleanly) | Generate `openssl rand -hex 32`; update Vercel/worker env vars together; confirm `GET /api/v1/health` and login smoke check |
| `DATABASE_URL` / `DIRECT_URL` | Breaks DB access if mismatched between web & worker | Create new Postgres role or reset password on Neon; update pooled (`DATABASE_URL`) and direct (`DIRECT_URL`) in Vercel/worker env; verify `/api/v1/health` returns `200`; revoke old role |
| `SMTP_USER` / `SMTP_PASSWORD` | Pauses verification & password-reset emails | Generate new SMTP key in Brevo/relay; update `SMTP_PASSWORD`; trigger synthetic verification test to a controlled mailbox; revoke old key |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | Breaks presigned course-material PUT/GET URLs | Create second Cloudflare R2 token scoped **only** to the private materials bucket; deploy updated env vars; verify download & upload initiation; revoke old key |
| `GEMINI_API_KEY` | Disables optional opt-in section-based spreadsheet AI parsing | Create replacement API key in Google AI Studio/Cloud with quota cap; update env; revoke old key (flat-table import remains unaffected if omitted) |
| `REDIS_URL` | Affects legacy `apps/worker` only | Rotate managed Redis password; redeploy worker; verify worker readiness |

---

## 2. Migration Rehearsal, Backup/Restore & Rollback

Keep all database migrations forward-only (`packages/database/prisma/migrations/`). Never rewrite applied migration history on shared databases.

### Pre-Migration Release Gate
1. Confirm `DATABASE_URL` and `DIRECT_URL` target the intended database and **create a fresh Neon snapshot/branch or `pg_dump --format=custom` backup** before schema changes.
2. Run read-only preflight checks against that environment:
   ```bash
   node scripts/check-migration-readiness.cjs
   npx prisma migrate status --schema=packages/database/prisma/schema.prisma
   ```
3. Apply migrations with `npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma`.
4. Verify zero schema drift and login readiness:
   ```bash
   npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel packages/database/prisma/schema.prisma --exit-code
   node scripts/check-login-db-ready.cjs
   ```

### Reproducible Backup & Restore Rehearsal
Before every release (and verified continuously against disposable containers):
```bash
bash scripts/ops/rehearse-backup-restore.sh
```
This rehearses ephemeral Postgres startup, Prisma migrations, synthetic seeding, `pg_dump --format=custom`, clean restore into `talora_restore_verify`, `prisma migrate diff`, login readiness, full table row-count parity, and dry-run/apply retention cleanup without touching `.env` or production data.

### Rollback Strategy
Because Prisma migrations are forward-only:
- **Application regression (schema compatible)**: Immediately promote the previous green Vercel deployment from the Vercel dashboard; monitor `/api/v1/health`.
- **Schema/data incident**: Restore the pre-deploy Neon branch/point-in-time recovery snapshot or `pg_restore` backup into a clean instance, re-verify `check-login-db-ready.cjs`, repoint `DATABASE_URL`/`DIRECT_URL`, and deploy the matching prior application tag.

---

## 3. Service Health & Delivery Failure Triage

### Health Checks
- Web API readiness: `GET /api/v1/health` returns `200` when the database and login schema are reachable, or `503` when degraded.
- Local CI equivalent: `npm run ci:local` runs security audits, OpenAPI parity, lint, unit tests, schema & upgrade preflight (`legacydb`), real Postgres DB integration tests (`talora_import_test`), repeatable disposable seed & retention checks (`talora_seed_disposable`), and production builds.

### Delivery Failure Playbooks
- **SMTP Email (`verificationEmailSent: false` / reset failure)**:
  - Check `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and sender verification on `EMAIL_FROM`.
  - In Vercel, set `SMTP_USER` to the Brevo relay login that matches the SMTP key in `SMTP_PASSWORD`, and set `EMAIL_FROM` to a verified Brevo sender. Save both for Production and redeploy.
  - Look for `Email delivery configuration incomplete` and its missing setting names, or `Email delivery failed` and its SMTP status and allowlisted error code. Confirm delivery using a controlled test mailbox.
- **Phone SMS Verification (Firebase)**:
  - Verify `NEXT_PUBLIC_FIREBASE_PROJECT_ID` matches the client project in `apps/web/src/lib/firebase.ts` (`talora-2bd7b`), authorized domains include the active Vercel domain, and Firebase SMS quotas/billing are healthy.
  - **Reminder**: Test phone numbers in Firebase verify token plumbing only — they do not verify real carrier SMS delivery.
- **Course Material Storage (Cloudflare R2)**:
  - `503 STORAGE_UNAVAILABLE` indicates missing `R2_*` credentials or bucket connectivity failure; signed URLs and secrets are never logged.
  - Verify bucket CORS permits `PUT` with `Content-Type` from the deployed origin only and bucket lifecycle expires incomplete multipart uploads (recommended 24–72h).
- **Retention Cleanup (`scripts/ops/retention-cleanup.cjs`)**:
  - Run in default dry-run mode first to inspect exact counts of expired rate-limit buckets, pending email changes, revoked mobile sessions (>30d), expired verification/reset tokens, and old read notifications (>180d).
  - Apply only with explicit confirmation `--apply --confirm=CONFIRM:<dbName>`.

---

## 4. Incident Escalation & Support Responsibilities

### Severity Levels & Ownership
| Severity | Examples | Initial Response | Owner |
| --- | --- | --- | --- |
| **SEV-1 (Privacy / Cross-Tenant Exposure / Data Loss)** | Cross-institution data visibility, unredacted PII in logs, credential compromise | Immediate containment (revoke sessions/keys, take read-only snapshot) within **1 hour** | Platform Operations Lead + Institution Privacy Contact |
| **SEV-2 (Auth / Core Workflow Outage)** | `/api/v1/health` returning `503`, login/enrollment/submission blocked | Rollback web deploy or restore DB connectivity within **4 hours** | Platform Operations Lead |
| **SEV-3 (Delivery / Single Feature Degradation)** | SMTP bounce spike, R2 upload failures, UI defect | Triage and communicate workaround within **1 business day** | Platform Support + Class Representative Liaison |

### Synthetic Data Policy for Demos & Support
- Never capture screenshots, screen recordings, test fixtures, or bug reports with real student names, student/registration numbers, phone numbers, email addresses, or uploaded class spreadsheets.
- Use the repeatable synthetic fixtures seeded by `npm run prisma:seed -w packages/database` (`SYN-UNI` / `FOR-UNI`, `student1..8@synthetic.example.test`, etc.).

### First-Institution Onboarding Checklist
1. Institution admin account provisioned securely and institutional `schoolEmailDomains` configured (`Institution` record) + `NEXT_PUBLIC_PRIVACY_CONTACT` set.
2. Academic programs, cohorts, academic year, terms, and recurring curriculum plan verified with `enrollmentRequiresApproval` defaults confirmed.
3. Scoped `CLASS_REPRESENTATIVE` roles assigned explicitly to each cohort/class (`UserRole.classId`).
4. Dry-run of flat-table roster import executed cleanly via `/roster/import` preview before committing real enrollments.
5. Legal/privacy contact approves [Privacy Operations & Retention](PRIVACY_AND_RETENTION.md) and escalation channels before importing live student data.
