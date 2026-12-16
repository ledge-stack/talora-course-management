import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH } from '../app/api/v1/admin/programs/[id]/route';
import { db } from '@talora/database';
import { getAcademicActor, isInstitutionAdmin } from '@/lib/academic-planning';
import { NextRequest } from 'next/server';

vi.mock('@talora/database', () => ({
  db: {
    academicProgram: { updateMany: vi.fn(), findFirst: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(db)),
  },
}));
vi.mock('@/lib/academic-planning', () => ({
  getAcademicActor: vi.fn(),
  isInstitutionAdmin: vi.fn(),
  respondAcademicError: vi.fn(() => Response.json({ error: 'Unable to complete academic planning request.' }, { status: 500 })),
}));

const request = (body: unknown) => new NextRequest('https://talora.test/api/v1/admin/programs/program-1', {
  method: 'PATCH',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAcademicActor).mockResolvedValue({ actor: { id: 'admin-1', institutionId: 'institution-1' }, roles: [{ role: 'PLATFORM_ADMIN' }] } as never);
  vi.mocked(isInstitutionAdmin).mockReturnValue(true);
  vi.mocked(db.academicProgram.updateMany).mockResolvedValue({ count: 1 } as never);
  vi.mocked(db.academicProgram.findFirst).mockResolvedValue({
    id: 'program-1', institutionId: 'institution-1', durationYears: 3,
    cohorts: [{ durationYears: 4 }],
  } as never);
});

describe('program duration updates', () => {
  it('changes future intake duration while preserving existing cohort duration', async () => {
    const response = await PATCH(request({ durationYears: 3 }), { params: Promise.resolve({ id: 'program-1' }) });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { durationYears: 3, curriculumDurationYears: 4 } });
    expect(db.academicProgram.updateMany).toHaveBeenCalledWith({
      where: { id: 'program-1', institutionId: 'institution-1' },
      data: { durationYears: 3 },
    });
  });

  it('rejects invalid durations before updating the program', async () => {
    const response = await PATCH(request({ durationYears: 13 }), { params: Promise.resolve({ id: 'program-1' }) });

    expect(response.status).toBe(400);
    expect(db.academicProgram.updateMany).not.toHaveBeenCalled();
  });

  it('rejects representatives', async () => {
    vi.mocked(isInstitutionAdmin).mockReturnValue(false);

    const response = await PATCH(request({ durationYears: 3 }), { params: Promise.resolve({ id: 'program-1' }) });

    expect(response.status).toBe(403);
    expect(db.academicProgram.updateMany).not.toHaveBeenCalled();
  });

  it('updates program defaultStreams while keeping validation strict', async () => {
    const response = await PATCH(request({ defaultStreams: 'Day A, Day B, day a, Evening' }), {
      params: Promise.resolve({ id: 'program-1' }),
    });

    expect(response.status).toBe(200);
    expect(db.academicProgram.updateMany).toHaveBeenCalledWith({
      where: { id: 'program-1', institutionId: 'institution-1' },
      data: { defaultStreams: ['Day A', 'Day B', 'Evening'] },
    });

    const invalid = await PATCH(request({ defaultStreams: ['Day', 'Invalid<>!'] }), {
      params: Promise.resolve({ id: 'program-1' }),
    });
    expect(invalid.status).toBe(400);
  });
});
