import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { db } from '@talora/database';
import { loadCurrentScope } from '../lib/authorization';
import { resolveAuthorizedOffering } from '../lib/getActiveOffering';
import { getCachedOfferingKPIs } from '../lib/cached-queries';
import InstitutionsPage from '../app/(dashboard)/admin/institutions/page';
import Dashboard from '../app/(dashboard)/page';
import DashboardLoadError from '../app/(dashboard)/DashboardLoadError';

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers({ 'x-user-scope': 'synthetic-session' })),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
  useRouter: vi.fn(),
}));
vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn(), canManageOffering: vi.fn() }));
vi.mock('../lib/getActiveOffering', () => ({ resolveAuthorizedOffering: vi.fn() }));
vi.mock('../lib/cached-queries', () => ({ getCachedOfferingKPIs: vi.fn() }));
vi.mock('../app/(dashboard)/RepresentativeWorkQueue', () => ({ default: () => null }));
vi.mock('@talora/database', () => ({
  db: { user: { findUnique: vi.fn() }, institution: { findMany: vi.fn() }, notification: { findMany: vi.fn() }, groupMembership: { findFirst: vi.fn() } },
}));

beforeEach(() => vi.clearAllMocks());

describe('truthful dashboard and institution states', () => {
  it('gives a student representative useful destinations without invented submission progress', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'rep', roles: [{ role: 'STUDENT' }, { role: 'CLASS_REPRESENTATIVE', classId: 'class' }] } as never);
    vi.mocked(resolveAuthorizedOffering).mockResolvedValue({ id: 'offering', classId: 'class', termId: 'term', term: { name: 'Term' }, unit: { title: 'Unit' }, class: { name: 'Class' } } as never);
    vi.mocked(getCachedOfferingKPIs).mockResolvedValue({ ungrouped: 1, incomplete: 1, requests: 0, issues: 0, deadlines: 1, totalEnrolled: 1, latestAssignment: { title: 'Synthetic assignment' }, dbDeadlines: [] } as never);
    vi.mocked(db.notification.findMany).mockResolvedValue([]);
    vi.mocked(db.groupMembership.findFirst).mockResolvedValue(null);

    const markup = renderToStaticMarkup(await Dashboard());
    expect(markup).toContain('href="/class-rep"');
    expect(markup).not.toContain('Synthetic assignment');
    expect(getCachedOfferingKPIs).not.toHaveBeenCalled();
    expect(resolveAuthorizedOffering).toHaveBeenCalledWith(expect.any(Object), undefined, 'student');
    expect(markup).not.toContain('href="#"');
    expect(markup).not.toContain('Submission progress');
    expect(markup).not.toContain('pending</span>');
  });
  it('does not render zero KPIs after a dashboard read fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(loadCurrentScope).mockRejectedValue(new Error('database unavailable'));

    const result = await Dashboard();
    expect(result.type).toBe(DashboardLoadError);
    expect(result.props).toEqual({});
    vi.mocked(console.error).mockRestore();
  });

  it('denies institution records to a student', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'student-a', roles: [{ role: 'STUDENT' }] } as never);

    await expect(InstitutionsPage()).rejects.toThrow('redirect:/');
    expect(db.institution.findMany).not.toHaveBeenCalled();
  });

  it('shows only the administrator’s real institution record', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'admin-a', roles: [{ role: 'PLATFORM_ADMIN' }] } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({ institutionId: 'institution-a' } as never);
    vi.mocked(db.institution.findMany).mockResolvedValue([{
      id: 'institution-a', code: 'SYN', name: 'Synthetic College',
      schoolEmailDomains: ['students.example.invalid'], _count: { users: 3 },
    }] as never);

    const markup = renderToStaticMarkup(await InstitutionsPage());
    expect(db.institution.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'institution-a' },
    }));
    expect(markup).toContain('Synthetic College');
    expect(markup).toContain('students.example.invalid');
    expect(markup).not.toContain('University of Technology');
  });
});
