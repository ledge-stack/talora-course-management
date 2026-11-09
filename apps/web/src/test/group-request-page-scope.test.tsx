import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@talora/database';
import { canManageOffering, loadCurrentScope } from '../lib/authorization';
import { resolveAuthorizedOffering } from '../lib/getActiveOffering';
import GroupRequestsPage from '../app/(dashboard)/groups/requests/page';

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers({ 'x-user-scope': 'synthetic-session' })),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
}));
vi.mock('../lib/authorization', () => ({
  loadCurrentScope: vi.fn(), canManageOffering: vi.fn(),
}));
vi.mock('../lib/getActiveOffering', () => ({ resolveAuthorizedOffering: vi.fn() }));
vi.mock('@talora/database', () => ({
  db: {
    groupChangeRequest: { findMany: vi.fn() },
    group: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveAuthorizedOffering).mockResolvedValue({
    id: 'offering-a', unit: { title: 'Unit A' }, term: { name: 'Term A' }, class: { name: 'Class A' },
  });
});

describe('group request page scope', () => {
  it('rejects students before any request lookup', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'student-a', roles: [{ role: 'STUDENT' }] } as never);

    await expect(GroupRequestsPage()).rejects.toThrow('redirect:/');
    expect(resolveAuthorizedOffering).not.toHaveBeenCalled();
    expect(db.groupChangeRequest.findMany).not.toHaveBeenCalled();
  });

  it('rejects a representative of another class before request lookup', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'rep-b', roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-b' }] } as never);
    vi.mocked(canManageOffering).mockResolvedValue(false);

    await expect(GroupRequestsPage()).rejects.toThrow('redirect:/');
    expect(canManageOffering).toHaveBeenCalledWith(expect.objectContaining({ userId: 'rep-b' }), 'offering-a');
    expect(db.groupChangeRequest.findMany).not.toHaveBeenCalled();
  });

  it('queries only the authorized offering for an assigned representative', async () => {
    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'rep-a', roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-a' }] } as never);
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(db.groupChangeRequest.findMany).mockResolvedValue([]);
    vi.mocked(db.group.findMany).mockResolvedValue([]);
    vi.mocked(db.user.findMany).mockResolvedValue([]);

    await GroupRequestsPage();
    expect(db.groupChangeRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { group: { offeringId: 'offering-a' } },
    }));
  });
});
