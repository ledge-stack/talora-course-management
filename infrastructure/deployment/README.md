# Deployment Architecture & Guidance

As specified in Section 12 of the System Architecture Document, deployment is split into stateless application containers and managed data infrastructure.

## Component Deployment Overview

| Component | Target Runtime | Deployment Guidance |
| --- | --- | --- |
| **Next.js Web / API** | Containerized Web Service | Stateless container behind HTTPS load balancer / CDN. |
| **Worker** | Background Worker Process | Dedicated worker instance executing async import/export, notifications, and file scanning. |
| **PostgreSQL** | Managed Relational Database | Relational database system of record with automated backups, point-in-time recovery, and private networking. |
| **Redis** | Managed In-Memory Cache | job queues for the optional background importer; authentication rate limits live in PostgreSQL. |
| **Object Storage** | S3-Compatible Bucket | Encrypted storage bucket with lifecycle rules and signed expiration URLs. |
| **Flutter Mobile Client** | Android / iOS Apps | Native binaries configured with environment-specific API base URL. |

## Before deploying this branch

1. Back up PostgreSQL. Run the reconciliation migration against a disposable copy of production data first. The first migration was followed by schema pushes; the new migration checks old rows for missing announcement authors, submission groups and issue offerings rather than inventing attribution. If any are found, repair them explicitly.
2. Existing databases modified with `prisma db push` may already have the new tables and columns but lack migration history. Compare the actual schema to the tracked migrations and use `prisma migrate resolve` only after verifying the equivalent SQL has been applied. Do not blindly redeploy onto a live pushed database.
3. Set `JWT_SECRET` (at least 32 characters), `SMTP_USER`, `SMTP_PASSWORD` and `EMAIL_FROM`. The latter must be a verified sender.
4. Audit previously imported accounts created by the worker with the shared temporary password; this branch stops creating such accounts but cannot rotate already deployed credentials.
5. After deploying the migrations, check `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel packages/database/prisma/schema.prisma --exit-code`.

### Existing database release gate

CI now tests both an empty PostgreSQL database and a populated legacy database with synthetic group data. This catches migration incompatibilities in the fixture; **CI does not connect to Neon or migrate Vercel Preview/Production databases**. A green build does not mean a real database is ready. Do not run `prisma migrate deploy` against a nonempty database without migration history; Prisma reports `P3005` for good reason.

For *each* target environment, before deploying code that requires new tables or columns:

1. Verify the deployment's `DATABASE_URL` points to the intended database, and create a restorable backup or database branch. Keep the URL and backup credentials out of logs and PRs.
2. Run `npx prisma migrate status --schema=packages/database/prisma/schema.prisma` and compare the real database to the schema with `npx prisma migrate diff --from-schema-datasource packages/database/prisma/schema.prisma --to-schema-datamodel packages/database/prisma/schema.prisma`. Review the output before modifying migration history.
3. Run `node --env-file=.env scripts/check-migration-readiness.cjs` locally, or `node scripts/check-migration-readiness.cjs` where the same `DATABASE_URL` is already exported. This read-only preflight fails on unbaselined existing tables, failed migrations, unenrolled group members, cross-offering or cross-institution group links, or unattributed announcement/submission/issue rows. Repair data with a reviewed, backed-up transaction; never delete memberships merely to make the check green. If the schema was previously pushed, mark **only** an initial migration verified to already exist with `prisma migrate resolve --applied`; do not mark missing changes as applied.
4. Apply migrations with `npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma`. Re-run `migrate status` and the schema diff, then run `node --env-file=.env scripts/check-login-db-ready.cjs` locally (or use an exported `DATABASE_URL`) against that same database.
5. Confirm `/api/v1/health` returns HTTP 200 on the deployed URL. It now checks the login database connection and required table/column, returning 503 when they are absent. A 200 does not replace a complete migration status and schema comparison.

Require the new **Validate Existing Database Upgrade** CI job in GitHub branch protection. Also make the per-environment checks above part of the release process: CI's synthetic Postgres service cannot observe schema drift or incomplete migrations in the real preview database. Apply migrations before promoting a build or asking users to test login.

The worker cleans up expired authentication rate-limit buckets hourly. The web API uses PostgreSQL to enforce limits across server instances.

### Firebase phone verification

The web client requests phone verification SMS directly from Firebase; Vercel runtime logs do not record that request. Before releasing a phone-onboarding change, confirm that the production domain is authorized in Firebase Authentication, phone sign-in is enabled, the Firebase project can use SMS billing, and the SMS region policy includes the intended countries. Test with a real device and a number controlled by the tester; do not put phone numbers or verification codes in logs or tickets. If Firebase accepts the request but the message does not arrive, check Firebase Authentication usage and delivery diagnostics, regional policy, carrier filtering, and any per-number throttling. The web client must not mark a phone verified until the server accepts a Firebase ID token for that exact number.
