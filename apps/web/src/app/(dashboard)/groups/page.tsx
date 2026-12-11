import { classWorkspaceHref } from '@/lib/workspace-links';
import { notFound } from 'next/navigation';
import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import Link from 'next/link';
import { headers } from 'next/headers';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import { logError } from '@talora/observability';
import { db } from '@talora/database';
import CreateGroupButton from './CreateGroupButton';
import GroupsClient from './GroupsClient';
import { loadVisibleGroupRequests } from '@/lib/visible-group-requests';

export default async function GroupsPage({ searchParams }: { searchParams?: Promise<{ offering?: string | string[]; from?: string }> }) {
  const params = await searchParams;
  const requested = params?.offering;
  let groups: any[] = [];
  let offeringName = 'No Offering Selected';
  let cohortName = '';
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
  let requiresSchoolEmail = false;
  let pendingRequests: Awaited<ReturnType<typeof loadVisibleGroupRequests>> = [];
  let ownRequests: Array<{ id: string; groupId: string; targetGroupId: string | null }> = [];
  const scopeHeader = (await headers()).get('x-user-scope');
  if (scopeHeader) {
    try {
      scope = await loadCurrentScope(scopeHeader);
      currentUserId = scope.userId;

      const offering = await resolveAuthorizedOffering(scope, requested);

      if (!offering) {
        const isOperational = scope.roles.some(
          (role: { role: string }) => role.role === 'CLASS_REPRESENTATIVE' || role.role === 'PLATFORM_ADMIN',
        );
        if (!isOperational && typeof db.user?.findUnique === 'function') {
          const viewer = await db.user.findUnique({
            where: { id: scope.userId },
            select: { schoolEmailVerifiedAt: true },
          });
          requiresSchoolEmail = !viewer?.schoolEmailVerifiedAt;
        }
      }

      if (offering) {
        offeringId = offering.id;
        nextGroupSequence = typeof offering.nextGroupSequence === 'number' ? offering.nextGroupSequence : undefined;
        isRep = await canManageOffering(scope, offering.id);
        offeringName = `${offering.term.name} · ${offering.unit.title} · ${offering.class.name}`;
        cohortName = offering.class.name;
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

        const rosterByGroup = new Map<string, Array<{ id: string; name: string }>>();
        if (isRep && params?.from !== 'class-rep' && dbGroups.length > 0) {
          const memberships = await db.groupMembership.findMany({
            where: { offeringId, archivedAt: null, groupId: { in: dbGroups.map(group => group.id) } },
            select: { groupId: true, student: { select: { id: true, fullName: true } } },
            orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
          });
          for (const { groupId, student } of memberships) {
            const roster = rosterByGroup.get(groupId) ?? [];
            roster.push({ id: student.id, name: student.fullName });
            rosterByGroup.set(groupId, roster);
          }
        }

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
          reservedPlaces: g._count.placeholders,
          ...(rosterByGroup.has(g.id) ? { roster: rosterByGroup.get(g.id) } : {}),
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

  if (requested !== undefined && !offeringId) notFound();

  if (!offeringId) {
    return (
      <div className="flex flex-col gap-6 h-full">
        <header className="groups-empty-heading">
          <div>
            <h2>
              {requiresSchoolEmail
                ? 'Verify school webmail to access course groups'
                : 'No course selected'}
            </h2>
          </div>
        </header>

        <section
          className="ledger-panel"
          style={{
            padding: '1.75rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
            maxWidth: '640px',
          }}
        >
          <p style={{ margin: 0, color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
            {requiresSchoolEmail
              ? 'Personal-email accounts can browse and enroll in course offerings, while private class groups, member rosters, and join requests remain restricted until you verify your school webmail address.'
              : 'Enroll in an offering or pick an active course from the switcher above to view and join study groups.'}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
            {requiresSchoolEmail && (
              <Link href="/profile" className="btn-primary" style={{ minHeight: '44px' }}>
                Verify school webmail
              </Link>
            )}
            <Link
              href="/enroll"
              className={requiresSchoolEmail ? 'btn-secondary' : 'btn-primary'}
              style={{ minHeight: '44px' }}
            >
              {requiresSchoolEmail ? 'View enrollments' : 'Explore courses'}
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const studentView = !(params?.from === 'class-rep' && isRep);
  const createGroup = (
    <CreateGroupButton
      offeringId={offeringId}
      disabled={!canCreateGroup}
      nextGroupSequence={nextGroupSequence}
      offeringLabel={offeringName}
    />
  );
  return (
    <div className={`flex flex-col gap-6 h-full${studentView ? ' student-groups-page' : ''}`}>
      {params?.from === 'class-rep' && isRep && offeringId && (
        <Link href={classWorkspaceHref(offeringId)} className="btn-secondary" style={{ width: 'fit-content' }}>Back to class rep tools</Link>
      )}
      {/* Header */}
      <header className="groups-course-heading">
        <div>
          <h2>{studentView ? `${cohortName} · Min ${stats.minGroupSize}, max ${stats.maxGroupSize} members` : offeringName}</h2>
        </div>
        <div className="groups-header-actions">{(!studentView || canCreateGroup) && createGroup}</div>
      </header>

      {/* KPI Row */}
      <div className="groups-overview grid grid-cols-2 lg:grid-cols-4 gap-4" hidden={studentView}>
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
        key={offeringId}
        studentView={studentView}
        createGroupAction={canCreateGroup ? createGroup : null}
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
