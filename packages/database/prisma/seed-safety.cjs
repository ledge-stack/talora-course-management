'use strict';

function assertSafeSeedTarget(env) {
  const reject = () => { throw new Error('Refusing unsafe database script: use an explicitly enabled disposable local database. See README.'); };
  if (!['development', 'test'].includes(env.NODE_ENV) ||
      env.VERCEL_ENV === 'production' ||
      env.TALORA_ALLOW_DESTRUCTIVE_SEED !== 'yes') reject();

  let url;
  try { url = new URL(env.DATABASE_URL); } catch { reject(); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      url.pathname !== '/talora_seed_disposable' || url.hash) reject();
  // Connection parameters such as host can override the authority in libpq.
  for (const [key, value] of url.searchParams) {
    if (key !== 'schema' || value !== 'public') reject();
  }
}

module.exports = { assertSafeSeedTarget };
