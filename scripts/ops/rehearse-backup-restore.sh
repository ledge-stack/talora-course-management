#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

PG_PORT="${TALORA_REHEARSAL_PG_PORT:-55433}"
PG_CONTAINER="talora-ops-restore-pg-$$"
DUMP_FILE="/tmp/talora-rehearsal-$$.dump"

SOURCE_DB_URL="postgresql://talora:talorapassword@127.0.0.1:${PG_PORT}/talora_seed_disposable"
RESTORE_DB_URL="postgresql://talora:talorapassword@127.0.0.1:${PG_PORT}/talora_restore_verify"

cleanup() {
  rm -f "$DUMP_FILE"
  docker rm -f "$PG_CONTAINER" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "==> Starting ephemeral Docker Postgres 16 for backup/restore rehearsal (127.0.0.1:${PG_PORT})"
docker run -d --name "$PG_CONTAINER" \
  -p "127.0.0.1:${PG_PORT}:5432" \
  -e POSTGRES_USER=talora \
  -e POSTGRES_PASSWORD=talorapassword \
  -e POSTGRES_DB=talora_seed_disposable \
  postgres:16-alpine >/dev/null

for _ in $(seq 1 30); do
  if docker exec -e PGPASSWORD=talorapassword "$PG_CONTAINER" psql -h 127.0.0.1 -U talora -d talora_seed_disposable -tAc "SELECT 1" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
docker exec -e PGPASSWORD=talorapassword "$PG_CONTAINER" psql -h 127.0.0.1 -U talora -d talora_seed_disposable -tAc "SELECT 1" >/dev/null

docker exec "$PG_CONTAINER" psql -U talora -d talora_seed_disposable -c "CREATE DATABASE talora_restore_verify;" >/dev/null

echo "==> Deploying schema and seeding synthetic disposable database"
DATABASE_URL="$SOURCE_DB_URL" DIRECT_URL="$SOURCE_DB_URL" \
  npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma

NODE_ENV=test TALORA_ALLOW_DESTRUCTIVE_SEED=yes \
  DATABASE_URL="$SOURCE_DB_URL" DIRECT_URL="$SOURCE_DB_URL" \
  npm run prisma:seed -w packages/database

echo "==> Creating custom-format pg_dump archive"
docker exec "$PG_CONTAINER" pg_dump -U talora --format=custom talora_seed_disposable > "$DUMP_FILE"
dump_bytes="$(wc -c < "$DUMP_FILE")"
echo "Archive created: ${dump_bytes} bytes"
[ "$dump_bytes" -gt 1024 ]

echo "==> Restoring archive into talora_restore_verify"
docker exec -i "$PG_CONTAINER" pg_restore -U talora --no-owner --no-privileges --exit-on-error -d talora_restore_verify < "$DUMP_FILE"

echo "==> Verifying restored schema and login readiness"
npx prisma migrate diff --from-url "$RESTORE_DB_URL" --to-schema-datamodel packages/database/prisma/schema.prisma --exit-code
DATABASE_URL="$RESTORE_DB_URL" node scripts/check-login-db-ready.cjs

count_query='SELECT (SELECT count(*) FROM "Institution") || '\'','\'' || (SELECT count(*) FROM "User") || '\'','\'' || (SELECT count(*) FROM "CourseOffering") || '\'','\'' || (SELECT count(*) FROM "Group") || '\'','\'' || (SELECT count(*) FROM "Enrollment") || '\'','\'' || (SELECT count(*) FROM "Submission") || '\'','\'' || (SELECT count(*) FROM "Issue") || '\'','\'' || (SELECT count(*) FROM "TimetableEvent");'
source_counts="$(docker exec "$PG_CONTAINER" psql -U talora -d talora_seed_disposable -tAc "$count_query")"
restored_counts="$(docker exec "$PG_CONTAINER" psql -U talora -d talora_restore_verify -tAc "$count_query")"
echo "Source counts (Inst,User,Offering,Group,Enroll,Sub,Issue,TT):   $source_counts"
echo "Restored counts (Inst,User,Offering,Group,Enroll,Sub,Issue,TT): $restored_counts"
[ "$source_counts" = "$restored_counts" ]

echo "==> Exercising retention cleanup dry-run and confirmed apply on disposable DB"
NODE_ENV=test DATABASE_URL="$SOURCE_DB_URL" \
  node scripts/ops/retention-cleanup.cjs
NODE_ENV=test DATABASE_URL="$SOURCE_DB_URL" \
  node scripts/ops/retention-cleanup.cjs --apply --confirm=CONFIRM:talora_seed_disposable

post_cleanup_counts="$(docker exec "$PG_CONTAINER" psql -U talora -d talora_seed_disposable -tAc "$count_query")"
echo "Post-cleanup counts (academic records preserved):              $post_cleanup_counts"
[ "$post_cleanup_counts" = "$source_counts" ]

echo "==> Backup, restore, and retention rehearsal PASSED."
