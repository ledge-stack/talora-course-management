import { db } from '@talora/database';
import type { UserScope } from '@talora/auth';
import { canManageOffering, canViewOffering } from './authorization';

/** Only decision makers receive pending request details in rendered page data. */
export async function loadVisibleGroupRequests(
  offeringId: string,
  scope: UserScope,
) {
  if (!(await canViewOffering(scope, offeringId))) return [];
  const canManage = await canManageOffering(scope, offeringId);
  let leaderGroupIds: string[] = [];
  if (!canManage) {
    const ledGroups = await db.group.findMany({
      where: { offeringId, leaderId: scope.userId, status: { not: 'ARCHIVED' } },
      select: { id: true },
    });
    leaderGroupIds = ledGroups.map(group => group.id);
    if (leaderGroupIds.length === 0) return [];
  }

  const requests = await db.groupChangeRequest.findMany({
    where: {
      group: { offeringId },
      status: 'PENDING',
      ...(!canManage ? {
        OR: [
          { groupId: { in: leaderGroupIds }, targetGroupId: null },
          { targetGroupId: { in: leaderGroupIds } },
        ],
      } : {}),
    },
    select: {
      id: true,
      groupId: true,
      targetGroupId: true,
      studentId: true,
      reason: true,
    },
  });
  if (requests.length === 0) return [];

  const students = await db.user.findMany({
    where: { id: { in: requests.map(request => request.studentId) } },
    select: { id: true, fullName: true, studentNumber: true },
  });
  const studentById = new Map(students.map(student => [student.id, student]));

  return requests.map(request => ({
    id: request.id,
    groupId: request.groupId,
    targetGroupId: request.targetGroupId,
    studentName: studentById.get(request.studentId)?.fullName ?? 'Unknown student',
    studentNumber: studentById.get(request.studentId)?.studentNumber ?? null,
    reason: request.reason,
  }));
}
