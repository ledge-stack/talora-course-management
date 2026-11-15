#!/usr/bin/env bash
set -eu

# Use only a disposable test database and Redis instance. The caller supplies
# DATABASE_URL, REDIS_URL and JWT_SECRET after applying migrations.
: "${DATABASE_URL:?Set DATABASE_URL to a disposable test database}"
: "${REDIS_URL:?Set REDIS_URL to a disposable test Redis}"
: "${JWT_SECRET:?Set a test JWT_SECRET}"
: "${TALORA_LOCAL_SMOKE:?Set TALORA_LOCAL_SMOKE=1 for a disposable environment}"

# A running worker consumes jobs, so refuse nonlocal or ambiguous targets.
node <<'NODE'
try {
  const db = new URL(process.env.DATABASE_URL);
  const redis = new URL(process.env.REDIS_URL);
  const local = url => ['localhost', '127.0.0.1'].includes(url.hostname);
  if (process.env.TALORA_LOCAL_SMOKE !== '1' || process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production' || !['postgres:', 'postgresql:'].includes(db.protocol) ||
      !local(db) || db.pathname !== '/taloradb' || db.hash || [...db.searchParams].some(([key, value]) => key !== 'schema' || value !== 'public') ||
      redis.protocol !== 'redis:' || !local(redis) || redis.search || redis.hash) throw new Error();
} catch {
  console.error('Refusing startup smoke test: use explicitly enabled disposable local services.');
  process.exit(1);
}
NODE

web_log="${RUNNER_TEMP:-/tmp}/talora-local-web-smoke.log"
worker_log="${RUNNER_TEMP:-/tmp}/talora-local-worker-smoke.log"
setsid npm run dev -w apps/web >"$web_log" 2>&1 &
web_pid=$!
setsid npm run dev -w apps/worker >"$worker_log" 2>&1 &
worker_pid=$!
cleanup() {
  kill -- "-$web_pid" "-$worker_pid" 2>/dev/null || true
}
trap cleanup EXIT

for ((attempt=0; attempt<45; attempt++)); do
  if curl -fsS --max-time 3 http://localhost:3000/api/v1/health >/dev/null 2>&1 &&
     grep -q 'Worker ready and listening on import-jobs queue' "$worker_log"; then
    echo 'Web database readiness and worker startup passed.'
    exit 0
  fi
  if ! kill -0 "$web_pid" 2>/dev/null || ! kill -0 "$worker_pid" 2>/dev/null; then
    break
  fi
  sleep 2
done
echo 'Local startup smoke test failed:' >&2
cat "$web_log" "$worker_log" >&2
exit 1
