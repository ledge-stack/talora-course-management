import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { db } from '@talora/database';
import { loadCurrentScope } from '../lib/authorization';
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
vi.mock('../lib/authorization', () => ({ loadCurrentScope: vi.fn() }));
vi.mock('../lib/getActiveOffering', () => ({ resolveAuthorizedOffering: vi.fn() }));
vi.mock('../lib/cached-queries', () => ({ getCachedOfferingKPIs: vi.fn() }));
vi.mock('@talora/database', () => ({
  db: { user: { findUnique: vi.fn() }, institution: { findMany: vi.fn() } },
}));

beforeEach(() => vi.clearAllMocks());

describe('truthful dashboard and institution states', () => {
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
