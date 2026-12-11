import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@talora/database';
import { canManageOffering } from '@/lib/authorization';
import GroupsPage from '../app/(dashboard)/groups/page';

vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-user-scope': 'scope' }) }));
vi.mock('@/lib/authorization', () => ({ loadCurrentScope: async () => ({ userId: 'student', roles: [{ role: 'STUDENT' }] }), canManageOffering: vi.fn() }));
vi.mock('@/lib/getActiveOffering', () => ({ resolveAuthorizedOffering: async () => ({ id: 'offering', term: { name: 'Term' }, unit: { title: 'Unit' }, class: { name: 'Class' }, minGroupSize: 2, maxGroupSize: 5 }) }));
vi.mock('@/lib/visible-group-requests', () => ({ loadVisibleGroupRequests: async () => [] }));
vi.mock('../app/(dashboard)/groups/GroupsClient', () => ({ default: () => null }));
vi.mock('../app/(dashboard)/groups/CreateGroupButton', () => ({ default: () => null }));
vi.mock('@talora/database', () => ({ db: {
  group: { findMany: vi.fn() }, user: { findMany: vi.fn() },
  enrollment: { count: vi.fn() }, groupMembership: { count: vi.fn(), findUnique: vi.fn() },
  groupChangeRequest: { findMany: vi.fn() },
} }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(db.group.findMany).mockResolvedValue([]);
  vi.mocked(db.user.findMany).mockResolvedValue([]);
  vi.mocked(db.enrollment.count).mockResolvedValue(0);
  vi.mocked(db.groupMembership.count).mockResolvedValue(0);
  vi.mocked(db.groupChangeRequest.findMany).mockResolvedValue([]);
});

describe('student membership on the group page', () => {
  it.each([
    { representative: true, groupId: 'group', canCreate: false },
    { representative: true, groupId: null, canCreate: true },
    { representative: false, groupId: 'group', canCreate: false },
    { representative: false, groupId: null, canCreate: true },
  ])('keeps membership and management independent: $representative, $groupId', async ({ representative, groupId, canCreate }) => {
    vi.mocked(canManageOffering).mockResolvedValue(representative);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue(groupId ? { groupId } as never : null);
    const page = await GroupsPage({});
    const [, header, , groups] = page.props.children;
    const createButton = header.props.children[1].props.children;
    expect(Boolean(createButton)).toBe(canCreate);
    expect(Boolean(groups.props.createGroupAction)).toBe(canCreate);
    expect(groups.props).toMatchObject({ userGroupId: groupId, isUserInGroup: !!groupId, isRep: representative });
    expect(db.groupMembership.findUnique).toHaveBeenCalledWith({ where: { studentId_activeOfferingId: { studentId: 'student', activeOfferingId: 'offering' } } });
  });
});
