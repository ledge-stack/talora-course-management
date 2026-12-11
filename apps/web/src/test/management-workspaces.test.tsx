import { db } from '@talora/database';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCurrentScope } from '@/lib/authorization';
import ClassWorkspace from '../app/(dashboard)/class-rep/page';
import AdminWorkspace from '../app/(dashboard)/admin/page';

vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-user-scope': 'scope' }) }));
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('Not found'); },
  redirect: vi.fn(),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/lib/authorization', () => ({ loadCurrentScope: vi.fn() }));
vi.mock('@talora/database', () => ({ db: {
  user: { findUnique: vi.fn(), count: vi.fn() },
  academicYear: { count: vi.fn() },
  identifierClaim: { count: vi.fn() },
  curriculumSuggestion: { count: vi.fn() },
  courseOffering: { findMany: vi.fn() },
} }));

const offering = {
  id: 'assigned-course',
  unit: { code: 'CS210', title: 'Synthetic course' },
  class: { name: 'Assigned class' },
  term: { name: 'Semester 2', startDate: new Date('2026-08-01'), endDate: new Date('2027-06-01') },
};

const classPage = (id?: string) => ClassWorkspace({ searchParams: Promise.resolve({ offering: id }) });

beforeEach(() => vi.resetAllMocks());

describe('management workspaces', () => {
  it('denies a student both management routes before querying records', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'student', roles: [{ role: 'STUDENT' }] });
    await expect(classPage()).rejects.toThrow('Not found');
    await expect(AdminWorkspace()).rejects.toThrow('Not found');
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });

  it('requires an assigned representative to also be a student', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'rep', roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class' }] });
    await expect(classPage()).rejects.toThrow('Not found');
    expect(db.courseOffering.findMany).not.toHaveBeenCalled();
  });

  it('scopes representatives to their institution and assigned classes', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({
      userId: 'rep', roles: [{ role: 'STUDENT' }, { role: 'CLASS_REPRESENTATIVE', classId: 'class' }],
    });
    vi.mocked(db.user.findUnique).mockResolvedValue({ institutionId: 'institution' } as never);
    vi.mocked(db.courseOffering.findMany).mockResolvedValue([offering] as never);
    await expect(classPage('another-course')).rejects.toThrow('Not found');
    const html = renderToStaticMarkup(await classPage(offering.id));
    expect(html).toContain('/timetable?view=class&amp;offering=assigned-course');
    expect(html).toContain('/roster?from=class-rep&amp;offering=assigned-course');
    expect(db.courseOffering.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { classId: { in: ['class'] }, term: { institutionId: 'institution' } },
    }));
  });

  it('allows the administrator to open institution tools without class representative privileges', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'admin', roles: [{ role: 'PLATFORM_ADMIN' }] });
    vi.mocked(db.user.findUnique).mockResolvedValue({ institution: { id: 'institution', name: 'Synthetic institution', schoolEmailDomains: ['school.example.test'], enrollmentRequiresApproval: true } } as never);
    await expect(classPage()).rejects.toThrow('Not found');
    vi.mocked(db.user.count).mockResolvedValue(8);
    vi.mocked(db.academicYear.count).mockResolvedValue(1);
    vi.mocked(db.identifierClaim.count).mockResolvedValue(3);
    vi.mocked(db.curriculumSuggestion.count).mockRejectedValue(new Error('unavailable'));
    const html = renderToStaticMarkup(await AdminWorkspace());
    expect(html).toContain('3 pending');
    expect(html).toContain('Count unavailable');
    expect(db.identifierClaim.count).toHaveBeenCalledWith({ where: { institutionId: 'institution', status: 'PENDING' } });
    expect(html).toContain('Synthetic institution');
    expect(html).toContain('/admin/academic-planning');
  });
});
