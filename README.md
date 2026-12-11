# Talora — Class & Course-Unit Coordination Platform

[![CI Status](https://github.com/ledge-stack/talora-course-management/actions/workflows/ci.yml/badge.svg)](https://github.com/ledge-stack/talora-course-management/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**Talora** is an API-first university class representative and group coordination platform. It replaces fragmented spreadsheets and chat threads with a governed, auditable workflow for student group allocation, announcements, timetable event distribution, assignment submission tracking, and student issue triage.

---

## 🏗️ Architecture & Monorepo Structure

Talora is designed as an **API-first modular monolith**. The repository is organized as a monorepo under `apps/` and `packages/`:

```
talora/
├── apps/
│   ├── web/          # Next.js UI & server-side API/BFF adapters (/api/v1)
│   └── mobile/       # Student-first Flutter mobile application
├── packages/
│   ├── domain/       # Business rules, identifier validators (YY007XXXXX), group constraints
│   ├── database/     # Prisma schema, PostgreSQL migrations, DB client
│   ├── contracts/    # OpenAPI 3.0 specification & TypeScript types
│   ├── auth/         # Role-based (RBAC) & Scope-based (institution/class/offering) policies
│   └── observability/# Structured logging, audit trail outbox, metrics
├── infrastructure/
│   └── deployment/   # Deployment specs & Helm charts
└── docs/             # Technical Architecture Document & PRD
```

---

## 🚀 Technology Stack

- **Web UI & API (BFF):** Next.js (App Router), React, TypeScript
- **Mobile Client:** [Expo and React Native](apps/native/README.md) for Android and iOS. The legacy Flutter source is in `apps/mobile`.
- **System of Record:** PostgreSQL (relational constraints, transactional group memberships)
- **Email (SMTP):** Configured SMTP relay for password-reset codes; Firebase phone verification for registration
- **Contracts:** OpenAPI 3.0

---

## 🔒 Core Business Rules

1. **Academic Scope:** All operational records belong to an Institution, Academic Term, Class/Cohort, and Course Offering.
2. **One Active Membership:** Enforced by DB constraint `@@unique([studentId, offeringId])` in `packages/database`.
3. **Group Size & Rules:** Minimum 5 members by default; maximum configurable per course offering (`max >= min`).
4. **Group Leadership:** Exactly one active leader per group; leadership transfers are atomic and audited.
5. **Identifier Validation:**
   - Student Number: `YY007XXXXX` (e.g., `2400712345`).
   - Registration Number: `YY/[Letter]/XXXXX` with optional `/EVE`, `/PS`, or `/PSA` suffix (e.g., `24/U/12345`, `24/I/12345/PS`, `24/X/12345/PSA`).
   - Matching leading `YY` verified across student and registration numbers.
6. **Spreadsheet Protection:** CSV/Excel formula injection escaping and preview validation.
7. **Verification:** New account registration requires a Firebase phone token. Password-reset codes are sent by SMTP and expire after 15 minutes. Imported accounts must be claimed through the email reset flow.
8. **Placeholder Reservations:** Group Leaders and Class Reps can reserve spots for students not yet registered on the platform using a student number as a placeholder.
9. **Notification Lifecycle:** Notifications are linked to their source records via `referenceId` and `referenceType`. When the source (e.g., an Announcement) is deleted, its notifications are atomically purged in a database transaction.

---

## 🚦 Quickstart (Local Development)

### 1. Prerequisites
- Node.js `>=20.0.0` and npm `>=10.0.0`
- Docker and Docker Compose for local services
- New native work uses Expo and React Native. Flutter development remains paused.

### 2. Install dependencies

```bash
npm ci
```

### 3. Configure environment variables

From the repository root, copy the example and replace the JWT placeholder with a unique local secret of at least 32 characters. The example database URL matches the disposable PostgreSQL service in Compose; do not use a production database for local development.

```bash
cp .env.example .env
openssl rand -hex 32 # paste the result as JWT_SECRET in .env
```

The worker and standalone commands do not automatically load the root `.env`. In each shell used for development, export its trusted contents before running commands (only source files you control):

```bash
set -a
source .env
set +a
```

SMTP credentials and a verified sender are needed for real password-reset email. Phone verification uses the Firebase web client configured in `apps/web/src/lib/firebase.ts`; the server project ID must match that client, and Firebase authentication, authorized domains, and provider configuration must be set up for the environment. Test numbers do not demonstrate real SMS delivery. Do not put production credentials in local files or commit `.env`.

### 4. Start local services and apply migrations

```bash
docker compose up -d postgres redis
docker compose ps
docker compose exec -T postgres pg_isready -U talora -d taloradb
docker compose exec -T redis redis-cli ping
```

`docker-compose.yml` defines built-in health checks for `postgres` (`pg_isready`), `redis` (`redis-cli ping`), and optional `minio` (`/minio/health/ready`). Wait until `postgres` and `redis` report `healthy` in `docker compose ps` before running migrations or starting servers. Local Compose containers do not mount persistent volumes by default, so recreating containers resets local data. MinIO is optional and is not a substitute for the Cloudflare R2 configuration used in course-material storage; environments whose container registry blocks `minio/minio` image pulls cannot verify the optional MinIO service locally without an alternative registry credential.

```bash
npm run prisma:generate -w packages/database
npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma
```

Run migrations only against the disposable database selected in `DATABASE_URL`. Starting the app does not require seeding, and you can verify the complete local suite against ephemeral Docker Postgres and Redis with:

```bash
npm run ci:local
```

### 5. Start and check the web app

```bash
npm run dev -w apps/web
# In another shell, once the app is running:
curl -f http://localhost:3000/api/v1/health
```

- Web UI and API: [http://localhost:3000](http://localhost:3000).
- The health endpoint returns `200` when the database connection and required schema are ready; `503` indicates degraded readiness.

To start the separate legacy background worker when needed, use `npm run dev -w apps/worker` in another shell after exporting `.env`. The root `npm run dev` starts both web and worker; the worker requires Redis. The current web roster-import path does not enqueue its `import-jobs` queue, so starting it is not required for the web import flow.

### Repeatable disposable synthetic seed

`packages/database/prisma/seed.ts` clears and reseeds **synthetic non-production fixtures** (two institutions, a multi-cohort curriculum plan, offerings, synthetic admin/rep/group-leader/student/limited-access accounts, active + archived groups, coursework, and issues — zero real contact details or production secrets). It fails closed unless `NODE_ENV` is `development` or `test`, `VERCEL_ENV` is not `production`, `TALORA_ALLOW_DESTRUCTIVE_SEED=yes`, and `DATABASE_URL` points to a local PostgreSQL database named `talora_seed_disposable` (optionally with `schema=public`).

```bash
NODE_ENV=development TALORA_ALLOW_DESTRUCTIVE_SEED=yes \
  DATABASE_URL='postgresql://talora:talorapassword@127.0.0.1:5432/talora_seed_disposable?schema=public' \
  npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma

NODE_ENV=development TALORA_ALLOW_DESTRUCTIVE_SEED=yes \
  DATABASE_URL='postgresql://talora:talorapassword@127.0.0.1:5432/talora_seed_disposable?schema=public' \
  npm run prisma:seed -w packages/database
```

The `assertSafeSeedTarget` guard applies to `packages/database/prisma/seed.ts`. All destructive reset, retention cleanup, and backup-restore rehearsal utilities live exclusively in [`scripts/ops/`](scripts/ops/README.md), block production targets, default to dry-run preview mode, and require explicit `--apply --confirm=...` flags for writes. Never point a tunnel or proxy at production data.

---

## 🧪 Testing & Linting

```bash
# Run tests across packages
npm test

# Run ESLint across monorepo
npm run lint

# Format code with Prettier
npm run format

# Run cross-role synthetic E2E checks (automatically included in `npm run ci:local` against disposable seeded Postgres)
npm run verify:e2e
```

---

## 📄 Documentation

- [System Architecture Document](docs/SYSTEM_ARCHITECTURE.md)
- [Product Requirements Document (PRD)](docs/PRODUCT_REQUIREMENTS.md)
- [Entity Relationship Diagram](docs/ERD.md)
- [Implementation Roadmap](docs/IMPLEMENTATION_ROADMAP.md)
- [Talora Recovery and Product Delivery Plan](docs/TALORA_RECOVERY_PLAN.md)
- [Impeccable UI/UX Design Standard](DESIGN.md)
- [Nocturne Plum-Slate & Tangerine Design System Guide](docs/NOCTURNE_DESIGN_SYSTEM.md)
- [OpenAPI Specification](packages/contracts/openapi.yaml)
- [Infrastructure & Deployment Guide](infrastructure/deployment/README.md)
- [Course Materials & R2 Setup](docs/COURSE_MATERIALS.md)
- [Privacy Operations, Retention & Processors](docs/PRIVACY_AND_RETENTION.md)
- [Operations & Backup/Restore Runbook](docs/OPERATIONS_RUNBOOK.md)
- [First-Institution Release Readiness Report](docs/FIRST_INSTITUTION_RELEASE_READINESS.md)
- [Guarded Operations Scripts (`scripts/ops/`)](scripts/ops/README.md)

---

## 🤝 Contributing

Please see [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines and branch policies. Repository-wide coding, privacy, and security requirements are in [AGENTS.md](AGENTS.md).

### UI/UX quality standard

All interface and user-experience changes follow the repository's required [Impeccable skill](.agents/skills/impeccable/SKILL.md), [design standard](DESIGN.md), and [Nocturne design system guide](docs/NOCTURNE_DESIGN_SYSTEM.md). The project hook checks UI edits. On a fresh checkout, install the pinned tool and enable its hook with:

```bash
bash scripts/setup-impeccable.sh
```

The tool downloads its platform engine only when needed and verifies the published SHA-256 checksum before running it.

---

## 🛡️ Security

Security reports and guidelines are detailed in [SECURITY.md](SECURITY.md).

---

## 📝 License

Distributed under the MIT License. See [LICENSE](LICENSE) for more information.
