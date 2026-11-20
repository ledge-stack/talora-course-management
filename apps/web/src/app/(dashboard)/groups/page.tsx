import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import { headers } from 'next/headers';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import { logError } from '@talora/observability';
import { db } from '@talora/database';
import CreateGroupButton from './CreateGroupButton';
import GroupsClient from './GroupsClient';
import { loadVisibleGroupRequests } from '@/lib/visible-group-requests';

export default async function GroupsPage() {
  let groups: any[] = [];
  let offeringName = 'No Offering Selected';
  const stats = {
    totalStudents: 0,
    studentsInGroups: 0,
    totalGroups: 0,
    minGroupSize: 4,
    maxGroupSize: 6,
  };
  let offeringId = '';
  let nextGroupSequence: number | undefined;
  let canCreateGroup = false;
  let isRep = false;
  let currentUserId = '';
  let userGroupId: string | null = null;

  let scope: any = null;
  let pendingRequests: Awaited<ReturnType<typeof loadVisibleGroupRequests>> = [];
  let ownRequests: Array<{ id: string; groupId: string; targetGroupId: string | null }> = [];
  const scopeHeader = (await headers()).get('x-user-scope');
  if (scopeHeader) {
    try {
      scope = await loadCurrentScope(scopeHeader);
      currentUserId = scope.userId;

      const offering = await resolveAuthorizedOffering(scope);

      if (offering) {
        offeringId = offering.id;
        nextGroupSequence = typeof offering.nextGroupSequence === 'number' ? offering.nextGroupSequence : undefined;
        isRep = await canManageOffering(scope, offering.id);
        offeringName = `${offering.term.name} · ${offering.unit.title} · ${offering.class.name}`;
        stats.minGroupSize = offering.minGroupSize;
        stats.maxGroupSize = offering.maxGroupSize;

        const dbGroups = await db.group.findMany({
          where: { offeringId: offering.id, status: { not: 'ARCHIVED' } },
          orderBy: { sequenceNumber: 'asc' },
          include: {
            _count: { select: { memberships: { where: { archivedAt: null } }, placeholders: true } },
          },
        });

        stats.totalGroups = dbGroups.length;

        const leaderIds = dbGroups.map(g => g.leaderId);
        const leaders = await db.user.findMany({
          where: { id: { in: leaderIds } },
          select: { id: true, fullName: true },
        });
        const leaderMap = new Map(leaders.map(l => [l.id, l]));

        groups = dbGroups.map(g => ({
          id: g.id,
          name: g.name,
          sequenceNumber: g.sequenceNumber,
          leader: leaderMap.get(g.leaderId)?.fullName || 'Unknown',
          leaderId: g.leaderId,
          membersCount: g._count.memberships,
          status: g.status,
          capacity: stats.maxGroupSize,
          isOpen: g.isOpen,
          isLocked: g.isLocked,
          reservedPlaces: g._count.placeholders
        }));

        stats.totalStudents = await db.enrollment.count({ where: { offeringId: offering.id, status: 'ACTIVE' } });
        stats.studentsInGroups = await db.groupMembership.count({
          where: {
            offeringId: offering.id,
            archivedAt: null,
            student: { enrollments: { some: { offeringId: offering.id, status: 'ACTIVE' } } }
          }
        });

        const userMembership = await db.groupMembership.findUnique({
          where: { studentId_activeOfferingId: { studentId: scope.userId, activeOfferingId: offering.id } }
        });
        userGroupId = userMembership?.groupId || null;
        canCreateGroup = !scope.roles.some((role: { role: string }) => role.role === 'STUDENT') || !userMembership;

        [pendingRequests, ownRequests] = await Promise.all([
          loadVisibleGroupRequests(offering.id, scope),
          db.groupChangeRequest.findMany({
            where: { studentId: scope.userId, status: 'PENDING', group: { offeringId: offering.id } },
            select: { id: true, groupId: true, targetGroupId: true },
          }),
        ]);
      }
    } catch (e) {
      logError('Failed to load group board', e, { module: 'Groups', action: 'SSR_LOAD' });
      throw e;
    }
  }

  const ownPendingGroupIds = ownRequests.map(request => request.targetGroupId || request.groupId);

  const overviewStats = [
    { label: 'Total groups', value: stats.totalGroups },
    { label: 'Students in groups', value: `${stats.studentsInGroups} / ${stats.totalStudents}` },
    { label: 'Ungrouped students', value: Math.max(0, stats.totalStudents - stats.studentsInGroups), isWarning: (stats.totalStudents - stats.studentsInGroups) > 0 },
    { label: 'Group rules', value: `Min ${stats.minGroupSize} · Max ${stats.maxGroupSize}` },
  ];

  return (
    <div className="flex flex-col gap-6 h-full">
      {/* Header */}
      <header className="page-header">
        <div>
          <h1>{offeringName}</h1>
        </div>
        <div className="flex items-center gap-3">
          {offeringId && (
            <CreateGroupButton
              offeringId={offeringId}
              disabled={!canCreateGroup}
              nextGroupSequence={nextGroupSequence}
              offeringLabel={offeringName}
            />
          )}
        </div>
      </header>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {overviewStats.map((stat, i) => (
          <div key={i} className="ledger-panel kpi-card">
            <div className="kpi-label">{stat.label}</div>
            <div className="kpi-value" style={{ color: stat.isWarning ? 'var(--color-danger)' : 'var(--color-text-primary)' }}>
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      <GroupsClient 
        ownRequestDetails={ownRequests.map(request => ({ id: request.id, groupId: request.targetGroupId || request.groupId }))}
        ownPendingGroupIds={ownPendingGroupIds}
        groups={groups} 
        isUserInGroup={!!userGroupId}
        userGroupId={userGroupId}
        currentUserId={currentUserId}
        isRep={isRep}
        offeringId={offeringId}
        pendingRequests={pendingRequests}
        minGroupSize={stats.minGroupSize}
        maxGroupSize={stats.maxGroupSize}
      />
    </div>
  );
}
