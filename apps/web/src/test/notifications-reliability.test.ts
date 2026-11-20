import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  tx: {
    notification: {
      create: vi.fn(),
      createMany: vi.fn(),
    },
  },
}));

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn() },
    notification: {
      findMany: vi.fn(),
      count: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

import { loadCurrentScope } from '@/lib/authorization';
import {
  buildNotificationDedupeKey,
  recordInAppNotification,
  recordInAppNotifications,
  SUPPORTED_NOTIFICATION_CHANNELS,
} from '@/lib/notifications';
import { db } from '@talora/database';
import { GET as listNotifications } from '../app/api/v1/notifications/route';
import { PATCH as setNotificationReadState } from '../app/api/v1/notifications/[id]/read/route';

describe('transactional notification delivery state (#24)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadCurrentScope).mockResolvedValue({
      userId: 'student-1',
      roles: [{ role: 'STUDENT' }],
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({
      phoneVerifiedAt: new Date(),
      schoolEmailVerifiedAt: new Date(),
    } as never);
  });

  it('declares IN_APP as the supported channel and bounds deterministic dedupe keys without body content', () => {
    expect(SUPPORTED_NOTIFICATION_CHANNELS).toEqual(['IN_APP']);
    const shortKey = buildNotificationDedupeKey(['issue', 'issue-1', 'RESOLVED', 'student-1']);
    expect(shortKey).toBe('issue:issue-1:RESOLVED:student-1');

    const longParts = ['announcement', 'a'.repeat(180), 'student-1'];
    const bounded = buildNotificationDedupeKey(longParts);
    expect(bounded.length).toBeLessThanOrEqual(160);
    expect(bounded).toBe(buildNotificationDedupeKey(longParts));
    expect(bounded.startsWith('nk:')).toBe(true);
  });

  it('handles duplicate delivery idempotently while propagating transaction failures for rollback', async () => {
    const fixedNow = new Date('2026-11-20T00:00:00.000Z');
    state.tx.notification.create.mockResolvedValueOnce({ id: 'notif-1' });
    const first = await recordInAppNotification(
      state.tx as never,
      {
        userId: 'student-1',
        title: 'Issue Updated',
        message: 'Resolved in Lab 2',
        referenceId: 'issue-1',
        referenceType: 'ISSUE',
        dedupeKey: 'issue:issue-1:RESOLVED:student-1',
      },
      fixedNow,
    );
    expect(first).toEqual({ created: true, deduplicated: false });
    expect(state.tx.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        deliveryChannel: 'IN_APP',
        deliveryStatus: 'DELIVERED',
        deliveryAttempts: 1,
        deliveredAt: fixedNow,
        lastAttemptAt: fixedNow,
        isRead: false,
        readAt: null,
        dedupeKey: 'issue:issue-1:RESOLVED:student-1',
      }),
    });

    state.tx.notification.create.mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
    );
    const replay = await recordInAppNotification(state.tx as never, {
      userId: 'student-1',
      title: 'Issue Updated',
      message: 'Resolved in Lab 2',
      referenceId: 'issue-1',
      referenceType: 'ISSUE',
      dedupeKey: 'issue:issue-1:RESOLVED:student-1',
    });
    expect(replay).toEqual({ created: false, deduplicated: true });

    state.tx.notification.create.mockRejectedValueOnce(new Error('DB connection lost'));
    await expect(
      recordInAppNotification(state.tx as never, {
        userId: 'student-1',
        title: 'Issue Updated',
        message: 'Resolved in Lab 2',
        dedupeKey: 'issue:issue-1:RESOLVED:student-1',
      }),
    ).rejects.toThrow('DB connection lost');

    state.tx.notification.createMany.mockResolvedValueOnce({ count: 1 });
    expect(await recordInAppNotifications(state.tx as never, [])).toEqual({ count: 0 });
    expect(state.tx.notification.createMany).not.toHaveBeenCalled();

    const batch = await recordInAppNotifications(state.tx as never, [
      { userId: 's-1', title: 'Notice', message: 'Hello', dedupeKey: 'ann:1:s-1' },
    ]);
    expect(batch).toEqual({ count: 1 });
    expect(state.tx.notification.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: 's-1',
          deliveryChannel: 'IN_APP',
          deliveryStatus: 'DELIVERED',
          dedupeKey: 'ann:1:s-1',
        }),
      ],
      skipDuplicates: true,
    });
  });

  it('scopes inbox GET reads to authenticated user DELIVERED notifications and safe pagination', async () => {
    vi.mocked(db.notification.findMany).mockResolvedValueOnce([
      {
        id: 'notif-1',
        title: 'New Announcement',
        message: 'Room changed',
        referenceId: 'ann-1',
        referenceType: 'ANNOUNCEMENT',
        isRead: false,
        readAt: null,
        deliveryChannel: 'IN_APP',
        deliveryStatus: 'DELIVERED',
        deliveredAt: new Date('2026-11-20T00:00:00.000Z'),
        createdAt: new Date('2026-11-20T00:00:00.000Z'),
      },
    ] as never);
    vi.mocked(db.notification.count).mockResolvedValueOnce(1 as never);

    const res = await listNotifications(
      new Request('https://talora.test/api/v1/notifications?unread=true&page=bad&limit=bad', {
        headers: { 'x-user-scope': 'scope' },
      }),
    );

    expect(res.status).toBe(200);
    expect(db.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'student-1', deliveryStatus: 'DELIVERED', isRead: false },
        skip: 0,
        take: 20,
        select: expect.not.objectContaining({ lastErrorCode: true }),
      }),
    );
    const body = await res.json();
    expect(body.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1, hasMore: false });
    expect(body.data).toHaveLength(1);
    expect(body.data[0].deliveryStatus).toBe('DELIVERED');
  });

  it('enforces recipient authorization and separates read state from delivery state on PATCH', async () => {
    vi.mocked(db.notification.findUnique).mockResolvedValueOnce(null as never);
    const missing = await setNotificationReadState(
      new NextRequest('https://talora.test/api/v1/notifications/n-missing/read', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ id: 'n-missing' }) },
    );
    expect(missing.status).toBe(404);

    vi.mocked(db.notification.findUnique).mockResolvedValueOnce({ id: 'n-other', userId: 'other-user' } as never);
    const foreign = await setNotificationReadState(
      new NextRequest('https://talora.test/api/v1/notifications/n-other/read', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ id: 'n-other' }) },
    );
    expect(foreign.status).toBe(403);
    expect(db.notification.update).not.toHaveBeenCalled();

    const badPayload = await setNotificationReadState(
      new NextRequest('https://talora.test/api/v1/notifications/n-1/read', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ isRead: 'yes' }),
      }),
      { params: Promise.resolve({ id: 'n-1' }) },
    );
    expect(badPayload.status).toBe(400);

    vi.mocked(db.notification.findUnique).mockResolvedValue({ id: 'n-1', userId: 'student-1' } as never);
    vi.mocked(db.notification.update).mockResolvedValueOnce({
      id: 'n-1',
      title: 'Notice',
      message: 'Body',
      referenceId: null,
      referenceType: null,
      isRead: true,
      readAt: new Date('2026-11-20T01:00:00.000Z'),
      deliveryChannel: 'IN_APP',
      deliveryStatus: 'DELIVERED',
      deliveredAt: new Date('2026-11-20T00:00:00.000Z'),
      createdAt: new Date('2026-11-20T00:00:00.000Z'),
    } as never);

    const markedRead = await setNotificationReadState(
      new NextRequest('https://talora.test/api/v1/notifications/n-1/read', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ id: 'n-1' }) },
    );
    expect(markedRead.status).toBe(200);
    expect(db.notification.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'n-1' },
        data: { isRead: true, readAt: expect.any(Date) },
      }),
    );

    vi.mocked(db.notification.update).mockResolvedValueOnce({
      id: 'n-1',
      title: 'Notice',
      message: 'Body',
      referenceId: null,
      referenceType: null,
      isRead: false,
      readAt: null,
      deliveryChannel: 'IN_APP',
      deliveryStatus: 'DELIVERED',
      deliveredAt: new Date('2026-11-20T00:00:00.000Z'),
      createdAt: new Date('2026-11-20T00:00:00.000Z'),
    } as never);

    const markedUnread = await setNotificationReadState(
      new NextRequest('https://talora.test/api/v1/notifications/n-1/read', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ isRead: false }),
      }),
      { params: Promise.resolve({ id: 'n-1' }) },
    );
    expect(markedUnread.status).toBe(200);
    expect(db.notification.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 'n-1' },
        data: { isRead: false, readAt: null },
      }),
    );
    const unreadBody = await markedUnread.json();
    expect(unreadBody.data.deliveryStatus).toBe('DELIVERED');
  });
});
