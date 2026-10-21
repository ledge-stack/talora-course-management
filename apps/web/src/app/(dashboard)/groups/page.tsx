import { loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import { headers } from 'next/headers';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import { db } from '@talora/database';
import CreateGroupButton from './CreateGroupButton';
import GroupsClient from './GroupsClient';
import DashboardRetry from '../DashboardRetry';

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
  let canCreateGroup = false;
  let isRep = false;
  let currentUserId = '';
  let userGroupId: string | null = null;
  let pageError = '';

  let scope: any = null;
  const scopeHeader = (await headers()).get('x-user-scope');
  if (scopeHeader) {
    try {
      scope = await loadCurrentScope(scopeHeader);
      currentUserId = scope.userId;
    } catch (e) {
      console.error(e);
      pageError = 'Your access could not be checked. Check your connection and try again.';
    }
  }

  if (scope && !pageError) {
    try {
      const offering = await resolveAuthorizedOffering(scope);

      if (offering) {
        isRep = scope.roles.some((role: any) =>
          role.role === 'PLATFORM_ADMIN' ||
          (role.role === 'CLASS_REPRESENTATIVE' && role.classId === offering.classId)
        );
        offeringId = offering.id;
        offeringName = `${offering.term.name} · ${offering.unit.title} · ${offering.class.name}`;
        stats.minGroupSize = offering.minGroupSize;
        stats.maxGroupSize = offering.maxGroupSize;
        
        const dbGroups = await db.group.findMany({
          where: { offeringId: offering.id, status: { not: 'ARCHIVED' } },
          orderBy: { sequenceNumber: 'asc' },
          include: {
            _count: { select: { memberships: true } },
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
          isOpen: g.isOpen
        }));

        stats.totalStudents = await db.enrollment.count({ where: { offeringId: offering.id, status: 'ACTIVE' } });
        stats.studentsInGroups = await db.groupMembership.count({ 
          where: { 
            offeringId: offering.id,
            student: { enrollments: { some: { offeringId: offering.id, status: 'ACTIVE' } } }
          } 
        });

        if (scopeHeader) {
          const scope = await loadCurrentScope(scopeHeader);
          const isStudent = scope.roles.some((r: any) => r.role === 'STUDENT');
          if (isStudent) {
            const userMembership = await db.groupMembership.findUnique({
              where: { studentId_offeringId: { studentId: scope.userId, offeringId: offering.id } }
            });
            userGroupId = userMembership?.groupId || null;
            canCreateGroup = !userMembership;
          } else {
            // Reps can create groups
            canCreateGroup = isRep;
          }
        }
      }
    } catch (e) {
      console.error(e);
      pageError = 'Group data could not be loaded. Check your connection and try again.';
    }
  }

  // Fetch pending requests for the offering
  let pendingRequests: any[] = [];
  if (offeringId && !pageError) {
    try {
    const ledGroups = isRep ? [] : await db.group.findMany({
      where: { offeringId, leaderId: currentUserId, status: { not: 'ARCHIVED' } },
      select: { id: true },
    });
    const canReviewRequests = isRep || ledGroups.length > 0;
    const ledGroupIds = ledGroups.map(group => group.id);
    const requestWhere = isRep
      ? { group: { offeringId }, status: 'PENDING' }
      : { group: { offeringId }, status: 'PENDING', OR: [{ groupId: { in: ledGroupIds } }, { targetGroupId: { in: ledGroupIds } }] };
    if (!canReviewRequests) {
      pendingRequests = [];
    } else {
    const rawRequests = await db.groupChangeRequest.findMany({
      where: requestWhere,
      include: { group: { select: { id: true, leaderId: true } } }
    });

    if (rawRequests.length > 0) {
      const studentIds = rawRequests.map(r => r.studentId);
      const students = await db.user.findMany({
        where: { id: { in: studentIds } },
        select: { id: true, fullName: true, email: true, studentNumber: true }
      });
      const studentMap = new Map(students.map(s => [s.id, s]));

      pendingRequests = rawRequests.map(r => ({
        id: r.id,
        groupId: r.groupId,
        targetGroupId: r.targetGroupId,
        groupLeaderId: r.group.leaderId,
        studentId: r.studentId,
        studentName: studentMap.get(r.studentId)?.fullName || 'Unknown Student',
        studentEmail: studentMap.get(r.studentId)?.email,
        studentNumber: studentMap.get(r.studentId)?.studentNumber,
        reason: r.reason
      }));
    }
    }
    } catch (e) {
      console.error(e);
      pageError = 'Group requests could not be loaded. Check your connection and try again.';
    }
  }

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
          <div className="eyebrow" style={{ marginBottom: '0.375rem' }}>Group formation</div>
          <h1>{offeringName}</h1>
        </div>
        <div className="flex items-center gap-3">
          {offeringId && (
            <CreateGroupButton offeringId={offeringId} disabled={!canCreateGroup} />
          )}
        </div>
      </header>

      {pageError ? (
        <section className="ledger-panel" role="alert" style={{ padding: '1.25rem' }}>
          <p style={{ color: 'var(--color-danger)', margin: '0 0 1rem' }}>{pageError}</p>
          <DashboardRetry />
        </section>
      ) : !offeringId ? (
        <section className="ledger-panel" role="status" style={{ padding: '1.25rem' }}>
          <p style={{ color: 'var(--color-text-secondary)', margin: '0 0 1rem' }}>Choose or enroll in a course offering to view its active groups.</p>
          <a href="/enroll" className="btn-primary" style={{ textDecoration: 'none' }}>View course offerings</a>
        </section>
      ) : <>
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
        groups={groups} 
        isUserInGroup={!canCreateGroup || isRep}
        userGroupId={userGroupId}
        currentUserId={currentUserId}
        isRep={isRep}
        offeringId={offeringId}
        pendingRequests={pendingRequests}
        minGroupSize={stats.minGroupSize}
        maxGroupSize={stats.maxGroupSize}
      />
      </>}
    </div>
  );
}
