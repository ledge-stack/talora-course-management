import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn() },
    mobileSession: { findUnique: vi.fn() },
  },
}));

import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '../lib/authorization';

describe('mobile session authorization', () => {
  beforeEach(() => vi.clearAllMocks());

  const claims = JSON.stringify({
    userId: 'student-1',
    sessionVersion: 4,
    mobileSessionId: 'mobile-session-1',
    roles: [{ role: 'STUDENT' }],
  });

  it('returns a current mobile session scoped to live database roles', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'student-1',
      isActive: true,
      sessionVersion: 4,
      roles: [{ role: 'STUDENT', classId: null }],
    } as never);
    vi.mocked(db.mobileSession.findUnique).mockResolvedValue({
      userId: 'student-1',
      sessionVersion: 4,
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
    } as never);

    await expect(loadCurrentScope(claims)).resolves.toEqual({
      userId: 'student-1',
      sessionVersion: 4,
      mobileSessionId: 'mobile-session-1',
      roles: [{ role: 'STUDENT', classId: undefined }],
    });
  });

  it.each([
    ['revoked', { revokedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) }],
    ['expired', { revokedAt: null, expiresAt: new Date(Date.now() - 60_000) }],
  ])('rejects a %s mobile session', async (_state, sessionState) => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'student-1',
      isActive: true,
      sessionVersion: 4,
      roles: [{ role: 'STUDENT', classId: null }],
    } as never);
    vi.mocked(db.mobileSession.findUnique).mockResolvedValue({
      userId: 'student-1',
      sessionVersion: 4,
      ...sessionState,
    } as never);

    await expect(loadCurrentScope(claims)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects sessions from a stale account session version', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({
      id: 'student-1',
      isActive: true,
      sessionVersion: 5,
      roles: [{ role: 'STUDENT', classId: null }],
    } as never);

    await expect(loadCurrentScope(claims)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(db.mobileSession.findUnique).not.toHaveBeenCalled();
  });
});
