import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn() },
    mobileSession: { findUnique: vi.fn(), updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { db } from '@talora/database';
import { POST } from '../app/api/v1/auth/logout/route';

describe('mobile logout', () => {
  beforeEach(() => vi.clearAllMocks());

  it('revokes only the authenticated mobile session', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'student-1',
      isActive: true,
      sessionVersion: 3,
      roles: [{ role: 'STUDENT', classId: null }],
    } as never);
    vi.mocked(db.mobileSession.findUnique).mockResolvedValue({
      userId: 'student-1',
      sessionVersion: 3,
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
    } as never);
    vi.mocked(db.mobileSession.updateMany).mockResolvedValue({ count: 1 } as never);

    const request = new Request('https://talora.example/api/v1/auth/logout', {
      method: 'POST',
      headers: {
        'X-Talora-Client': 'mobile',
        'x-user-scope': JSON.stringify({
          userId: 'student-1',
          sessionVersion: 3,
          mobileSessionId: 'mobile-session-1',
          roles: [{ role: 'STUDENT' }],
        }),
      },
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(db.mobileSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'mobile-session-1', userId: 'student-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: { userId: 'student-1', action: 'USER_LOGOUT', details: JSON.stringify({ client: 'mobile' }) },
    });
  });
});
