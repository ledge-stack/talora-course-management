import { db } from '@talora/database';

export class GroupRequestConflict extends Error {}

/** A retry returns the original pending request, including its original reason. */
export async function savePendingGroupRequest(studentId: string, groupId: string, targetGroupId: string | null, reason: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const origin = await tx.group.findUnique({ where: { id: groupId } });
        const destination = targetGroupId
          ? await tx.group.findUnique({ where: { id: targetGroupId } }) : origin;
        if (!origin || !destination || origin.offeringId !== destination.offeringId ||
          origin.status === 'ARCHIVED' || destination.status === 'ARCHIVED' || destination.isLocked || groupId === targetGroupId)
          throw new GroupRequestConflict('This group is not accepting requests. Reload the group list.');
        const enrollment = await tx.enrollment.findUnique({
          where: { studentId_offeringId: { studentId, offeringId: origin.offeringId }, status: 'ACTIVE' },
        });
        if (!enrollment) throw new GroupRequestConflict('Active enrollment is required to request a group.');
        const membership = await tx.groupMembership.findUnique({
          where: { studentId_activeOfferingId: { studentId, activeOfferingId: origin.offeringId } },
        });
        if (targetGroupId ? membership?.groupId !== groupId : !!membership)
          throw new GroupRequestConflict('Your group membership changed. Reload the group list.');
        const existing = await tx.groupChangeRequest.findFirst({
          where: { studentId, groupId, targetGroupId, status: 'PENDING' },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        if (existing) return { request: existing, created: false };
        const request = await tx.groupChangeRequest.create({
          data: { studentId, groupId, targetGroupId, reason, status: 'PENDING' },
        });
        return { request, created: true };
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2034') {
        if (attempt < 2) continue;
        throw new GroupRequestConflict('The group changed while saving your request. Reload and try again.');
      }
      throw error;
    }
  }
  throw new GroupRequestConflict('Unable to save the group request. Try again.');
}
