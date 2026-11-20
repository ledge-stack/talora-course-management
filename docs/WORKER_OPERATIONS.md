# Background Worker Architecture & Operations

## Design Decision (#25)

Talora deliberately uses a **PostgreSQL-backed periodic maintenance and recovery worker** (`@talora/worker`) rather than introducing an external queue pipeline where synchronous ACID handlers already guarantee consistency:

- **Roster imports (`/api/v1/roster-import/execute`)**: Execute synchronously with per-row serializable transactions (`commitImportEnrollment`, `createOrJoinImportedGroup`) and return structured per-row feedback to the representative.
- **Roster & group exports (`/api/v1/offerings/[id]/export`, `/api/v1/offerings/[id]/groups/export`)**: Generate Excel workbooks synchronously on authenticated representative/admin GET requests with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` (no persistent export files stored in R2).
- **In-app notifications**: Written transactionally inside the originating business transaction (`recordInAppNotification` / `recordInAppNotifications`) with deterministic `dedupeKey` uniqueness (`IN_APP` is the only currently supported delivery channel).
- **Worker responsibility**: `@talora/worker` periodically cleans expired rate-limit and auth tokens and recovers any stalled `PENDING` `IN_APP` notifications left mid-flight.

## Jobs & Bounded Resource Controls

All limits are defined in `WORKER_LIMITS` inside [`apps/worker/src/jobs.ts`](../apps/worker/src/jobs.ts):

1. **Expired Rate Limit Cleanup (`cleanupExpiredRateLimits`)**
   - Deletes `RateLimitBucket` rows where `expiresAt < now`.
2. **Expired Auth Artifact Cleanup (`cleanupExpiredAuthArtifacts`)**
   - Deletes expired `PendingEmailChange` rows (`expiresAt < now`).
   - Deletes expired `MobileSession` rows (`expiresAt < now`) and revoked sessions older than `7` days (`revokedAt < now - 7d`).
3. **Pending In-App Notification Recovery (`recoverPendingInAppNotifications`)**
   - Scans at most `WORKER_LIMITS.maxNotificationBatch` (`100`, capped at `200`) stale `IN_APP` notifications (`deliveryStatus = 'PENDING'` and `createdAt <= now - stalePendingMs`).
   - Uses conditional atomic `updateMany({ where: { id, deliveryStatus: 'PENDING' } })` so restarts or concurrent workers cannot double-deliver a notification.
   - Records reaching `maxDeliveryAttempts` (`5`) transition atomically to `FAILED` with `lastErrorCode = 'MAX_ATTEMPTS_EXCEEDED'` without logging message text, recipient contact info, or credentials.

## Overlap Guard, Error Isolation & Graceful Shutdown

- **Per-job error isolation**: Each job inside `runMaintenanceCycle` runs in its own `try/catch` block so a transient failure in one cleanup job does not block notification recovery or subsequent cycles.
- **No overlapping ticks**: `createMaintenanceScheduler` coalesces concurrent `runOnce()` calls on the active `inFlight` promise.
- **Graceful shutdown**: On `SIGTERM` or `SIGINT`, [`apps/worker/src/index.ts`](../apps/worker/src/index.ts) stops scheduling new ticks, awaits any active maintenance cycle, disconnects Prisma (`db.$disconnect()`), and exits cleanly.

## Environment & Deployment Dependencies

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Must parse as a `postgres:` or `postgresql:` URL; worker refuses startup otherwise. |
| `WORKER_INTERVAL_MS` | No | Default `300000` (5 minutes); clamped to `[10000, 3600000]`. |

- **Deployment dependency**: PostgreSQL schema migrations must be applied before deploying updated worker builds. Redis/BullMQ is **not** required for `@talora/worker` maintenance scheduling in the current release (`REDIS_URL` remains an environment variable for future queue use only).
- **Operational ownership**: Run a single maintenance worker replica in production/staging alongside the web app (`npm run build -w @talora/worker && npm run start -w @talora/worker`), monitor structured JSON stderr/stdout logs with `module: "Worker"`, and alert on repeated `CLEANUP_*` or `RECOVER_NOTIFICATIONS` errors.
