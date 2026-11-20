# First-Institution Release Readiness Report (#84, #55)

This document records the cross-role functional, privacy, responsive UI/accessibility, database backup/restore, and CI verification evidence for Talora's responsive web platform prior to first-institution rollout. It complements [Privacy Operations, Retention & Subprocessors](PRIVACY_AND_RETENTION.md), [Operations Runbook](OPERATIONS_RUNBOOK.md), [Branch Protection & Merge Policy](BRANCH_PROTECTION_AND_MERGE_POLICY.md), and [`scripts/ops/`](../scripts/ops/README.md).

**Scope:** Responsive web application across desktop and mobile viewports (Flutter mobile and Android CI remain paused under `#142`). All automated checks and screenshots use synthetic fixture data only — no real institutional credentials or student records are stored or tested.

---

## 1. Automated Cross-Role Synthetic E2E Verification (`npm run verify:e2e`)

[`scripts/verify-cross-role-e2e.mjs`](../scripts/verify-cross-role-e2e.mjs) enforces `assertSafeSeedTarget(process.env)` (refusing remote or production databases) and executes 9 end-to-end scenarios against a production `next start` server backed by a freshly migrated and synthetically seeded `talora_seed_disposable` PostgreSQL database. It runs inside **JOB 7** of [`scripts/ci-local.sh`](../scripts/ci-local.sh) (`npm run ci:local`) and in `.github/workflows/ci.yml` (`build` job).

| Step | Journey & Security / Invariant Coverage Verified |
| --- | --- |
| 1 | Health readiness (`GET /api/v1/health` `200`), public access to `/login`, `/register`, `/privacy`, `/terms`, and unauthenticated redirect (`307 -> /login`) on `/` |
| 2 | Wrong password `401`, IP login throttling `429`, unverified login block `403 EMAIL_VERIFICATION_REQUIRED`, expired OTP `400`, resend degradation without SMTP `200`, valid OTP activation `200` with `talora_token` session cookie, and single-use OTP replay rejection `400` |
| 3 | Personal-email limited account (`limited@personal.example.test`, `schoolEmailVerified: false`) allowed `GET /api/v1/me/enrollments` (`200`) and denied (`403`) on `/groups`, `/assignments`, `/materials`, `/issues` |
| 4 | Wrong-class rep (`other.rep@synthetic.example.test`) and cross-institution admin (`admin@foreign.example.test`) blocked (`403`/`404`) from `SYN-UNI` offerings/exports/work queues and scoped strictly to own institution years |
| 5 | Enrollment lifecycle: `PENDING` (`202`) -> `DENIED` (`200`) -> student reapplication (`202` `PENDING`, never auto-restored to `ACTIVE`) -> `WITHDRAWN` (`200` `DELETE`) -> reapply (`202` `PENDING`) -> `ACTIVE` (`200` `APPROVE`) |
| 6 | Group privacy & atomic concurrency: leader phone (`+256700000015`) returned only to ungrouped offering student (`200`), blocked for already-grouped callers (`409`), absent from active group listings, outsider member list denied (`403`/`404`), request approval (`200`) + duplicate conflict (`409`), concurrent `POST /groups` allocating distinct atomic sequence numbers (`5` and `6`), archive (`DELETE`) hiding group from active lists, and post-archive creation allocating `7` without reusing `6` |
| 7 | Representative operations: `/work-queue` (`enrollment`, `groups`, `issues` all `ready`, `partialFailure: false`), flat CSV preview (`structureType: 'FLAT'`), dry-run (`enrolled: 1`, `errors: 0`, 0 DB rows written), execute (`enrolled: 1`), and `ExcelJS` XLSX verification confirming `=HYPERLINK(...)` formula neutralization (`'=HYPERLINK(...)`) + `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` on `/export` and `/groups/export` |
| 8 | Coursework & future planning: assignment creation, Group 1 submission, student issue creation & rep resolution, future academic-year preview warning on missing Year 3 plan -> `CSC3101` + recurring plan v2 -> clean preview (`warnings: []`, `conflicts: []`) -> `2027/2028` generation `COMPLETED` while preserving `2026/2027` offering counts unchanged |
| 9 | Authenticated SSR sweep returning HTTP `200` with zero error markers across rep (17 routes), group leader (10 routes), admin (6 routes), and limited student (5 routes), plus HTML checks verifying `/` & `/groups` withheld private course data and active group actions for `limited@personal.example.test` |

---

## 2. Live Responsive Browser, Accessibility & Theme Evidence

Live UI checks ran against a local `next start` instance backed by seeded synthetic data using **Mozilla Firefox 160.0 headless (W3C WebDriver BiDi)** across `39` check entries:

