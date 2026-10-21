import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canReadPublishedMaterial } from '../lib/material-access';
import { db } from '@talora/database';
import { canViewOffering } from '../lib/authorization';

vi.mock('../lib/authorization', () => ({ canViewOffering: vi.fn() }));
vi.mock('@talora/database', () => ({ db: {
  user: { findUnique: vi.fn() },
  courseOffering: { findUnique: vi.fn(), findFirst: vi.fn() },
} }));

const scope = { userId: 'student', roles: [{ role: 'STUDENT' as const }] };

describe('past-paper access across terms', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(canViewOffering).mockResolvedValue(false);
    vi.mocked(db.courseOffering.findUnique).mockResolvedValue({ unitId: 'unit-a', term: { institutionId: 'institution-a' } } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue({ institutionId: 'institution-a' } as never);
  });

  it('does not carry notes into another term', async () => {
    expect(await canReadPublishedMaterial(scope, { offeringId: 'old', category: 'NOTE' })).toBe(false);
    expect(db.courseOffering.findFirst).not.toHaveBeenCalled();
  });

  it('does not reveal papers from another institution', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue({ institutionId: 'institution-b' } as never);
    expect(await canReadPublishedMaterial(scope, { offeringId: 'old', category: 'PAST_PAPER' })).toBe(false);
    expect(db.courseOffering.findFirst).not.toHaveBeenCalled();
  });

  it('requires enrollment in another offering of the same unit', async () => {
    vi.mocked(canViewOffering).mockReset().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    vi.mocked(db.courseOffering.findFirst).mockResolvedValue({ id: 'current' } as never);
    expect(await canReadPublishedMaterial(scope, { offeringId: 'old', category: 'PAST_PAPER' })).toBe(true);
    expect(db.courseOffering.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      unitId: 'unit-a', term: { institutionId: 'institution-a' },
      OR: expect.arrayContaining([{ enrollments: { some: { studentId: 'student', status: 'ACTIVE' } } }]),
    }) }));
  });
});
