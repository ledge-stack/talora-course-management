import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { db } from '@talora/database';
import { canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import {
  canShowLeaderContactInJoinContext,
  getGroupDiscoveryBadges,
} from '@/lib/activation-state';
import GroupsClient from '../app/(dashboard)/groups/GroupsClient';
import { GET as getGroupContact } from '../app/api/v1/groups/[id]/contact/route';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../app/(dashboard)/groups/ClassSettingsModal', () => ({
  default: () => null,
}));
vi.mock('../app/(dashboard)/groups/AssignUngroupedDnD', () => ({
  default: () => null,
}));
vi.mock('../app/(dashboard)/groups/ArchiveGroupDialog', () => ({
  default: () => null,
}));
vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  canViewOffering: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {
    statusCode = 401;
  },
}));
vi.mock('@/lib/api-logging', () => ({
  logApiError: vi.fn(),
}));
vi.mock('@talora/database', () => ({
  db: {
    group: {
      findUnique: vi.fn(),
    },
    enrollment: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
    groupMembership: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
  },
}));

const SYNTHETIC_GROUPS = [
  {
    id: 'grp-open',
    name: 'Group 1',
    sequenceNumber: 1,
    leader: 'Synthetic Leader A',
    leaderId: 'leader-a',
    membersCount: 2,
    status: 'ACTIVE',
    capacity: 5,
    isOpen: true,
    isLocked: false,
    reservedPlaces: 0,
  },
  {
    id: 'grp-closed',
    name: 'Group 2',
    sequenceNumber: 2,
    leader: 'Synthetic Leader B',
    leaderId: 'leader-b',
    membersCount: 3,
    status: 'ACTIVE',
    capacity: 5,
    isOpen: false,
    isLocked: false,
    reservedPlaces: 0,
  },
  {
    id: 'grp-full',
    name: 'Group 3',
    sequenceNumber: 3,
    leader: 'Synthetic Leader C',
    leaderId: 'leader-c',
    membersCount: 4,
    status: 'ACTIVE',
    capacity: 5,
    isOpen: true,
    isLocked: false,
    reservedPlaces: 1,
  },
  {
    id: 'grp-locked',
    name: 'Group 4',
    sequenceNumber: 4,
    leader: 'Synthetic Leader D',
    leaderId: 'leader-d',
    membersCount: 4,
    status: 'LOCKED',
    capacity: 5,
    isOpen: false,
    isLocked: true,
    reservedPlaces: 0,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('group discovery states and join-context leader contact privacy', () => {
  it('computes accurate discovery badges and gates leader contact to active ungrouped join contexts', () => {
    expect(
      getGroupDiscoveryBadges(SYNTHETIC_GROUPS[1], { isOwnGroup: false, isPending: true }).map(b => b.label),
    ).toEqual(['Request pending', 'Closed · Request only']);

    expect(
      getGroupDiscoveryBadges(SYNTHETIC_GROUPS[2], { isOwnGroup: false, isPending: false }).map(b => b.label),
    ).toEqual(['Full', 'Open']);

    expect(
      getGroupDiscoveryBadges(SYNTHETIC_GROUPS[3], { isOwnGroup: false, isPending: false }).map(b => b.label),
    ).toEqual(['Locked', 'Closed · Request only']);

    expect(
      canShowLeaderContactInJoinContext(SYNTHETIC_GROUPS[1], {
        isOwnGroup: false,
        isUserInGroup: false,
        isPending: true,
      }),
    ).toBe(true);

    expect(
      canShowLeaderContactInJoinContext(SYNTHETIC_GROUPS[1], {
        isOwnGroup: false,
        isUserInGroup: true,
        isPending: false,
      }),
    ).toBe(false);

    expect(
      canShowLeaderContactInJoinContext(SYNTHETIC_GROUPS[3], {
        isOwnGroup: false,
        isUserInGroup: false,
        isPending: false,
      }),
    ).toBe(false);
  });

  it('never exposes Contact leader or tel: links in broad listings and scopes Show leader contact to ungrouped pending requests', () => {
    const ungroupedMarkup = renderToStaticMarkup(
      <GroupsClient
        groups={SYNTHETIC_GROUPS}
        isUserInGroup={false}
        userGroupId={null}
        ownPendingGroupIds={['grp-closed']}
        ownRequestDetails={[{ id: 'req-1', groupId: 'grp-closed' }]}
        currentUserId="student-1"
        isRep={false}
        offeringId="off-1"
        studentView
        minGroupSize={2}
        maxGroupSize={5}
      />,
    );

    expect(ungroupedMarkup).not.toContain('Contact leader');
    expect(ungroupedMarkup).not.toContain('Invite only');
    expect(ungroupedMarkup).not.toContain('tel:');
    expect(ungroupedMarkup).toContain('3 open spots');
    expect(ungroupedMarkup).toContain('Full');
    expect(ungroupedMarkup).toContain('Locked');
    expect(ungroupedMarkup).toContain('Request pending');
    expect(ungroupedMarkup).toContain('Show leader contact');
    expect(ungroupedMarkup).not.toContain('Waiting for approval');
    expect(ungroupedMarkup).toContain('Go to pending requests');
    expect(ungroupedMarkup).toContain('class="btn-secondary" aria-describedby="join-warning-grp-open"');
    expect(ungroupedMarkup).toContain('class="btn-secondary groups-cancel-request"');
    expect(ungroupedMarkup).not.toContain('aria-label="Group members"');
    expect(ungroupedMarkup).toContain('aria-describedby="join-warning-grp-open"');
    expect(ungroupedMarkup).toContain('Joining cancels your pending request for Group 2.');
    expect(ungroupedMarkup).toContain('Browse groups');
    expect(ungroupedMarkup.match(/Synthetic Leader B/g)).toHaveLength(1);
    expect(ungroupedMarkup).toContain('<details class="ledger-panel group-discovery-row">');

    const groupedMarkup = renderToStaticMarkup(
      <GroupsClient
        groups={SYNTHETIC_GROUPS}
        isUserInGroup={true}
        userGroupId="grp-open"
        ownPendingGroupIds={['grp-closed']}
        ownRequestDetails={[{ id: 'req-1', groupId: 'grp-closed' }]}
        currentUserId="student-1"
        isRep={false}
        offeringId="off-1"
        studentView
      />,
    );

    expect(groupedMarkup).toContain('Transfer to Group 2 — Pending');
    expect(groupedMarkup).toContain('Open my group');
    expect(groupedMarkup).not.toContain('Request transfer');
    expect(groupedMarkup).not.toContain('Joining cancels');
    expect(groupedMarkup).toContain('/groups/mine?offering=off-1');
    expect(groupedMarkup).not.toContain('Show leader contact');
    expect(groupedMarkup).not.toContain('Contact leader');
    expect(groupedMarkup).not.toContain('tel:');
  });

  it('enforces 401, 404, 403, 409, and verified-phone reveal rules on GET /api/v1/groups/[id]/contact', async () => {
    const makeParams = (id = 'grp-closed') => ({ params: Promise.resolve({ id }) });
    const makeRequest = (id = 'grp-closed', authenticated = true) =>
      new Request(`https://talora.test/api/v1/groups/${id}/contact`, {
        headers: authenticated ? { 'x-user-scope': 'verified-scope' } : {},
      });

    const missingScopeRes = await getGroupContact(makeRequest('grp-closed', false), makeParams());
    expect(missingScopeRes.status).toBe(401);

    vi.mocked(loadCurrentScope).mockRejectedValueOnce(new UnauthorizedError('Unauthorized'));
    const rejectedScopeRes = await getGroupContact(makeRequest('grp-closed', true), makeParams());
    expect(rejectedScopeRes.status).toBe(401);

    vi.mocked(loadCurrentScope).mockResolvedValue({ userId: 'student-1', roles: [] } as never);
    vi.mocked(db.group.findUnique).mockResolvedValue({
      id: 'grp-closed',
      offeringId: 'off-1',
      status: 'ACTIVE',
      isLocked: false,
      leaderId: 'leader-b',
      leader: { phoneNumber: '+256700000002', phoneVerifiedAt: new Date('2026-10-01T00:00:00.000Z') },
    } as never);
    vi.mocked(canViewOffering).mockResolvedValueOnce(false);
    const crossTenantRes = await getGroupContact(makeRequest(), makeParams());
    expect(crossTenantRes.status).toBe(404);

    vi.mocked(canViewOffering).mockResolvedValue(true);
    vi.mocked(db.group.findUnique).mockResolvedValueOnce({
      id: 'grp-locked',
      offeringId: 'off-1',
      status: 'LOCKED',
      isLocked: true,
      leaderId: 'leader-d',
      leader: { phoneNumber: '+256700000004', phoneVerifiedAt: new Date() },
    } as never);
    const lockedRes = await getGroupContact(makeRequest('grp-locked'), makeParams('grp-locked'));
    expect(lockedRes.status).toBe(409);

    vi.mocked(db.group.findUnique).mockResolvedValue({
      id: 'grp-closed',
      offeringId: 'off-1',
      status: 'ACTIVE',
      isLocked: false,
      leaderId: 'leader-b',
      leader: { phoneNumber: '+256700000002', phoneVerifiedAt: new Date('2026-10-01T00:00:00.000Z') },
    } as never);
    vi.mocked(db.enrollment.findUnique).mockResolvedValueOnce(null);
    vi.mocked(db.enrollment.findFirst).mockResolvedValueOnce(null);
    const notEnrolledRes = await getGroupContact(makeRequest(), makeParams());
    expect(notEnrolledRes.status).toBe(403);

    vi.mocked(db.enrollment.findUnique).mockResolvedValue({ studentId: 'student-1', status: 'ACTIVE' } as never);
    vi.mocked(db.enrollment.findFirst).mockResolvedValue({ studentId: 'student-1', status: 'ACTIVE' } as never);
    vi.mocked(db.groupMembership.findFirst).mockResolvedValueOnce({ id: 'mem-1', groupId: 'grp-open' } as never);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValueOnce({ id: 'mem-1', groupId: 'grp-open' } as never);
    const alreadyGroupedRes = await getGroupContact(makeRequest(), makeParams());
    expect(alreadyGroupedRes.status).toBe(409);

    vi.mocked(db.groupMembership.findFirst).mockResolvedValue(null);
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue(null);
    vi.mocked(db.group.findUnique).mockResolvedValueOnce({
      id: 'grp-closed',
      offeringId: 'off-1',
      status: 'ACTIVE',
      isLocked: false,
      leaderId: 'leader-b',
      leader: { phoneNumber: '+256700000002', phoneVerifiedAt: null },
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      phoneNumber: '+256700000002',
      phoneVerifiedAt: null,
    } as never);
    const unverifiedLeaderRes = await getGroupContact(makeRequest(), makeParams());
    expect(unverifiedLeaderRes.status).toBe(200);
    expect(await unverifiedLeaderRes.json()).toEqual({ data: { phoneNumber: null } });

    vi.mocked(db.group.findUnique).mockResolvedValueOnce({
      id: 'grp-closed',
      offeringId: 'off-1',
      status: 'ACTIVE',
      isLocked: false,
      leaderId: 'leader-b',
      leader: { phoneNumber: '+256700000002', phoneVerifiedAt: new Date('2026-10-01T00:00:00.000Z') },
    } as never);
    vi.mocked(db.user.findUnique).mockResolvedValueOnce({
      phoneNumber: '+256700000002',
      phoneVerifiedAt: new Date('2026-10-01T00:00:00.000Z'),
    } as never);
    const allowedRes = await getGroupContact(makeRequest(), makeParams());
    expect(allowedRes.status).toBe(200);
    expect(await allowedRes.json()).toEqual({ data: { phoneNumber: '+256700000002' } });
  });
});
