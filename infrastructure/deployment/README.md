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

The worker cleans up expired authentication rate-limit buckets hourly. The web API uses PostgreSQL to enforce limits across server instances.
