import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const txAnnouncementCreate = vi.fn();
const txEnrollmentFindMany = vi.fn();
const txNotificationCreateMany = vi.fn();

vi.mock('@talora/database', () => ({
  db: {
    announcement: {
      findMany: vi.fn(),
      count: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    notification: {
      deleteMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/lib/authorization', () => ({
  canManageOffering: vi.fn(),
  canViewOffering: vi.fn(),
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

import { canManageOffering, canViewOffering, loadCurrentScope } from '@/lib/authorization';
import { db } from '@talora/database';
import { DELETE as deleteAnnouncement, PATCH as patchAnnouncement } from '../app/api/v1/announcements/[id]/route';
import { GET as listAnnouncements, POST as createAnnouncement } from '../app/api/v1/announcements/route';

const repScope = {
  userId: 'rep-1',
  sessionVersion: 1,
  roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }],
};

const studentScope = {
  userId: 'student-1',
  sessionVersion: 1,
  roles: [{ role: 'STUDENT' }],
};

describe('announcements API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadCurrentScope).mockResolvedValue(repScope as never);
    vi.mocked(canViewOffering).mockResolvedValue(true);
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.$transaction).mockImplementation(async arg => {
      if (typeof arg === 'function') {
        return arg({
          announcement: { create: txAnnouncementCreate },
          enrollment: { findMany: txEnrollmentFindMany },
          notification: { createMany: txNotificationCreateMany },
        } as never);
      }
      return Promise.all(arg);
    });
  });

  it('guards GET reads by offering scope and handles invalid pagination safely', async () => {
    expect((await listAnnouncements(new Request('https://talora.test/api/v1/announcements?offeringId=off-1'))).status).toBe(401);

    expect(
      (
        await listAnnouncements(
          new Request('https://talora.test/api/v1/announcements', { headers: { 'x-user-scope': 'scope' } })
        )
      ).status
    ).toBe(400);

    vi.mocked(canViewOffering).mockResolvedValue(false);
    expect(
      (
        await listAnnouncements(
          new Request('https://talora.test/api/v1/announcements?offeringId=off-1', {
            headers: { 'x-user-scope': 'scope' },
          })
        )
      ).status
    ).toBe(403);

    vi.mocked(canViewOffering).mockResolvedValue(true);
    vi.mocked(db.announcement.findMany).mockResolvedValue([] as never);
    vi.mocked(db.announcement.count).mockResolvedValue(0 as never);
    const response = await listAnnouncements(
      new Request('https://talora.test/api/v1/announcements?offeringId=off-1&page=abc&limit=NaN', {
        headers: { 'x-user-scope': 'scope' },
      })
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.pagination).toEqual({ page: 1, limit: 20, total: 0, totalPages: 0, hasMore: false });
  });

  it('validates POST payloads, enforces offering scope, and creates announcement + notifications atomically', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValueOnce(studentScope as never);
    const forbiddenRole = await createAnnouncement(
      new Request('https://talora.test/api/v1/announcements', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: JSON.stringify({ offeringId: 'off-1', title: 'Notice', content: 'Body' }),
      })
    );
    expect(forbiddenRole.status).toBe(403);

    const invalidJson = await createAnnouncement(
      new Request('https://talora.test/api/v1/announcements', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: '{bad',
      })
    );
    expect(invalidJson.status).toBe(400);

    const invalidTag = await createAnnouncement(
      new Request('https://talora.test/api/v1/announcements', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: JSON.stringify({ offeringId: 'off-1', title: 'Notice', content: 'Body', tag: 'UNKNOWN' }),
      })
    );
    expect(invalidTag.status).toBe(400);

    vi.mocked(canManageOffering).mockResolvedValueOnce(false);
    const crossOffering = await createAnnouncement(
      new Request('https://talora.test/api/v1/announcements', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: JSON.stringify({ offeringId: 'foreign-off', title: 'Notice', content: 'Body', tag: 'ACADEMIC' }),
      })
    );
    expect(crossOffering.status).toBe(403);
    expect(txAnnouncementCreate).not.toHaveBeenCalled();

    txAnnouncementCreate.mockResolvedValue({
      id: 'ann-1',
      title: 'Room change',
      content: 'Moved to Lab 2',
      tag: 'URGENT',
      offeringId: 'off-1',
      author: { id: 'rep-1', fullName: 'Sample Rep' },
    });
    txEnrollmentFindMany.mockResolvedValue([{ studentId: 'student-1' }, { studentId: 'student-2' }]);
    txNotificationCreateMany.mockResolvedValue({ count: 2 });

    const created = await createAnnouncement(
      new Request('https://talora.test/api/v1/announcements', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          offeringId: 'off-1',
          title: '  Room change  ',
          content: '  Moved to Lab 2  ',
          tag: 'URGENT',
        }),
      })
    );
    expect(created.status).toBe(201);
    expect(txAnnouncementCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          title: 'Room change',
          content: 'Moved to Lab 2',
          tag: 'URGENT',
          offeringId: 'off-1',
          authorId: 'rep-1',
        },
      })
    );
    expect(txNotificationCreateMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: 'student-1',
          title: 'New Announcement',
          message: 'Room change',
          referenceId: 'ann-1',
          referenceType: 'ANNOUNCEMENT',
          deliveryChannel: 'IN_APP',
          deliveryStatus: 'DELIVERED',
          dedupeKey: 'announcement:ann-1:student-1',
        }),
        expect.objectContaining({
          userId: 'student-2',
          title: 'New Announcement',
          message: 'Room change',
          referenceId: 'ann-1',
          referenceType: 'ANNOUNCEMENT',
          deliveryChannel: 'IN_APP',
          deliveryStatus: 'DELIVERED',
          dedupeKey: 'announcement:ann-1:student-2',
        }),
      ],
      skipDuplicates: true,
    });
  });

  it('validates PATCH/DELETE scope, updates safely, and masks internal 500 errors', async () => {
    vi.mocked(db.announcement.findUnique).mockResolvedValue({ offeringId: 'off-1' } as never);
    vi.mocked(canManageOffering).mockResolvedValueOnce(false);
    const forbidden = await patchAnnouncement(
      new NextRequest('https://talora.test/api/v1/announcements/ann-1', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Updated' }),
      }),
      { params: Promise.resolve({ id: 'ann-1' }) }
    );
    expect(forbidden.status).toBe(403);

    const emptyUpdate = await patchAnnouncement(
      new NextRequest('https://talora.test/api/v1/announcements/ann-1', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: 'ann-1' }) }
    );
    expect(emptyUpdate.status).toBe(400);

    vi.mocked(db.announcement.update).mockRejectedValueOnce(new Error('sensitive prisma db constraint'));
    const maskedError = await patchAnnouncement(
      new NextRequest('https://talora.test/api/v1/announcements/ann-1', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Updated title' }),
      }),
      { params: Promise.resolve({ id: 'ann-1' }) }
    );
    expect(maskedError.status).toBe(500);
    const errPayload = await maskedError.json();
    expect(JSON.stringify(errPayload)).not.toContain('sensitive prisma');

    vi.mocked(db.notification.deleteMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(db.announcement.delete).mockResolvedValue({ id: 'ann-1' } as never);
    const deleted = await deleteAnnouncement(
      new NextRequest('https://talora.test/api/v1/announcements/ann-1', {
        method: 'DELETE',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ id: 'ann-1' }) }
    );
    expect(deleted.status).toBe(200);
  });
});
