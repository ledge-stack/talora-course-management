import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/academic-planning', () => ({
  getAcademicActor: vi.fn(),
  isInstitutionAdmin: vi.fn(),
  respondAcademicError: vi.fn((err: unknown) =>
    Response.json({ error: err instanceof Error ? err.message : 'Error' }, { status: 500 }),
  ),
}));

vi.mock('@/lib/cocis-catalog-provisioning', () => ({
  previewCocisCatalogProvisioning: vi.fn(),
  applyCocisCatalogProvisioning: vi.fn(),
}));

vi.mock('@/lib/rateLimit', () => ({
  rateLimit: vi.fn(),
}));

import { getAcademicActor, isInstitutionAdmin } from '@/lib/academic-planning';
import {
  applyCocisCatalogProvisioning,
  previewCocisCatalogProvisioning,
} from '@/lib/cocis-catalog-provisioning';
import { rateLimit } from '@/lib/rateLimit';
import { GET, POST } from '@/app/api/v1/admin/academic-planning/catalogs/cocis/route';

describe('CoCIS Semester 2 catalog provisioning API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAcademicActor).mockResolvedValue({
      actor: { id: 'admin-1', institutionId: 'inst-1' },
      roles: [{ role: 'PLATFORM_ADMIN' }],
    } as never);
    vi.mocked(isInstitutionAdmin).mockReturnValue(true);
    vi.mocked(rateLimit).mockResolvedValue({
      success: true,
      limit: 5,
      remaining: 4,
      reset: Date.now() + 60_000,
    });
  });

  it('rejects non-admin callers on GET and POST with 403', async () => {
    vi.mocked(isInstitutionAdmin).mockReturnValue(false);

    const getRes = await GET(new NextRequest('https://talora.test/api/v1/admin/academic-planning/catalogs/cocis'));
    expect(getRes.status).toBe(403);

    const postRes = await POST(
      new NextRequest('https://talora.test/api/v1/admin/academic-planning/catalogs/cocis', { method: 'POST' }),
    );
    expect(postRes.status).toBe(403);
    expect(applyCocisCatalogProvisioning).not.toHaveBeenCalled();
  });

  it('enforces rate limit on POST and passes markSemester2Current to institution-scoped service', async () => {
    vi.mocked(rateLimit).mockResolvedValueOnce({
      success: false,
      limit: 5,
      remaining: 0,
      reset: Date.now() + 60_000,
    });
    const throttled = await POST(
      new NextRequest('https://talora.test/api/v1/admin/academic-planning/catalogs/cocis', {
        method: 'POST',
        body: JSON.stringify({ markSemester2Current: true }),
      }),
    );
    expect(throttled.status).toBe(429);

    vi.mocked(previewCocisCatalogProvisioning).mockResolvedValueOnce({
      counts: { programsTotal: 5 },
    } as never);
    const previewRes = await GET(
      new NextRequest('https://talora.test/api/v1/admin/academic-planning/catalogs/cocis'),
    );
    expect(previewRes.status).toBe(200);
    expect(previewCocisCatalogProvisioning).toHaveBeenCalledWith('inst-1');

    vi.mocked(applyCocisCatalogProvisioning).mockResolvedValueOnce({
      academicYearName: '2026/2027',
      semester2TermName: 'Semester 2 2026/2027',
      markSemester2Current: true,
      created: { programs: 5, courseUnits: 80, curriculumVersions: 3, cohorts: 16, classCohorts: 16, semester2Offerings: 45 },
      alreadyExisting: { programs: 0, courseUnits: 0, cohorts: 0, classCohorts: 0, semester2Offerings: 0 },
      pendingPrograms: [],
    } as never);

    const applyRes = await POST(
      new NextRequest('https://talora.test/api/v1/admin/academic-planning/catalogs/cocis', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ markSemester2Current: true }),
      }),
    );
    expect(applyRes.status).toBe(200);
    expect(applyCocisCatalogProvisioning).toHaveBeenCalledWith('inst-1', 'admin-1', {
      markSemester2Current: true,
    });

    vi.mocked(applyCocisCatalogProvisioning).mockRejectedValueOnce(
      Object.assign(new Error('Transaction already closed'), { code: 'P2028' }),
    );
    const timeoutRes = await POST(
      new NextRequest('https://talora.test/api/v1/admin/academic-planning/catalogs/cocis', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ markSemester2Current: false }),
      }),
    );
    expect(timeoutRes.status).toBe(503);
    const timeoutPayload = await timeoutRes.json();
    expect(timeoutPayload.error).toContain('timed out');
  });
});
