# Branch Protection & Safe Merge Policy (`master`)

## 1. Default Branch & Merge Model

- **Default & protected branch:** `master` (verified via `gh repo view --json defaultBranchRef`).
- **Pull-request workflow:** Changes land on `master` through scoped PRs with conventional titles (`type(scope): description`) and issue references (`Closes #<id>` or `Refs #<id>`).
- **Merge authorization:** Repository owner/authorized automation may merge as soon as all required checks pass on the current PR head (`required_pull_request_reviews: null` — no manual approval bottleneck blocking automated verified merges).

## 2. Active GitHub Branch Protection Settings on `master`

Configured via `PUT /repos/ledge-stack/talora-course-management/branches/master/protection` and verified live:

- **`strict: true`** — Branch must be up to date with `master` before merge; stale check results on outdated bases are rejected.
- **`required_status_checks.contexts`:**
  - `Vercel – talora-course-management-web` (App ID `8329`)
  - `Vercel Preview Comments` (App ID `8329`)
- **`enforce_admins: true`** — Prevents bypassing status checks via unchecked direct pushes to `master`, even for repository administrators.
- **`allow_force_pushes: false`** & **`allow_deletions: false`** — Protects commit history and branch availability.

## 3. Local & GitHub Actions Verification Gate

Every PR must pass **both** the Vercel preview checks on GitHub **and** the complete local Docker CI-equivalent suite (`npm run ci:local`, `scripts/ci-local.sh`) prior to pushing/merging:

1. **JOB 0 — Security:** `npm run security:audit` (0 critical/high production advisories) and `npm run security:secrets` (secret & credential hygiene across all tracked files).
2. **JOB 1 — Contracts & TypeScript:** `npm run contracts:validate` (100% OpenAPI-to-route parity), `prisma generate`, and `tsc --noEmit` across all 6 workspaces (`domain`, `auth`, `observability`, `contracts`, `worker`, `web`).
3. **JOB 2 — Lint:** Root ESLint (`npm run lint`) with 0 errors.
4. **JOB 3 — Unit & Seed Guards:** Domain coverage tests, auth/observability/contracts/worker unit tests, `node --test packages/database/prisma/seed-safety.test.cjs`, and `apps/web` Vitest suite.
5. **JOB 4 — Fresh DB, Startup Smoke & Repeatable Seed:** `prisma validate`, `prisma migrate deploy`, schema drift diff check (`migrate diff --exit-code`), login readiness check, reapplication & divergent migration checks, local `web` + `worker` startup health smoke (`scripts/smoke-local-startup.sh`), and two consecutive `npx prisma db seed` runs on `talora_seed_disposable`.
6. **JOB 5 — Legacy DB Upgrade Path:** Unbaselined legacy database detection, baseline resolution (`20260812000000_init`), orphan membership preflight blocking, enrollment reconciliation, full migration deploy, and drift check.
7. **JOB 6 — Transactional DB Integration Tests:** Real PostgreSQL transactional suites (`roster-import-enrollment-db.test.ts`, `reset-password-db.test.ts`, `verify-email-db.test.ts`, `notification-delivery-db.test.ts`).
8. **JOB 7 — Production Build & Diff Hygiene:** Full workspace build (`npm run build`) and clean `git diff --check`.

## 4. Hosted GitHub Actions & Plan Notes

- `.github/workflows/ci.yml` configures concurrency cancellation (`cancel-in-progress: true`), PR title/issue validation (`PR Hygiene Checks`), OpenAPI parity (`Validate OpenAPI contracts and route parity`), repeatable disposable seed verification, migration validation, and production builds.
- When GitHub Actions hosted billing/runner minutes are unavailable on this account, requiring the hosted CI job names (`Production Dependency Security Audit`, `Type Check`, `Lint`, `Unit Tests`, `Validate Database Schema`, `Validate Existing Database Upgrade`, `Roster Import Transaction Tests`, `Build`, `PR Hygiene Checks`) in `required_status_checks.contexts` would deadlock all merges. Instead, `master` requires the active `Vercel – talora-course-management-web` and `Vercel Preview Comments` checks via GitHub branch protection and gates every PR on `npm run ci:local`. Once hosted GitHub Actions runner quota is restored, add those CI check names back into `required_status_checks.contexts` with:

```bash
gh api -X PUT repos/ledge-stack/talora-course-management/branches/master/protection --input - <<'JSON'
{
  "required_status_checks": {
    "strict": true,
    "contexts": [
      "Vercel – talora-course-management-web",
      "Vercel Preview Comments",
      "Production Dependency Security Audit",
      "Type Check",
      "Lint",
      "Unit Tests",
      "Validate Database Schema",
      "Validate Existing Database Upgrade",
      "Roster Import Transaction Tests",
      "Build",
      "PR Hygiene Checks"
    ]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": null,
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
JSON
```

- **Flutter / Android CI (#142):** Mobile client development is currently paused and its Android CI job remains disabled until Flutter work resumes.
