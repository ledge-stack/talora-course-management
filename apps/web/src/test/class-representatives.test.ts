import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  tx: {
    userRole: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
    user: {
      count: vi.fn(),
      update: vi.fn(),
    },
    mobileSession: {
      updateMany: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  },
}));

vi.mock('@talora/database', () => ({
  db: {
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    classCohort: {
      findFirst: vi.fn(),
    },
    enrollment: {
      findFirst: vi.fn(),
    },
    $transaction: vi.fn(async (cb: (tx: typeof state.tx) => Promise<unknown>) => cb(state.tx)),
  },
}));

vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('@/lib/rateLimit', () => ({
  rateLimit: vi.fn(),
}));

import { db } from '@talora/database';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { rateLimit } from '@/lib/rateLimit';
import {
  GET as listClassReps,
  POST as appointClassRep,
} from '@/app/api/v1/classes/[classId]/representatives/route';
import { DELETE as removeClassRep } from '@/app/api/v1/classes/[classId]/representatives/[userId]/route';

describe('Same-class co-representative delegation (#2B)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(rateLimit).mockResolvedValue({
      success: true,
      limit: 20,
      remaining: 19,
      reset: Date.now() + 60_000,
    });
    vi.mocked(loadCurrentScope).mockResolvedValue({
      userId: 'rep-a',
      sessionVersion: 1,
      roles: [
        { role: 'STUDENT' },
        { role: 'CLASS_REPRESENTATIVE', classId: 'class-a' },
      ],
    } as never);
  });

  it('denies unauthenticated users, plain students, other-class reps, and cross-institution lookups', async () => {
    vi.mocked(loadCurrentScope).mockRejectedValueOnce(new UnauthorizedError('Invalid session'));
    const unauth = await listClassReps(
      new Request('https://talora.test/api/v1/classes/class-a/representatives', {
        headers: { 'x-user-scope': 'bad' },
      }),
      { params: Promise.resolve({ classId: 'class-a' }) },
    );
    expect(unauth.status).toBe(401);

    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'student-1',
      sessionVersion: 1,
      roles: [{ role: 'STUDENT' }],
    } as never);
    const plainStudent = await listClassReps(
      new Request('https://talora.test/api/v1/classes/class-a/representatives', {
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ classId: 'class-a' }) },
    );
    expect(plainStudent.status).toBe(403);

    // Other-class rep (assigned to class-b, trying to access class-a) -> 403
    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'rep-b',
      sessionVersion: 1,
      roles: [
        { role: 'STUDENT' },
        { role: 'CLASS_REPRESENTATIVE', classId: 'class-b' },
      ],
    } as never);
    const otherClassRep = await appointClassRep(
      new Request('https://talora.test/api/v1/classes/class-a/representatives', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ userId: 'student-2' }),
      }),
      { params: Promise.resolve({ classId: 'class-a' }) },
    );
    expect(otherClassRep.status).toBe(403);

    // Rep for class-a, but class-a is outside caller institution -> 404
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({ institutionId: 'inst-1' } as never);
    vi.mocked(db.classCohort.findFirst).mockResolvedValueOnce(null);
    const foreignClass = await listClassReps(
      new Request('https://talora.test/api/v1/classes/class-a/representatives', {
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ classId: 'class-a' }) },
    );
    expect(foreignClass.status).toBe(404);
  });

  it('lists active reps and eligible classmates with minimum non-contact data only', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({ institutionId: 'inst-1' } as never);
    vi.mocked(db.classCohort.findFirst).mockResolvedValueOnce({
      id: 'class-a',
      name: 'BSCS Year 2 (2025 intake)',
      year: 2025,
    } as never);
    vi.mocked(db.user.findMany)
      .mockResolvedValueOnce([
        {
          id: 'rep-a',
          fullName: 'Synthetic Rep A',
          studentNumber: '2500700001',
          registrationNumber: '25/U/00001',
        },
      ] as never)
      .mockResolvedValueOnce([
        {
          id: 'student-1',
          fullName: 'Synthetic Student 1',
          studentNumber: '2500700011',
          registrationNumber: '25/U/00011',
        },
      ] as never);

    const res = await listClassReps(
      new Request('https://talora.test/api/v1/classes/class-a/representatives', {
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ classId: 'class-a' }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.representatives).toEqual([
      {
        id: 'rep-a',
        fullName: 'Synthetic Rep A',
        studentNumber: '2500700001',
        registrationNumber: '25/U/00001',
        isCurrentUser: true,
      },
    ]);
    expect(body.eligibleStudents).toEqual([
      {
        id: 'student-1',
        fullName: 'Synthetic Student 1',
        studentNumber: '2500700011',
        registrationNumber: '25/U/00011',
      },
    ]);
    expect(body.representatives[0]).not.toHaveProperty('phoneNumber');
    expect(body.representatives[0]).not.toHaveProperty('email');
    expect(body.eligibleStudents[0]).not.toHaveProperty('phoneNumber');
    expect(body.eligibleStudents[0]).not.toHaveProperty('email');
  });

  it('requires verification and same-class enrollment before appointing a co-rep', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({ institutionId: 'inst-1' } as never);
    vi.mocked(db.classCohort.findFirst).mockResolvedValue({
      id: 'class-a',
      name: 'BSCS Year 2',
      year: 2025,
    } as never);

    // Missing school webmail verification -> 403
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({
      id: 'student-unverified',
      fullName: 'Synthetic Limited Student',
      studentNumber: '2500700090',
      registrationNumber: '25/U/00090',
      phoneVerifiedAt: new Date(),
      schoolEmailVerifiedAt: null,
    } as never);
    const unverifiedRes = await appointClassRep(
      new Request('https://talora.test/api/v1/classes/class-a/representatives', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ userId: 'student-unverified' }),
      }),
      { params: Promise.resolve({ classId: 'class-a' }) },
    );
    expect(unverifiedRes.status).toBe(403);
    const unverifiedBody = await unverifiedRes.json();
    expect(unverifiedBody.code).toBe('VERIFICATION_REQUIRED');

    // Verified student NOT actively enrolled in class-a -> 403
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({
      id: 'student-other-class',
      fullName: 'Synthetic Year 1 Student',
      studentNumber: '2600700011',
      registrationNumber: '26/U/00011',
      phoneVerifiedAt: new Date(),
      schoolEmailVerifiedAt: new Date(),
    } as never);
    vi.mocked(db.enrollment.findFirst).mockResolvedValueOnce(null);
    const notEnrolledRes = await appointClassRep(
      new Request('https://talora.test/api/v1/classes/class-a/representatives', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ userId: 'student-other-class' }),
      }),
      { params: Promise.resolve({ classId: 'class-a' }) },
    );
    expect(notEnrolledRes.status).toBe(403);
    const notEnrolledBody = await notEnrolledRes.json();
    expect(notEnrolledBody.code).toBe('STUDENT_NOT_IN_CLASS');

    // Verified classmate already rep -> 409
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({
      id: 'rep-already',
      fullName: 'Synthetic Rep Already',
      studentNumber: '2500700005',
      registrationNumber: '25/U/00005',
      phoneVerifiedAt: new Date(),
      schoolEmailVerifiedAt: new Date(),
    } as never);
    vi.mocked(db.enrollment.findFirst).mockResolvedValueOnce({ id: 'enr-1' } as never);
    state.tx.userRole.findMany.mockResolvedValueOnce([
      { role: 'STUDENT', classId: null },
      { role: 'CLASS_REPRESENTATIVE', classId: 'class-a' },
    ]);
    const dupRes = await appointClassRep(
      new Request('https://talora.test/api/v1/classes/class-a/representatives', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ userId: 'rep-already' }),
      }),
      { params: Promise.resolve({ classId: 'class-a' }) },
    );
    expect(dupRes.status).toBe(409);

    // Verified classmate succeeds -> 201 + audit log
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({
      id: 'student-1',
      fullName: 'Synthetic Student 1',
      studentNumber: '2500700011',
      registrationNumber: '25/U/00011',
      phoneVerifiedAt: new Date(),
      schoolEmailVerifiedAt: new Date(),
    } as never);
    vi.mocked(db.enrollment.findFirst).mockResolvedValueOnce({ id: 'enr-2' } as never);
    state.tx.userRole.findMany.mockResolvedValueOnce([]);
    const okRes = await appointClassRep(
      new Request('https://talora.test/api/v1/classes/class-a/representatives', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ userId: 'student-1' }),
      }),
      { params: Promise.resolve({ classId: 'class-a' }) },
    );
    expect(okRes.status).toBe(201);
    expect(state.tx.userRole.create).toHaveBeenCalledWith({
      data: { userId: 'student-1', role: 'STUDENT', classId: null },
    });
    expect(state.tx.userRole.create).toHaveBeenCalledWith({
      data: { userId: 'student-1', role: 'CLASS_REPRESENTATIVE', classId: 'class-a' },
    });
    expect(state.tx.auditLog.create).toHaveBeenCalledWith({
      data: {
        userId: 'rep-a',
        action: 'CLASS_REP_DELEGATED',
        details: JSON.stringify({ targetUserId: 'student-1', classId: 'class-a' }),
      },
    });
  });

  it('prevents removing last remaining rep as class rep, revokes sessions on removal, and allows admin override', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({ institutionId: 'inst-1' } as never);
    vi.mocked(db.classCohort.findFirst).mockResolvedValue({
      id: 'class-a',
      name: 'BSCS Year 2',
      year: 2025,
    } as never);
    vi.mocked(db.user.findFirst).mockResolvedValue({ id: 'rep-a' } as never);

    // Only 1 active rep -> class rep cannot remove last rep (409 LAST_CLASS_REP)
    state.tx.userRole.findFirst.mockResolvedValueOnce({ id: 'role-1' });
    state.tx.user.count.mockResolvedValueOnce(1);
    const lastRepRes = await removeClassRep(
      new Request('https://talora.test/api/v1/classes/class-a/representatives/rep-a', {
        method: 'DELETE',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ classId: 'class-a', userId: 'rep-a' }) },
    );
    expect(lastRepRes.status).toBe(409);
    const lastRepBody = await lastRepRes.json();
    expect(lastRepBody.code).toBe('LAST_CLASS_REP');
    expect(state.tx.userRole.deleteMany).not.toHaveBeenCalled();

    // 2 active reps -> removes ONLY CLASS_REPRESENTATIVE for class-a, revokes sessions, bumps sessionVersion
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({ id: 'student-1' } as never);
    state.tx.userRole.findFirst.mockResolvedValueOnce({ id: 'role-2' });
    state.tx.user.count.mockResolvedValueOnce(2);
    const removeCoRepRes = await removeClassRep(
      new Request('https://talora.test/api/v1/classes/class-a/representatives/student-1', {
        method: 'DELETE',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ classId: 'class-a', userId: 'student-1' }) },
    );
    expect(removeCoRepRes.status).toBe(200);
    expect(state.tx.userRole.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'student-1', role: 'CLASS_REPRESENTATIVE', classId: 'class-a' },
    });
    expect(state.tx.mobileSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'student-1', revokedAt: null } }),
    );
    expect(state.tx.user.update).toHaveBeenCalledWith({
      where: { id: 'student-1' },
      data: { sessionVersion: { increment: 1 } },
    });
    expect(state.tx.auditLog.create).toHaveBeenCalledWith({
      data: {
        userId: 'rep-a',
        action: 'CLASS_REP_REVOKED',
        details: JSON.stringify({ targetUserId: 'student-1', classId: 'class-a', selfRemoval: false }),
      },
    });

    // Platform admin can remove even when count <= 1
    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'admin-1',
      sessionVersion: 1,
      roles: [{ role: 'PLATFORM_ADMIN' }],
    } as never);
    vi.mocked(db.user.findFirst).mockResolvedValueOnce({ id: 'rep-a' } as never);
    state.tx.userRole.findFirst.mockResolvedValueOnce({ id: 'role-1' });
    state.tx.user.count.mockResolvedValueOnce(1);
    const adminRemoveRes = await removeClassRep(
      new Request('https://talora.test/api/v1/classes/class-a/representatives/rep-a', {
        method: 'DELETE',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ classId: 'class-a', userId: 'rep-a' }) },
    );
    expect(adminRemoveRes.status).toBe(200);
  });
});
