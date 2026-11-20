#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PG_PORT=55432
REDIS_PORT=56379
PG_CONTAINER="talora-ci-pg-$$"
REDIS_CONTAINER="talora-ci-redis-$$"
PREFLIGHT_FILE="/tmp/talora-preflight-$$.txt"

TALORA_DB_URL="postgresql://talora:talorapassword@127.0.0.1:${PG_PORT}/taloradb"
LEGACY_DB_URL="postgresql://talora:talorapassword@127.0.0.1:${PG_PORT}/legacydb"
IMPORT_DB_URL="postgresql://talora:talorapassword@127.0.0.1:${PG_PORT}/talora_import_test"
SEED_DB_URL="postgresql://talora:talorapassword@127.0.0.1:${PG_PORT}/talora_seed_disposable"
LOCAL_REDIS_URL="redis://127.0.0.1:${REDIS_PORT}"
LOCAL_JWT_SECRET="ci-disposable-local-example-secret-32-chars"

cleanup() {
  rm -f "$PREFLIGHT_FILE"
  docker rm -f "$PG_CONTAINER" >/dev/null 2>&1 || true
  docker rm -f "$REDIS_CONTAINER" >/dev/null 2>&1 || true
}
trap cleanup EXIT

log_step() {
  printf '\n\033[1;34m==> %s\033[0m\n' "$1"
}

log_step "Starting ephemeral Docker Postgres (127.0.0.1:${PG_PORT}) and Redis (127.0.0.1:${REDIS_PORT})"
docker run -d --name "$PG_CONTAINER" \
  -p "127.0.0.1:${PG_PORT}:5432" \
  -e POSTGRES_USER=talora \
  -e POSTGRES_PASSWORD=talorapassword \
  -e POSTGRES_DB=taloradb \
  postgres:16-alpine >/dev/null

docker run -d --name "$REDIS_CONTAINER" \
  -p "127.0.0.1:${REDIS_PORT}:6379" \
  redis:7-alpine >/dev/null

for _ in $(seq 1 30); do
  if docker exec -e PGPASSWORD=talorapassword "$PG_CONTAINER" psql -h 127.0.0.1 -U talora -d taloradb -tAc "SELECT 1" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
docker exec -e PGPASSWORD=talorapassword "$PG_CONTAINER" psql -h 127.0.0.1 -U talora -d taloradb -tAc "SELECT 1" >/dev/null

for _ in $(seq 1 20); do
  if [ "$(docker exec "$REDIS_CONTAINER" redis-cli ping 2>/dev/null || true)" = "PONG" ]; then
    break
  fi
  sleep 1
done
[ "$(docker exec "$REDIS_CONTAINER" redis-cli ping)" = "PONG" ]

docker exec "$PG_CONTAINER" psql -U talora -d taloradb -c "CREATE DATABASE legacydb;" >/dev/null
docker exec "$PG_CONTAINER" psql -U talora -d taloradb -c "CREATE DATABASE talora_import_test;" >/dev/null
docker exec "$PG_CONTAINER" psql -U talora -d taloradb -c "CREATE DATABASE talora_seed_disposable;" >/dev/null

# Override any workspace .env database/redis settings with disposable local containers
export DATABASE_URL="$TALORA_DB_URL"
export DIRECT_URL="$TALORA_DB_URL"
export REDIS_URL="$LOCAL_REDIS_URL"
export JWT_SECRET="${LOCAL_JWT_SECRET}"
unset TALORA_IMPORT_DB_TEST || true

log_step "JOB 0: Security audit & secret hygiene"
npm run security:audit
npm run security:secrets

log_step "JOB 1: OpenAPI contracts, Prisma generate & TypeScript checks"
npm run contracts:validate
npm run prisma:generate -w packages/database
rm -rf apps/web/.next/types
npx tsc --noEmit -p packages/domain/tsconfig.json
npx tsc --noEmit -p packages/auth/tsconfig.json
npx tsc --noEmit -p packages/observability/tsconfig.json
npx tsc --noEmit -p packages/contracts/tsconfig.json
npx tsc --noEmit -p apps/worker/tsconfig.json
npx tsc --noEmit -p apps/web/tsconfig.json

log_step "JOB 2: Root ESLint"
npm run lint

log_step "JOB 3: Unit tests & seed safety"
npm test -w packages/domain -- --coverage --coverageReporters=text-summary
npm test -w packages/auth
npm test -w packages/observability --if-present
npm test -w packages/contracts --if-present
npm test -w apps/worker --if-present
node --test packages/database/prisma/seed-safety.test.cjs
node --test scripts/ops/ops-safety.test.cjs
npm run test -w apps/web

