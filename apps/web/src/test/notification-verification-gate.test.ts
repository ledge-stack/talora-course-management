import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../app/api/v1/notifications/route';
import { db } from '@talora/database';
import { loadCurrentScope } from '@/lib/authorization';

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn() },
    notification: { findMany: vi.fn(), count: vi.fn() },
  },
}));
vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'student-1', roles: [] } as never);
});

describe('private notification access', () => {
  it('blocks personal-email accounts before reading private notifications', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      phoneVerifiedAt: new Date(), schoolEmailVerifiedAt: null,
    } as never);
    const response = await GET(new Request('https://talora.test/api/v1/notifications', {
      headers: { 'x-user-scope': 'scope' },
    }));
    expect(response.status).toBe(403);
    expect((await response.json()).code).toBe('SCHOOL_EMAIL_VERIFICATION_REQUIRED');
    expect(db.notification.findMany).not.toHaveBeenCalled();
  });

  it('returns notifications after both required verifications', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      phoneVerifiedAt: new Date(), schoolEmailVerifiedAt: new Date(),
    } as never);
    vi.mocked(db.notification.findMany).mockResolvedValue([] as never);
    vi.mocked(db.notification.count).mockResolvedValue(0 as never);
    const response = await GET(new Request('https://talora.test/api/v1/notifications', {
      headers: { 'x-user-scope': 'scope' },
    }));
    expect(response.status).toBe(200);
    expect(db.notification.findMany).toHaveBeenCalled();
  });
});
