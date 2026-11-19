import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@talora/database', () => ({
  Prisma: {},
  db: {
    enrollment: { findMany: vi.fn() },
    timetableEvent: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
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
import { DELETE as deleteEvent, PATCH as patchEvent } from '../app/api/v1/timetable-events/[id]/route';
import { GET as listEvents, POST as createEvent } from '../app/api/v1/timetable-events/route';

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

describe('timetable events API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadCurrentScope).mockResolvedValue(repScope as never);
    vi.mocked(canViewOffering).mockResolvedValue(true);
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.timetableEvent.findFirst).mockResolvedValue(null);
  });

  it('scopes GET reads by offering access and verified enrollments', async () => {
    expect((await listEvents(new Request('https://talora.test/api/v1/timetable-events'))).status).toBe(401);

    vi.mocked(canViewOffering).mockResolvedValueOnce(false);
    expect(
      (
        await listEvents(
          new Request('https://talora.test/api/v1/timetable-events?offeringId=off-foreign', {
            headers: { 'x-user-scope': 'scope' },
          })
        )
      ).status
    ).toBe(403);

    vi.mocked(db.enrollment.findMany).mockResolvedValue([
      { offeringId: 'off-1' },
      { offeringId: 'off-2' },
    ] as never);
    vi.mocked(canViewOffering).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    vi.mocked(db.timetableEvent.findMany).mockResolvedValue([{ id: 'ev-1', offeringId: 'off-1' }] as never);

    const response = await listEvents(
      new Request('https://talora.test/api/v1/timetable-events', { headers: { 'x-user-scope': 'scope' } })
    );
    expect(response.status).toBe(200);
    expect(db.timetableEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { offeringId: { in: ['off-1'] } } })
    );
  });

  it('validates POST payloads, blocks cross-offering writes, and rejects overlapping events with 409', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValueOnce(studentScope as never);
    expect(
      (
        await createEvent(
          new Request('https://talora.test/api/v1/timetable-events', {
            method: 'POST',
            headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
            body: JSON.stringify({
              offeringId: 'off-1',
              title: 'CSC 2100 - Algorithms',
              location: 'Room 101',
              dayOfWeek: 1,
              startTime: '08:00',
              endTime: '10:00',
            }),
          })
        )
      ).status
    ).toBe(403);

    for (const badBody of [
      { offeringId: 'off-1', title: 'Class', location: 'Lab', dayOfWeek: 0, startTime: '08:00', endTime: '10:00' },
      { offeringId: 'off-1', title: 'Class', location: 'Lab', dayOfWeek: 8, startTime: '08:00', endTime: '10:00' },
      { offeringId: 'off-1', title: 'Class', location: 'Lab', dayOfWeek: 'abc', startTime: '08:00', endTime: '10:00' },
      { offeringId: 'off-1', title: 'Class', location: 'Lab', dayOfWeek: 1, startTime: '25:00', endTime: '26:00' },
      { offeringId: 'off-1', title: 'Class', location: 'Lab', dayOfWeek: 1, startTime: '10:00', endTime: '10:00' },
      { offeringId: 'off-1', title: 'Class', location: 'Lab', dayOfWeek: 1, startTime: '11:00', endTime: '10:00' },
    ]) {
      const res = await createEvent(
        new Request('https://talora.test/api/v1/timetable-events', {
          method: 'POST',
          headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
          body: JSON.stringify(badBody),
        })
      );
      expect(res.status).toBe(400);
    }

    vi.mocked(canManageOffering).mockResolvedValueOnce(false);
    expect(
      (
        await createEvent(
          new Request('https://talora.test/api/v1/timetable-events', {
            method: 'POST',
            headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
            body: JSON.stringify({
              offeringId: 'foreign-off',
              title: 'CSC 2100 - Algorithms',
              location: 'Room 101',
              dayOfWeek: 1,
              startTime: '08:00',
              endTime: '10:00',
            }),
          })
        )
      ).status
    ).toBe(403);

    vi.mocked(db.timetableEvent.findFirst).mockResolvedValueOnce({ id: 'existing-ev' } as never);
    const conflict = await createEvent(
      new Request('https://talora.test/api/v1/timetable-events', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'CSC 2100 - Algorithms',
          location: 'Room 101',
          dayOfWeek: 1,
          startTime: '09:00',
          endTime: '11:00',
        }),
      })
    );
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).code).toBe('TIMETABLE_OVERLAP');
    expect(db.timetableEvent.create).not.toHaveBeenCalled();

    vi.mocked(db.timetableEvent.create).mockResolvedValue({
      id: 'ev-new',
      offeringId: 'off-1',
      title: 'CSC 2100 - Algorithms',
      location: 'Room 101',
      dayOfWeek: 1,
      startTime: '10:00',
      endTime: '12:00',
    } as never);
    const created = await createEvent(
      new Request('https://talora.test/api/v1/timetable-events', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'CSC 2100 - Algorithms',
          location: 'Room 101',
          dayOfWeek: 1,
          startTime: '10:00',
          endTime: '12:00',
        }),
      })
    );
    expect(created.status).toBe(201);
  });

  it('supports scoped PATCH updates with merged time/overlap checks and safe DELETE error masking', async () => {
    vi.mocked(db.timetableEvent.findUnique).mockResolvedValue({
      id: 'ev-1',
      offeringId: 'off-1',
      title: 'CSC 2100',
      location: 'Room 101',
      dayOfWeek: 1,
      startTime: '08:00',
      endTime: '10:00',
    } as never);

    vi.mocked(canManageOffering).mockResolvedValueOnce(false);
    expect(
      (
        await patchEvent(
          new Request('https://talora.test/api/v1/timetable-events/ev-1', {
            method: 'PATCH',
            headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
            body: JSON.stringify({ location: 'Room 202' }),
          }),
          { params: Promise.resolve({ id: 'ev-1' }) }
        )
      ).status
    ).toBe(403);

    const invalidMergedRange = await patchEvent(
      new Request('https://talora.test/api/v1/timetable-events/ev-1', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: JSON.stringify({ startTime: '11:00' }),
      }),
      { params: Promise.resolve({ id: 'ev-1' }) }
    );
    expect(invalidMergedRange.status).toBe(400);

    vi.mocked(db.timetableEvent.findFirst).mockResolvedValueOnce({ id: 'ev-other' } as never);
    const conflict = await patchEvent(
      new Request('https://talora.test/api/v1/timetable-events/ev-1', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: JSON.stringify({ endTime: '12:00' }),
      }),
      { params: Promise.resolve({ id: 'ev-1' }) }
    );
    expect(conflict.status).toBe(409);
    expect(db.timetableEvent.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { not: 'ev-1' } }),
      })
    );

    vi.mocked(db.timetableEvent.update).mockResolvedValue({
      id: 'ev-1',
      location: 'Room 202',
    } as never);
    const updated = await patchEvent(
      new Request('https://talora.test/api/v1/timetable-events/ev-1', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'Content-Type': 'application/json' },
        body: JSON.stringify({ location: 'Room 202' }),
      }),
      { params: Promise.resolve({ id: 'ev-1' }) }
    );
    expect(updated.status).toBe(200);

    vi.mocked(db.timetableEvent.delete).mockRejectedValueOnce(new Error('postgres secret db fault'));
    const delFailed = await deleteEvent(
      new Request('https://talora.test/api/v1/timetable-events/ev-1', {
        method: 'DELETE',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ id: 'ev-1' }) }
    );
    expect(delFailed.status).toBe(500);
    expect(JSON.stringify(await delFailed.json())).not.toContain('postgres secret');
  });
});