log_step "JOB 4: Validate fresh database schema & local startup smoke"
npx prisma validate --schema=packages/database/prisma/schema.prisma
npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel packages/database/prisma/schema.prisma --exit-code
node scripts/check-login-db-ready.cjs
node scripts/test-reapplication-migration.cjs
node scripts/test-divergent-migration-reconciliation.cjs
TALORA_LOCAL_SMOKE=1 bash scripts/smoke-local-startup.sh
(
  export DATABASE_URL="$SEED_DB_URL"
  export DIRECT_URL="$SEED_DB_URL"
  export TALORA_ALLOW_DESTRUCTIVE_SEED=yes
  export NODE_ENV=test
  npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma
  npm run prisma:seed -w packages/database
  npm run prisma:seed -w packages/database
  seed_counts="$(docker exec "$PG_CONTAINER" psql -U talora -d talora_seed_disposable -tAc 'SELECT (SELECT count(*) FROM "Institution") || '\'','\'' || (SELECT count(*) FROM "User") || '\'','\'' || (SELECT count(*) FROM "CourseOffering") || '\'','\'' || (SELECT count(*) FROM "Group");')"
  echo "Repeatable disposable seed counts (Institution,User,CourseOffering,Group): $seed_counts"
  [ "$seed_counts" = "2,14,4,4" ]
  node scripts/ops/retention-cleanup.cjs
  node scripts/ops/retention-cleanup.cjs --apply --confirm=CONFIRM:talora_seed_disposable
  post_retention_counts="$(docker exec "$PG_CONTAINER" psql -U talora -d talora_seed_disposable -tAc 'SELECT (SELECT count(*) FROM "Institution") || '\'','\'' || (SELECT count(*) FROM "User") || '\'','\'' || (SELECT count(*) FROM "CourseOffering") || '\'','\'' || (SELECT count(*) FROM "Group");')"
  [ "$post_retention_counts" = "2,14,4,4" ]
)

log_step "JOB 5: Validate existing database upgrade path (legacydb)"
(
  export DATABASE_URL="$LEGACY_DB_URL"
  export DIRECT_URL="$LEGACY_DB_URL"
  npx prisma db execute --schema=packages/database/prisma/schema.prisma --file=packages/database/prisma/migrations/20260812000000_init/migration.sql
  npx prisma db execute --schema=packages/database/prisma/schema.prisma --file=tests/fixtures/legacy-membership.sql

  if node scripts/check-migration-readiness.cjs > "$PREFLIGHT_FILE" 2>&1; then
    echo "Preflight incorrectly accepted an unbaselined database"
    exit 1
  fi
  cat "$PREFLIGHT_FILE"
  grep -q BASELINE_MISSING "$PREFLIGHT_FILE"
  grep -q MISSING_ENROLLMENTS "$PREFLIGHT_FILE"

  npx prisma migrate resolve --applied 20260812000000_init --schema=packages/database/prisma/schema.prisma

  if node scripts/check-migration-readiness.cjs > "$PREFLIGHT_FILE" 2>&1; then
    echo "Preflight incorrectly accepted an orphan membership"
    exit 1
  fi
  grep -q MISSING_ENROLLMENTS "$PREFLIGHT_FILE"
  if grep -q BASELINE_MISSING "$PREFLIGHT_FILE"; then
    echo "BASELINE_MISSING unexpectedly remained after resolve"
    exit 1
  fi

  npx prisma db execute --schema=packages/database/prisma/schema.prisma --file=tests/fixtures/reconciled-enrollment.sql
  node scripts/check-migration-readiness.cjs
  npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma
  npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel packages/database/prisma/schema.prisma --exit-code
  node scripts/check-login-db-ready.cjs
  node scripts/test-divergent-migration-reconciliation.cjs
)

log_step "JOB 6: Real Postgres transactional DB integration tests (talora_import_test)"
(
  export DATABASE_URL="$IMPORT_DB_URL"
  export DIRECT_URL="$IMPORT_DB_URL"
  export TALORA_IMPORT_DB_TEST=1
  npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma
  npm run test -w apps/web -- --reporter=dot src/test/roster-import-enrollment-db.test.ts
  npm run test -w apps/web -- --reporter=dot src/test/reset-password-db.test.ts
  npm run test -w apps/web -- --reporter=dot src/test/verify-email-db.test.ts
  npm run test -w apps/web -- --reporter=dot src/test/notification-delivery-db.test.ts
)

log_step "JOB 7: Production build, seeded cross-role E2E & git diff hygiene"
npm run build
(
  export DATABASE_URL="$SEED_DB_URL"
  export DIRECT_URL="$SEED_DB_URL"
  export TALORA_ALLOW_DESTRUCTIVE_SEED=yes
  export NODE_ENV=test
  npm run prisma:seed -w packages/database
  PORT=3105 HOSTNAME=127.0.0.1 NODE_ENV=production npm exec -w apps/web -- next start -H 127.0.0.1 -p 3105 >/tmp/talora-ci-next-$$.log 2>&1 &
  next_pid=$!
  trap 'kill "$next_pid" >/dev/null 2>&1 || true; wait "$next_pid" >/dev/null 2>&1 || true; rm -f "/tmp/talora-ci-next-$$.log"' EXIT
  for _ in $(seq 1 30); do
    if curl -fsS http://127.0.0.1:3105/api/v1/health >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  curl -fsS http://127.0.0.1:3105/api/v1/health >/dev/null
  E2E_BASE_URL=http://127.0.0.1:3105 node scripts/verify-cross-role-e2e.mjs
)
git checkout -- apps/web/next-env.d.ts 2>/dev/null || true
git diff --check

printf '\n\033[1;32mALL LOCAL CI CHECKS PASSED.\033[0m\n'
