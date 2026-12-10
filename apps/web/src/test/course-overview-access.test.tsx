import { db } from '@talora/database';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CourseOverview from '../app/(dashboard)/courses/[id]/page';

vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-user-scope': 'scope' }) }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('Not found'); }, redirect: vi.fn() }));
vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(async () => ({ userId: 'student' })) }));
vi.mock('@talora/database', () => ({ db: {
  enrollment: { findUnique: vi.fn() },
  assignment: { findFirst: vi.fn() },
  courseMaterial: { findMany: vi.fn() },
  groupMembership: { findFirst: vi.fn() },
  announcement: { findFirst: vi.fn() },
} }));

const enrollment = {
  status: 'ACTIVE',
  student: { institutionId: 'institution', schoolEmailVerifiedAt: new Date(), phoneVerifiedAt: new Date() },
  offering: {
    unit: { code: 'CS210', title: 'Synthetic course' },
    class: { name: 'Year 2' },
    term: { name: 'Semester 2', institutionId: 'institution' },
  },
};

const openCourse = () => CourseOverview({ params: Promise.resolve({ id: 'offering' }) });

beforeEach(() => vi.clearAllMocks());

describe('student course overview', () => {
  it.each([
    ['pending', { ...enrollment, status: 'PENDING' }, 'Enrollment pending approval'],
    ['unverified', { ...enrollment, student: { ...enrollment.student, schoolEmailVerifiedAt: null } },
      '/profile?course=offering#school-webmail'],
    ['other institution', { ...enrollment, student: { ...enrollment.student, institutionId: 'different' } }, null],
  ] as const)('withholds private records for %s enrollment', async (_, record, expected) => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValue(record as never);
    if (expected) expect(renderToStaticMarkup(await openCourse())).toContain(expected);
    else await expect(openCourse()).rejects.toThrow('Not found');
    expect(db.enrollment.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { studentId_offeringId: { studentId: 'student', offeringId: 'offering' } },
    }));
    expect(db.assignment.findFirst).not.toHaveBeenCalled();
    expect(db.courseMaterial.findMany).not.toHaveBeenCalled();
    expect(db.groupMembership.findFirst).not.toHaveBeenCalled();
    expect(db.announcement.findFirst).not.toHaveBeenCalled();
  });

  it('loads scoped records for a verified active enrollment', async () => {
    vi.mocked(db.enrollment.findUnique).mockResolvedValue(enrollment as never);
    vi.mocked(db.courseMaterial.findMany).mockResolvedValue([]);
    expect(renderToStaticMarkup(await openCourse())).toContain('/materials?offering=offering');
    expect(db.courseMaterial.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { offeringId: 'offering', status: 'APPROVED' },
    }));
    expect(db.groupMembership.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ studentId: 'student', offeringId: 'offering' }),
    }));
  });
});
