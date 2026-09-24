import { db, Prisma } from '@talora/database';

/** Final capacity and enrollment checks live in the same serializable transaction as the insert. */
export async function addGroupMember(groupId: string, studentId: string, onAdded?: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const group = await tx.group.findUnique({
          where: { id: groupId },
          include: { offering: true, _count: { select: { memberships: true, placeholders: true } } },
        });
        if (!group || group.isLocked) throw new Error('Group unavailable');
        const enrollment = await tx.enrollment.findUnique({
          where: { studentId_offeringId: { studentId, offeringId: group.offeringId } },
        });
        if (!enrollment) throw new Error('Student is not enrolled in this offering');
        if (group._count.memberships + group._count.placeholders >= group.offering.maxGroupSize)
          throw new Error('Group is full');
        const membership = await tx.groupMembership.create({
          data: { groupId, studentId, offeringId: group.offeringId },
        });
        const leaderIsMember = await tx.groupMembership.findFirst({
          where: { groupId, studentId: group.leaderId }, select: { id: true },
        });
        await tx.group.update({
          where: { id: groupId },
          data: {
            ...(leaderIsMember ? {} : { leaderId: studentId }),
            ...(group.status === 'FORMING' && group._count.memberships + 1 >= group.offering.minGroupSize
              ? { status: 'COMPLETE' as const } : {}),
          },
        });
        if (onAdded) await onAdded(tx);
        return membership;
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2034' && attempt < 2) continue;
      throw error;
    }
  }
  throw new Error('Could not complete group membership');
}

export async function transferGroupMember(sourceId: string, targetId: string, studentId: string, offeringId: string, onMoved?: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const [source, target, membership] = await Promise.all([
          tx.group.findUnique({ where: { id: sourceId }, include: { offering: true, _count: { select: { memberships: true } } } }),
          tx.group.findUnique({ where: { id: targetId }, include: { _count: { select: { memberships: true, placeholders: true } } } }),
          tx.groupMembership.findUnique({ where: { studentId_offeringId: { studentId, offeringId } } }),
        ]);
        if (!source || !target || source.offeringId !== offeringId || target.offeringId !== offeringId ||
          !membership || membership.groupId !== sourceId) throw new Error('Invalid transfer');
        if (target.isLocked || target._count.memberships + target._count.placeholders >= source.offering.maxGroupSize)
          throw new Error('Target group is unavailable or full');
        if (source.leaderId === studentId && source._count.memberships > 1)
          throw new Error('Transfer group leadership before moving');
        const moved = await tx.groupMembership.update({
          where: { studentId_offeringId: { studentId, offeringId } }, data: { groupId: targetId },
        });
        if (source._count.memberships === 1)
          await tx.group.update({ where: { id: sourceId }, data: { status: 'ARCHIVED', isOpen: false } });
        else if (source.status === 'COMPLETE' && source._count.memberships - 1 < source.offering.minGroupSize)
          await tx.group.update({ where: { id: sourceId }, data: { status: 'FORMING' } });
        if (target.status === 'FORMING' && target._count.memberships + 1 >= source.offering.minGroupSize)
          await tx.group.update({ where: { id: targetId }, data: { status: 'COMPLETE' } });
        if (target._count.memberships === 0)
          await tx.group.update({ where: { id: targetId }, data: { leaderId: studentId } });
        if (onMoved) await onMoved(tx);
        return moved;
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2034' && attempt < 2) continue;
      throw error;
    }
  }
  throw new Error('Could not complete transfer');
}
