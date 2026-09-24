import { createHash } from 'crypto';
import { db } from '@talora/database';

/** Shared fixed-window limiter backed by PostgreSQL, including on serverless instances. */
export async function rateLimit(
  identity: string,
  limit = 5,
  windowMs = 60_000,
): Promise<{ success: boolean; limit: number; remaining: number; reset: number }> {
  const now = Date.now();
  const window = Math.floor(now / windowMs);
  // Hash request identity to avoid persisting raw IP addresses.
  const key = createHash('sha256').update(`${identity}:${windowMs}:${window}`).digest('hex');
  const reset = (window + 1) * windowMs;
  const bucket = await db.rateLimitBucket.upsert({
    where: { key },
    create: { key, count: 1, expiresAt: new Date(reset) },
    update: { count: { increment: 1 } },
  });
  return { success: bucket.count <= limit, limit, remaining: Math.max(0, limit - bucket.count), reset };
}