- **Viewports & zoom tested:** Desktop `1280×800`, Mobile `390×844` (`dpr: 2`), and 200% reflow `640×400` (`dpr: 2`) across public (`/login`, `/register`, `/privacy`, `/terms`), representative (`/`, `/roster`, `/groups`, `/materials`, `/assignments`, `/issues`, `/enroll`), limited student (`/`, `/enroll`, `/groups`), and admin (`/admin/academic-planning`, `/admin/identifier-claims`) pages.
- **Layout & error health:** `0px` horizontal overflow (`maxOverflow: 0`) on every checked viewport/zoom state, `0` crash/unavailable banners (`Dashboard unavailable`, `Could not load this page`), and `0` server `>= 500` responses.
- **Themes & contrast:** Verified both **Light** and **Dark** themes via the UI theme toggle (`h1Contrast` `15.81:1`–`19.41:1`; `pContrast` `8.04:1`–`15.81:1`).
- **Keyboard accessibility:** Verified visible `Tab` focus outlines (`2px solid`) on links/scrollable table regions on `/privacy`, and confirmed mobile navigation drawer opening via `button[aria-label="Open navigation"]` and dismissal with `Escape`.
- **P1 Limited-Account UX/Privacy Fix Resolved:** Live inspection identified that unverified personal-email accounts visiting `/groups` or `/` when `resolveAuthorizedOffering(scope)` returned `null` previously rendered generic empty `0/0` KPIs with `Auto-assign me` or enrollment-first copy. [`apps/web/src/app/(dashboard)/groups/page.tsx`](../apps/web/src/app/(dashboard)/groups/page.tsx) and [`apps/web/src/app/(dashboard)/page.tsx`](../apps/web/src/app/(dashboard)/page.tsx) now withhold group controls/fake KPIs and prompt school-webmail verification cleanly. Verified via static `.agents/skills/impeccable/scripts/impeccable detect` (`0` regex findings; element-level rules require Chrome), `apps/web` tests/build, updated Firefox mobile captures, and Step 9 SSR assertions.
- **Environment verification limits:** Chrome/Chromium, Chrome DevTools, and live-URL `impeccable detect http://...` were unavailable in this container environment (no Chromium binary installed). Firefox BiDi logged `36` console entries strictly from offline sandbox blocks to `https://fonts.gstatic.com` / `fedoraproject.org`, ServiceWorker precache fetch rejections for blocked external fonts, and fallback MIME warnings on `/login` (`text/html`), with zero JavaScript application runtime exceptions.

---

## 3. Database Migration, Backup/Restore & Retention Rehearsal

Rehearsed reproducibly on ephemeral Docker PostgreSQL 16 via `bash scripts/ops/rehearse-backup-restore.sh`:

- **Migrations:** All `15` Prisma migrations in [`packages/database/prisma/migrations/`](../packages/database/prisma/migrations/) applied cleanly on a fresh database (`127.0.0.1:55433`, verified with TCP `psql` readiness).
- **Backup & clean restore:** Custom-format `pg_dump` archive (`115962` bytes) restored cleanly via `pg_restore --exit-on-error` into `talora_restore_verify`, passing `prisma migrate diff --exit-code` (`No difference detected.`) and `node scripts/check-login-db-ready.cjs` (`Login database schema is ready.`).
- **Row-count parity & retention preservation:** Verified exact parity across source, restored, and post-retention-cleanup databases (`Inst,User,Offering,Group,Enroll,Sub,Issue,TT`: `2,14,4,4,14,1,2,2`) after running `scripts/ops/retention-cleanup.cjs` in dry-run and `--apply --confirm=CONFIRM:talora_seed_disposable` modes.
- **Repeatable disposable synthetic seed:** `npm run prisma:seed -w packages/database` runs idempotently on `talora_seed_disposable` producing `2,14,4,4` (`Institution,User,CourseOffering,Group`).

---

## 4. CI, Branch Protection & Recovery PR Trail

- **Local CI equivalent (`npm run ci:local`):** Executes security audit & secret hygiene (`JOB 0`), OpenAPI parity + Prisma generate + 6-workspace TypeScript checks (`JOB 1`), root ESLint (`JOB 2`), unit tests + coverage + seed/ops guard tests (`JOB 3`), schema/smoke/repeatable seed/retention validation (`JOB 4`), legacy unbaselined DB upgrade path (`JOB 5`), real Postgres transactional DB integration suites (`JOB 6`), and production workspace build + live seeded cross-role E2E + `git diff --check` (`JOB 7`).
- **Branch protection on `master`:** Configured with `strict: true` and `enforce_admins: true` requiring `Vercel – talora-course-management-web` and `Vercel Preview Comments` before every merge (`docs/BRANCH_PROTECTION_AND_MERGE_POLICY.md`), compensating for unavailable GitHub Actions runner minutes on the repository plan.
- **Merged recovery PR sequence (`master`):** `#201` (roster import policy/preview), `#202` (auth sessions, academic APIs, enrollment audit), `#203` (notification delivery state, worker jobs, R2 storage), `#204` (structured observability, security headers, OpenAPI parity), `#205` (Markdown, PowerPoint, Word, and PDF materials upload), `#206` (resumable activation, enrollment states, group privacy UX), `#207` (prioritized rep work queue & 4-step academic year publishing), `#208` (role navigation, offering context, group preview, WCAG AA tokens), `#209` (local Docker setup, synthetic seed, merge guards — `#18`, `#19`, `#27`), `#210` (privacy notice `/privacy` & `/terms`, retention tooling, ops runbooks — `#63`), followed by this final verification PR (`#84`, `#55`).

---

## 5. Non-Code Launch Prerequisites Before Real Student Data Import

Code and synthetic CI gates alone do not authorize live student onboarding. Before importing real rosters into production, operators and the onboarding institution must complete:

1. **Physical-device SMS verification:** Test Firebase Phone Auth on real carrier handsets against the production Vercel domain (never infer live SMS delivery from Firebase test numbers).
2. **Institutional legal & privacy signoff:** Set institutional `NEXT_PUBLIC_PRIVACY_CONTACT` and `NEXT_PUBLIC_APP_URL`, confirm `/privacy` and `/terms` disclosures, retention schedule, and subprocessor inventory ([Privacy Operations & Retention](PRIVACY_AND_RETENTION.md)).
3. **Production Cloudflare R2 bucket verification:** Confirm bucket CORS allows `PUT` with `Content-Type` strictly from the production web origin and configure lifecycle cleanup for incomplete uploads (the optional local `minio/minio` image pull was blocked by container registry access in this test environment).
4. **Production database backup & preflight:** Capture a Neon snapshot/branch and run `node scripts/check-migration-readiness.cjs` per [Operations Runbook](OPERATIONS_RUNBOOK.md) before promoting real institution data.
