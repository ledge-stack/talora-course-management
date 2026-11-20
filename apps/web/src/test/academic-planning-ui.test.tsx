import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { headers } from 'next/headers';
import { loadCurrentScope } from '@/lib/authorization';
import AcademicPlanningPage from '../app/(dashboard)/admin/academic-planning/page';
import AcademicPlanningClient from '../app/(dashboard)/admin/academic-planning/AcademicPlanningClient';

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers({ 'x-user-scope': 'synthetic-scope' })),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));
vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(headers).mockResolvedValue(new Headers({ 'x-user-scope': 'synthetic-scope' }));
});

describe('academic planning access boundaries and 4-step workflow UI', () => {
  it('redirects unauthenticated callers to /login and plain students to /', async () => {
    vi.mocked(headers).mockResolvedValueOnce(new Headers());
    await expect(AcademicPlanningPage()).rejects.toThrow('redirect:/login');

    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'student-1',
      roles: [{ role: 'STUDENT' }],
    } as never);
    await expect(AcademicPlanningPage()).rejects.toThrow('redirect:/');
  });

  it('shows representatives scoped guidance linking to curriculum suggestions without publish access', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'rep-1',
      roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }],
    } as never);

    const markup = renderToStaticMarkup(await AcademicPlanningPage());
    expect(markup).toContain('Submit curriculum suggestions for your assigned class');
    expect(markup).toContain('href="/curriculum-suggestions"');
    expect(markup).not.toContain('Publish academic year');
    expect(markup).not.toContain('Step 1: Institution setup');
  });

  it('renders all 4 explicit planning steps, consequence statements, and recovery guidance for institution admins', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValueOnce({
      userId: 'admin-1',
      roles: [{ role: 'PLATFORM_ADMIN' }],
    } as never);

    const pageMarkup = renderToStaticMarkup(await AcademicPlanningPage());
    const clientMarkup = renderToStaticMarkup(<AcademicPlanningClient />);

    for (const html of [pageMarkup, clientMarkup]) {
      expect(html).toContain('Step 1: Institution setup');
      expect(html).toContain('Step 2: Recurring curriculum plans');
      expect(html).toContain('Step 3: Preview academic year');
      expect(html).toContain('Step 4: Publish &amp; recovery history');
      expect(html).toContain('Partial-failure recovery');
      expect(html).toContain('Existing and historical offerings are never overwritten');
      expect(html).toContain('Preview generated offerings');
    }
  });
});
