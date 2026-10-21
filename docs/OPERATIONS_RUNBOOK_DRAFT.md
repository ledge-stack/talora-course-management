# Talora operations runbook (draft)

This document is a technical draft for maintainers. It is not approval to change a hosted database and is not a substitute for the institution’s backup, privacy, or incident-response procedures.

## Database target policy

- Use a disposable PostgreSQL instance on `localhost`, `127.0.0.1`, or `::1` for destructive rehearsal. Do not run the operations scripts against Neon or another hosted database.
- The target must be labeled with `DATABASE_TARGET=disposable`; scripts print `host/database` before work.
- Every database seed, cleanup, rollback, or timetable script defaults to dry-run. For local row previews, the script requires the disposable target marker and reads only the local database.
- Group inspection utilities (`inspect-groups.cjs`, `diagnose-group-leaders.cjs`) are read-only and report aggregate counts only; they refuse to query non-disposable or remote databases. The former cleanup utility was removed because it deleted history and reused group numbers.
- `check-email-transport.cjs` uses `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, and `SMTP_PASSWORD` from the environment, verifies without sending by default, and only sends with `--send` plus explicit `SMTP_FROM` and `SMTP_TEST_RECIPIENT` values. Legacy hard-coded email tests were removed.
- Obsolete root-level database utilities that printed personal data or could change verification, roles, or institutional records without a disposable-target guard were removed. Use `operations/seed.ts` for synthetic seed data and the guarded aggregate inspection scripts for local diagnostics.
- `test-pages.js` refuses production or remote database targets and accepts only an HTTP loopback `TEST_BASE_URL`; its output contains route status only.
- A write requires `--write` plus both `--target '<host>/<database>'` and `--confirm '<host>/<database>'`. The target string must match the parsed `DATABASE_URL`. `NODE_ENV=production`, remote hosts, and missing target confirmation fail closed.
- Example after creating a disposable local database:

```sh
export DATABASE_TARGET=disposable
export DATABASE_URL='postgresql://talora:talorapassword@127.0.0.1:55433/taloradb?schema=public'
cd packages/database
npx ts-node operations/seed.ts --dry-run
npx ts-node operations/seed.ts --write --target '127.0.0.1/talora_disposable' --confirm '127.0.0.1/talora_disposable'
```

Do not put credentials in source control, command logs, issue comments, or screenshots. The example credentials are illustrative only.

## Migrations and backups

1. Confirm the Vercel project, deployment commit, and database branch out of band before any hosted migration.
2. Create a Neon branch/backup and verify its source branch and connection target. Keep a fresh backup before each production schema change.
3. Rehearse `prisma migrate deploy` against a disposable database created from the prior schema; inspect row counts, invariants, migration status, and `prisma migrate diff`.
4. Apply only the reviewed migration set to the explicitly confirmed target. Stop on the first error; never mark an unapplied migration as applied to bypass a failure.
5. Verify the deployment’s health checks and critical journeys, then record the migration IDs, deployment SHA, target branch, backup reference, and result in the change record.
6. For rollback, use the migration-specific recovery plan and restore rehearsal. Do not assume that reverting application code reverses a database migration.

This repository currently cannot verify or run a hosted Neon write. Production migration work stays gated until an isolated branch/backup and Vercel-to-Neon target match are verified.

### Local migration rehearsal (2026-10-21)

- Fresh PostgreSQL 16 database: all 11 tracked migrations applied; `prisma migrate diff` reported no schema difference; login schema smoke check passed.
- Existing PostgreSQL 16 fixture: preflight correctly rejected a missing baseline and one group membership without an enrollment; after baselining, it continued to reject the missing enrollment; after the explicit fixture repair, all remaining migrations applied and the final schema diff and login smoke check passed.
- The disposable container was removed after the rehearsal. This validates the repository migration chain against PostgreSQL 16, not the configured Neon branch, a backup, production data, or restore procedures.
- Read-only `prisma migrate status` against the configured Neon database reports nine unapplied migrations. No Neon schema writes were attempted; a verified backup/branch and reviewed rollout path are still required.

## Recovery and incident handling

- Rotate SMTP, Firebase, database, Vercel, and signing credentials through their providers; never paste values into the repository.
- On email/phone delivery failure, preserve the user’s prior verified contact and inspect provider status using provider logs with message IDs, not message bodies or full addresses.
- For suspected exposure, preserve relevant logs, restrict affected credentials, notify the named service owner and institution contact, and follow the institution’s approved incident timeline. The contact names and jurisdictional notification rules still need owner approval.
- Restore rehearsals must use sanitized or synthetic data and must record the database branch, backup timestamp, restore result, and post-restore invariants.

## Owners and pending approvals

- Talora service operator: **not assigned in repository; name required before rollout**.
- Institution privacy/data owner: **institution-specific; name and contact required before importing real student data**.
- Backup retention, legal academic-record retention, privacy-request deadlines, and incident-notification rules: **pending legal and institution approval**.
