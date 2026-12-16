import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../app/api/v1/offerings/route';
import { db } from '@talora/database';
import { loadCurrentScope } from '../lib/authorization';

vi.mock('../lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('@talora/database', () => ({
  db: {
    user: { findUnique: vi.fn() },
    institution: { findUnique: vi.fn() },
    classCohort: { findFirst: vi.fn() },
    courseOffering: { findMany: vi.fn() },
  },
}));

function request(extraQuery = '') {
  return new Request(`http://localhost/api/v1/offerings?view=participation${extraQuery}`, {
    headers: { 'x-user-scope': 'trusted-scope' },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'student-1', roles: [{ role: 'STUDENT' }] } as never);
  vi.mocked(db.user.findUnique).mockResolvedValue({ id: 'student-1', institutionId: 'institution-1' } as never);
  vi.mocked(db.institution.findUnique).mockResolvedValue({ enrollmentRequiresApproval: false } as never);
  vi.mocked(db.courseOffering.findMany).mockResolvedValue([
    {
      id: 'offering-1', enrollmentRequiresApproval: true,
      unit: { code: 'SYN101', title: 'Synthetic Systems', lecturerName: null },
      class: { name: 'Synthetic Class' }, term: { name: 'Term 1' },
      enrollments: [{ id: 'enrollment-1', status: 'DENIED', decisionReason: 'Review your class assignment.' }],
    },
    {
      id: 'offering-2', enrollmentRequiresApproval: null,
      unit: { code: 'SYN102', title: 'Synthetic Analysis', lecturerName: null },
      class: { name: 'Synthetic Class' }, term: { name: 'Term 1' },
      enrollments: [],
    },
  ] as never);
});

describe('participation discovery', () => {
  it('scopes the read and returns only the caller’s saved state with the effective rule', async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(db.courseOffering.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { term: { institutionId: 'institution-1' } },
      select: expect.objectContaining({
        enrollments: { where: { studentId: 'student-1' }, select: { id: true, status: true, decisionReason: true, requiresReapplicationApproval: true } },
      }),
    }));
    expect(await response.json()).toEqual({ data: [
      {
        id: 'offering-1', unit: { code: 'SYN101', title: 'Synthetic Systems', lecturerName: null },
        class: { name: 'Synthetic Class' }, term: { name: 'Term 1' },
        requiresEnrollmentApproval: true, reapplicationRequiresApproval: true,
        enrollment: { id: 'enrollment-1', status: 'DENIED', decisionReason: 'Review your class assignment.' },
      },
      {
        id: 'offering-2', unit: { code: 'SYN102', title: 'Synthetic Analysis', lecturerName: null },
        class: { name: 'Synthetic Class' }, term: { name: 'Term 1' },
        requiresEnrollmentApproval: false, reapplicationRequiresApproval: false, enrollment: null,
      },
    ] });
  });

  it('limits a representative to assigned classes and withholds non-denial reasons', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'rep-1', roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }] } as never);
    vi.mocked(db.courseOffering.findMany).mockResolvedValue([{
      id: 'offering-1', enrollmentRequiresApproval: null,
      unit: { code: 'SYN101', title: 'Synthetic Systems', lecturerName: null },
      class: { name: 'Synthetic Class' }, term: { name: 'Term 1' },
      enrollments: [{ id: 'enrollment-1', status: 'WITHDRAWN', decisionReason: 'Private note' }],
    }] as never);
    const response = await GET(request());
    expect(db.courseOffering.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { term: { institutionId: 'institution-1' }, classId: { in: ['class-1'] } },
    }));
    expect((await response.json()).data[0].enrollment).toEqual({ id: 'enrollment-1', status: 'WITHDRAWN', decisionReason: null });
  });

  it('filters participation offerings by a valid institution classId and returns filteredClass metadata', async () => {
    vi.mocked(db.classCohort.findFirst).mockResolvedValueOnce({
      id: 'class-2',
      name: 'BSSE Year 2',
      year: 2025,
    } as never);

    const response = await GET(request('&classId=class-2'));
    expect(response.status).toBe(200);
    expect(db.courseOffering.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { term: { institutionId: 'institution-1' }, classId: 'class-2' },
    }));
    const body = await response.json();
    expect(body.filteredClass).toEqual({ id: 'class-2', name: 'BSSE Year 2', year: 2025 });
    expect(body.data).toHaveLength(2);
  });

  it('returns empty offerings and null filteredClass for foreign classes or out-of-scope rep classIds', async () => {
    vi.mocked(db.classCohort.findFirst).mockResolvedValueOnce(null);
    const foreignResponse = await GET(request('&classId=foreign-class-9'));
    expect(foreignResponse.status).toBe(200);
    expect(await foreignResponse.json()).toEqual({ data: [], filteredClass: null });
    expect(db.courseOffering.findMany).not.toHaveBeenCalled();

    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'rep-1',
      roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }],
    } as never);
    const outOfScopeRepResponse = await GET(request('&classId=class-2'));
    expect(outOfScopeRepResponse.status).toBe(200);
    expect(await outOfScopeRepResponse.json()).toEqual({ data: [], filteredClass: null });
    expect(db.classCohort.findFirst).toHaveBeenCalledTimes(1);
    expect(db.courseOffering.findMany).not.toHaveBeenCalled();
  });
});
