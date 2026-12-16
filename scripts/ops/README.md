# Guarded Operations Scripts (`scripts/ops/`)

All maintenance, cleanup, and rehearsal scripts live under `scripts/ops/` and enforce fail-closed environment guards via [`ops-safety.cjs`](ops-safety.cjs).

## Safety Rules

- **Production blocked by default**: every script aborts before connecting if `NODE_ENV=production` or `VERCEL_ENV=production`.
- **Dry-run by default**: Node maintenance scripts preview redacted targets and affected row counts and exit without writing unless `--apply` is explicitly supplied.
- **Explicit typed confirmation**: writes require `--confirm=CONFIRM:<dbName>` (for `retention-cleanup.cjs`) or `--confirm=RESET:<dbName>` (for `reset-disposable-db.cjs`).
- **Disposables only for reset**: `reset-disposable-db.cjs` additionally invokes `assertSafeSeedTarget` and refuses anything other than `talora_seed_disposable` on `localhost` / `127.0.0.1` with `TALORA_ALLOW_DESTRUCTIVE_SEED=yes`.
- **No PII or credential logging**: scripts log only redacted target strings (`protocol://host:port/db`) and aggregate counts.

## Available Commands

### 1. Retention Cleanup (`retention-cleanup.cjs`)

Deletes expired rate-limit buckets, expired pending email-change tokens, expired/revoked mobile sessions beyond the grace window (default 30 days), expired unconsumed user verification/reset token fields (without deleting accounts), and read notifications older than the retention window (default 180 days).

```bash
# Dry-run preview against local disposable DB
NODE_ENV=development DATABASE_URL='postgresql://talora:talorapassword@127.0.0.1:5432/talora_seed_disposable?schema=public' \
  node scripts/ops/retention-cleanup.cjs

# Apply after reviewing preview counts
NODE_ENV=development DATABASE_URL='postgresql://talora:talorapassword@127.0.0.1:5432/talora_seed_disposable?schema=public' \
  node scripts/ops/retention-cleanup.cjs --apply --confirm=CONFIRM:talora_seed_disposable
```

### 2. Disposable Database Reset (`reset-disposable-db.cjs`)

```bash
# Dry-run row preview
NODE_ENV=test TALORA_ALLOW_DESTRUCTIVE_SEED=yes \
  DATABASE_URL='postgresql://talora:talorapassword@127.0.0.1:5432/talora_seed_disposable?schema=public' \
  node scripts/ops/reset-disposable-db.cjs

# Confirmed reset
NODE_ENV=test TALORA_ALLOW_DESTRUCTIVE_SEED=yes \
  DATABASE_URL='postgresql://talora:talorapassword@127.0.0.1:5432/talora_seed_disposable?schema=public' \
  node scripts/ops/reset-disposable-db.cjs --apply --confirm=RESET:talora_seed_disposable
```

### 3. Backup, Restore & Retention Rehearsal (`rehearse-backup-restore.sh`)

Starts an ephemeral Docker `postgres:16-alpine` instance on port `55433`, runs migrations + synthetic seed, takes a `pg_dump --format=custom` snapshot, restores it into `talora_restore_verify`, checks `prisma migrate diff` + `check-login-db-ready.cjs`, verifies exact table count parity, and runs retention cleanup without altering `.env`.

```bash
bash scripts/ops/rehearse-backup-restore.sh
```

### 4. Makerere CoCIS SCIT & EASLIS Catalog Provisioner (`provision-cocis-catalog.cjs`)

Idempotently provisions official SCIT (`BSCS`, `BIST`, `BSSE`) programs, official course units, curriculum plans, EASLIS (`BLIS`, `BRAM`) cohorts pending unit publication, and Semester 2 (`2027-01-16` to `2027-05-16`) offerings for an institution.

```bash
# Dry-run preview against local disposable DB
NODE_ENV=development DATABASE_URL='postgresql://talora:talorapassword@127.0.0.1:5432/talora_seed_disposable?schema=public' \
  node scripts/ops/provision-cocis-catalog.cjs --institution-code=SYN-UNI

# Apply with explicit confirmation
NODE_ENV=development DATABASE_URL='postgresql://talora:talorapassword@127.0.0.1:5432/talora_seed_disposable?schema=public' \
  node scripts/ops/provision-cocis-catalog.cjs --institution-code=SYN-UNI --apply --confirm=CONFIRM:talora_seed_disposable
```
