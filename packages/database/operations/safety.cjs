const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function getTarget() {
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) throw new Error('DATABASE_URL is required.');

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL URL.');
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('Only PostgreSQL database URLs are accepted.');
  }

  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!database) throw new Error('DATABASE_URL must name a database.');
  return { host: parsed.hostname.toLowerCase().replace(/^\[|\]$/g, ''), database };
}

function option(name) {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
}

function announceTarget(operation) {
  const { host, database } = getTarget();
  const label = process.env.DATABASE_TARGET || 'unverified target';
  console.log(`${operation} target: ${host}/${database} (${label})`);
  return { host, database };
}

function authorizeWrite(operation) {
  const target = announceTarget(operation);
  const writeRequested = process.argv.includes('--write');
  const dryRunRequested = process.argv.includes('--dry-run');

  if (dryRunRequested && writeRequested) {
    throw new Error('Choose either --dry-run or --write, not both.');
  }
  if (!writeRequested || dryRunRequested) {
    console.log('Dry run: no writes will be performed.');
    return false;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('Destructive operations are disabled when NODE_ENV=production.');
  }
  if (process.env.DATABASE_TARGET !== 'disposable') {
    throw new Error('Set DATABASE_TARGET=disposable only for a disposable local database.');
  }
  if (!LOOPBACK_HOSTS.has(target.host)) {
    throw new Error('Writes are restricted to localhost, 127.0.0.1, or ::1 PostgreSQL hosts.');
  }

  const expected = `${target.host}/${target.database}`;
  if (option('--target') !== expected || option('--confirm') !== expected) {
    throw new Error(`Typed confirmation required twice: --target '${expected}' --confirm '${expected}'.`);
  }
  return true;
}

function mayReadLocalPreview() {
  if (process.env.NODE_ENV === 'production' || process.env.DATABASE_TARGET !== 'disposable') return false;
  return LOOPBACK_HOSTS.has(getTarget().host);
}

module.exports = { announceTarget, authorizeWrite, getTarget, mayReadLocalPreview };
