import { describe, expect, it, vi } from 'vitest';
import { db } from '@talora/database';
import { GET } from '../app/api/v1/health/route';

vi.mock('@talora/database', () => ({ db: { $queryRawUnsafe: vi.fn() } }));

describe('API readiness', () => {
  it('reports an unavailable login database as unhealthy', async () => {
    vi.mocked(db.$queryRawUnsafe).mockRejectedValueOnce(new Error('RateLimitBucket is missing'));
    const response = await GET();
    expect(response.status).toBe(503);
    expect((await response.json()).status).toBe('degraded');
  });

  it('reports healthy only after checking login and enrollment schema', async () => {
    vi.mocked(db.$queryRawUnsafe).mockResolvedValueOnce([]);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(db.$queryRawUnsafe).toHaveBeenCalledWith(expect.stringContaining('"RateLimitBucket"'));
    expect(db.$queryRawUnsafe).toHaveBeenCalledWith(expect.stringContaining('"requiresReapplicationApproval"'));
  });

  it('reports degraded when the enrollment policy column is unavailable', async () => {
    vi.mocked(db.$queryRawUnsafe).mockRejectedValueOnce(new Error('requiresReapplicationApproval is missing'));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ status: 'degraded' });
  });
});
