import { db, Prisma } from '@talora/database';

export class GroupCreationStateConflict extends Error {}
export class ImportedGroupConflict extends Error {}

/** Allocate a never-reused offering-local group number in the same transaction as creation. */
export async function createGroupWithNextNumber(
  offeringId: string,
  leaderId: string,
  options: { addLeaderAsMember?: boolean; isOpen?: boolean; displayName?: string } = {},
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const offering = await tx.courseOffering.update({
          where: { id: offeringId },
          data: { nextGroupSequence: { increment: 1 } },
          select: { nextGroupSequence: true, classId: true, maxGroupSize: true },
        });
        if (options.addLeaderAsMember) {
          const enrollment = await tx.enrollment.findUnique({
            where: { studentId_offeringId: { studentId: leaderId, offeringId }, status: 'ACTIVE' }, select: { id: true },
          });
          if (!enrollment || offering.maxGroupSize < 1) throw new GroupCreationStateConflict('Enrollment or group capacity changed');
        }
        const sequenceNumber = offering.nextGroupSequence - 1;
        const group = await tx.group.create({
          data: {
            offeringId,
            sequenceNumber,
            name: options.displayName?.trim() || `Group ${sequenceNumber}`,
            leaderId,
            isOpen: options.isOpen ?? true,
            status: 'FORMING',
          },
        });
        if (options.addLeaderAsMember) {
          await tx.groupMembership.create({ data: { groupId: group.id, studentId: leaderId, offeringId, activeOfferingId: offeringId } });
          const existingLeaderRole = await tx.userRole.findFirst({
            where: { userId: leaderId, role: 'GROUP_LEADER', classId: offering.classId },
            select: { id: true },
          });
          if (!existingLeaderRole) {
            await tx.userRole.create({
              data: { userId: leaderId, role: 'GROUP_LEADER', classId: offering.classId },
            });
          }
        }
        return group;
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2034' && attempt < 2) continue;
      throw error;
    }
  }
  throw new Error('Could not allocate a group number');
}

/** Serialize import lookup and creation on the offering, then add the first member safely. */
export async function createOrJoinImportedGroup(offeringId: string, studentId: string, name: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT "id" FROM "CourseOffering" WHERE "id" = ${offeringId} FOR UPDATE`;
        const offering = await tx.courseOffering.findUnique({ where: { id: offeringId }, select: { id: true, classId: true, minGroupSize: true, maxGroupSize: true } });
        if (!offering) throw new ImportedGroupConflict('The offering is unavailable.');
        const enrollment = await tx.enrollment.findUnique({ where: { studentId_offeringId: { studentId, offeringId }, status: 'ACTIVE' }, select: { id: true } });
        if (!enrollment) throw new ImportedGroupConflict('Enrollment is not active. Review this row.');
        const existing = await tx.group.findFirst({
          where: { offeringId, name },
          orderBy: { status: 'asc' },
          include: { _count: { select: { memberships: { where: { archivedAt: null } }, placeholders: true } } },
        });
        const membership = await tx.groupMembership.findUnique({
          where: { studentId_activeOfferingId: { studentId, activeOfferingId: offeringId } },
        });
        if (membership) {
          if (existing && membership.groupId === existing.id && existing.status !== 'ARCHIVED' && !existing.isLocked) return { joined: false };
          throw new ImportedGroupConflict('Group membership changed. Review this row.');
        }
        if (existing) {
          if (existing.status === 'ARCHIVED' || existing.isLocked) throw new ImportedGroupConflict('The target group is unavailable.');
          if (existing._count.memberships + existing._count.placeholders >= offering.maxGroupSize) throw new ImportedGroupConflict('The target group is full.');
          await tx.groupMembership.create({ data: { groupId: existing.id, studentId, offeringId, activeOfferingId: offeringId } });
          const leaderIsMember = await tx.groupMembership.findFirst({ where: { groupId: existing.id, studentId: existing.leaderId, archivedAt: null }, select: { id: true } });
          if (!leaderIsMember) {
            const role = await tx.userRole.findFirst({ where: { userId: studentId, role: 'GROUP_LEADER', classId: offering.classId }, select: { id: true } });
            if (!role) await tx.userRole.create({ data: { userId: studentId, role: 'GROUP_LEADER', classId: offering.classId } });
          }
          await tx.group.update({ where: { id: existing.id }, data: {
            ...(leaderIsMember ? {} : { leaderId: studentId }),
            ...(existing.status === 'FORMING' && existing._count.memberships + 1 >= offering.minGroupSize ? { status: 'COMPLETE' as const } : {}),
          } });
          return { joined: true };
        }
        if (offering.maxGroupSize < 1) throw new ImportedGroupConflict('The target group has no available places.');
        const sequence = await tx.courseOffering.update({ where: { id: offeringId }, data: { nextGroupSequence: { increment: 1 } }, select: { nextGroupSequence: true } });
        const group = await tx.group.create({ data: { offeringId, sequenceNumber: sequence.nextGroupSequence - 1, name, leaderId: studentId, isOpen: true, status: 'FORMING' } });
        await tx.groupMembership.create({ data: { groupId: group.id, studentId, offeringId, activeOfferingId: offeringId } });
        const role = await tx.userRole.findFirst({ where: { userId: studentId, role: 'GROUP_LEADER', classId: offering.classId }, select: { id: true } });
        if (!role) await tx.userRole.create({ data: { userId: studentId, role: 'GROUP_LEADER', classId: offering.classId } });
        return { joined: true };
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      const dbError = error as { code?: string; meta?: { code?: string } };
      const retryable = dbError.code === 'P2034' || (dbError.code === 'P2010' && dbError.meta?.code === '40001');
      if (retryable && attempt < 2) continue;
      if (retryable) throw new ImportedGroupConflict('Group state changed. Review this row and try again.');
      throw error;
    }
  }
  throw new ImportedGroupConflict('Group state changed. Review this row and try again.');
}

/** Final capacity and enrollment checks live in the same serializable transaction as the insert. */
export async function addGroupMember(groupId: string, studentId: string, onAdded?: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const group = await tx.group.findUnique({
          where: { id: groupId },
          include: { offering: true, _count: { select: { memberships: { where: { archivedAt: null } }, placeholders: true } } },
        });
        if (!group || group.isLocked || group.status === 'ARCHIVED') throw new Error('Group unavailable');
        const enrollment = await tx.enrollment.findUnique({
          where: { studentId_offeringId: { studentId, offeringId: group.offeringId }, status: 'ACTIVE' },
        });
        if (!enrollment) throw new Error('Student is not enrolled in this offering');
        if (group._count.memberships + group._count.placeholders >= group.offering.maxGroupSize)
          throw new Error('Group is full');
        const membership = await tx.groupMembership.create({
          data: { groupId, studentId, offeringId: group.offeringId, activeOfferingId: group.offeringId },
        });
        const leaderIsMember = await tx.groupMembership.findFirst({
          where: { groupId, studentId: group.leaderId, archivedAt: null }, select: { id: true },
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

export async function removeGroupMember(
  groupId: string,
  studentId: string,
  actorId: string,
  options: { allowLeaderRemoval?: boolean; allowLocked?: boolean; allowArchived?: boolean; onRemoved?: (tx: Prisma.TransactionClient) => Promise<unknown> } = {},
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const group = await tx.group.findUnique({
          where: { id: groupId },
          select: { id: true, offeringId: true, leaderId: true, isLocked: true, status: true, offering: { select: { classId: true, minGroupSize: true } } },
        });
        if (!group || (group.status === 'ARCHIVED' && !options.allowArchived)) return { kind: 'missing' as const };
        if (group.isLocked && !options.allowLocked) return { kind: 'locked' as const };

        const membership = await tx.groupMembership.findUnique({
          where: { studentId_activeOfferingId: { studentId, activeOfferingId: group.offeringId } },
          select: { groupId: true },
        });
        if (!membership || membership.groupId !== groupId) return { kind: 'missing' as const };
        const countBefore = await tx.groupMembership.count({ where: { groupId, archivedAt: null } });
        if (group.leaderId === studentId && countBefore > 1 && !options.allowLeaderRemoval) {
          return { kind: 'leader_transfer_required' as const };
        }

        await tx.groupMembership.delete({ where: { studentId_activeOfferingId: { studentId, activeOfferingId: group.offeringId } } });
        const remaining = await tx.groupMembership.findMany({
          where: { groupId, archivedAt: null },
          orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
          select: { studentId: true },
        });

        // Record the explicit decision before bulk-closing other pending requests.
        // Both still roll back together if the decision lost a cancellation race.
        if (options.onRemoved) await options.onRemoved(tx);
        if (group.status === 'ARCHIVED') {
          // Archived groups stay archived while their preserved membership is administratively reconciled.
        } else if (remaining.length === 0) {
          await tx.group.update({ where: { id: groupId }, data: { status: 'ARCHIVED', isOpen: false, isLocked: true } });
          await tx.groupChangeRequest.updateMany({
            where: { OR: [{ groupId }, { targetGroupId: groupId }], status: 'PENDING' },
            data: { status: 'GROUP_ARCHIVED' },
          });
          if (group.leaderId === studentId && group.offering?.classId) {
            const ledCount = await tx.group.count({
              where: { leaderId: group.leaderId, status: { not: 'ARCHIVED' }, offering: { classId: group.offering.classId } },
            });
            if (ledCount === 0) {
              await tx.userRole.deleteMany({
                where: { userId: group.leaderId, role: 'GROUP_LEADER', classId: group.offering.classId },
              });
            }
          }
        } else {
          const nextLeaderId = group.leaderId === studentId ? remaining[0].studentId : group.leaderId;
          const status = remaining.length >= group.offering.minGroupSize ? 'COMPLETE' : 'FORMING';
          await tx.group.update({ where: { id: groupId }, data: { leaderId: nextLeaderId, status } });
          await tx.groupChangeRequest.updateMany({
            where: { studentId, status: 'PENDING', group: { offeringId: group.offeringId } },
            data: { status: 'REJECTED' },
          });
        }

        await tx.auditLog.create({
          data: { userId: actorId, action: 'GROUP_MEMBER_REMOVED', details: JSON.stringify({ groupId, offeringId: group.offeringId, memberId: studentId, archived: remaining.length === 0 }) },
        });
        return { kind: 'removed' as const, archived: remaining.length === 0, remainingCount: remaining.length };
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2034' && attempt < 2) continue;
      throw error;
    }
  }
  throw new Error('Could not remove group member');
}

export class GroupTransferStateConflict extends Error {}

/** Transfer leadership without changing the current or next leader's group membership. */
export async function transferGroupLeadership(groupId: string, actorId: string, newLeaderId: string) {
  return db.$transaction(async tx => {
    const group = await tx.group.findUnique({
      where: { id: groupId },
      select: { id: true, leaderId: true, status: true, offeringId: true, offering: { select: { classId: true } } },
    });
    if (!group || group.status === 'ARCHIVED') return { kind: 'missing' as const };
    if (group.leaderId === newLeaderId) return { kind: 'unchanged' as const };

    const [membership, activeLeader] = await Promise.all([
      tx.groupMembership.findUnique({
        where: { studentId_activeOfferingId: { studentId: newLeaderId, activeOfferingId: group.offeringId } },
        select: { groupId: true },
      }),
      tx.user.findUnique({ where: { id: newLeaderId }, select: { isActive: true } }),
    ]);
    if (membership?.groupId !== groupId || !activeLeader?.isActive) return { kind: 'invalid_member' as const };

    const changed = await tx.group.updateMany({
      where: { id: groupId, leaderId: group.leaderId, status: { not: 'ARCHIVED' } },
      data: { leaderId: newLeaderId },
    });
    if (changed.count !== 1) return { kind: 'conflict' as const };

    const oldLeaderGroupsInClass = await tx.group.count({
      where: { leaderId: group.leaderId, status: { not: 'ARCHIVED' }, offering: { classId: group.offering.classId } },
    });
    if (oldLeaderGroupsInClass === 0) {
      await tx.userRole.deleteMany({
        where: { userId: group.leaderId, role: 'GROUP_LEADER', classId: group.offering.classId },
      });
    }
    const nextLeaderRole = await tx.userRole.findFirst({
      where: { userId: newLeaderId, role: 'GROUP_LEADER', classId: group.offering.classId },
      select: { id: true },
    });
    if (!nextLeaderRole) {
      await tx.userRole.create({ data: { userId: newLeaderId, role: 'GROUP_LEADER', classId: group.offering.classId } });
    }
    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: 'GROUP_LEADERSHIP_TRANSFERRED',
        details: JSON.stringify({ groupId, offeringId: group.offeringId, previousLeaderId: group.leaderId, nextLeaderId: newLeaderId }),
      },
    });
    return { kind: 'transferred' as const, previousLeaderId: group.leaderId, newLeaderId };
  }, { isolationLevel: 'Serializable' });
}

export async function transferGroupMember(sourceId: string, targetId: string, studentId: string, offeringId: string, actorId: string, onMoved?: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const [source, target, membership, enrollment] = await Promise.all([
          tx.group.findUnique({ where: { id: sourceId }, include: { offering: true, _count: { select: { memberships: { where: { archivedAt: null } } } } } }),
          tx.group.findUnique({ where: { id: targetId }, include: { _count: { select: { memberships: { where: { archivedAt: null } }, placeholders: true } } } }),
          tx.groupMembership.findUnique({ where: { studentId_activeOfferingId: { studentId, activeOfferingId: offeringId } } }),
          tx.enrollment.findUnique({ where: { studentId_offeringId: { studentId, offeringId }, status: 'ACTIVE' }, select: { id: true } }),
        ]);
        if (!source || !target || source.offeringId !== offeringId || target.offeringId !== offeringId ||
          !membership || membership.groupId !== sourceId) throw new Error('Invalid transfer');
        if (!enrollment || source.status === 'ARCHIVED' || source.isLocked || target.status === 'ARCHIVED')
          throw new GroupTransferStateConflict('Enrollment or group state changed');
        if (target.isLocked || target._count.memberships + target._count.placeholders >= source.offering.maxGroupSize)
          throw new Error('Target group is unavailable or full');
        if (source.leaderId === studentId && source._count.memberships > 1)
          throw new Error('Transfer group leadership before moving');
        const moved = await tx.groupMembership.update({
          where: { studentId_activeOfferingId: { studentId, activeOfferingId: offeringId } }, data: { groupId: targetId },
        });
        if (onMoved) await onMoved(tx);
        if (source._count.memberships === 1) {
          await tx.group.update({ where: { id: sourceId }, data: { status: 'ARCHIVED', isOpen: false, isLocked: true } });
          await tx.groupChangeRequest.updateMany({
            where: { OR: [{ groupId: sourceId }, { targetGroupId: sourceId }], status: 'PENDING' },
            data: { status: 'GROUP_ARCHIVED' },
          });
          if (source.leaderId === studentId && source.offering?.classId) {
            const ledCount = await tx.group.count({
              where: { leaderId: source.leaderId, status: { not: 'ARCHIVED' }, offering: { classId: source.offering.classId } },
            });
            if (ledCount === 0) {
              await tx.userRole.deleteMany({
                where: { userId: source.leaderId, role: 'GROUP_LEADER', classId: source.offering.classId },
              });
            }
          }
        } else {
          const remainingCount = source._count.memberships - 1;
          const remainingStatus = remainingCount >= source.offering.minGroupSize ? 'COMPLETE' : 'FORMING';
          await tx.group.update({
            where: { id: sourceId },
            data: { status: remainingStatus, ...(source.leaderId === studentId ? { leaderId: (await tx.groupMembership.findFirst({ where: { groupId: sourceId, archivedAt: null }, orderBy: { joinedAt: 'asc' }, select: { studentId: true } }))?.studentId } : {}) },
          });
        }
        if (target.status === 'FORMING' && target._count.memberships + 1 >= source.offering.minGroupSize)
          await tx.group.update({ where: { id: targetId }, data: { status: 'COMPLETE' } });
        if (target._count.memberships === 0)
          await tx.group.update({ where: { id: targetId }, data: { leaderId: studentId } });
        await tx.auditLog.create({
          data: { userId: actorId, action: 'GROUP_MEMBERSHIP_TRANSFERRED', details: JSON.stringify({ studentId, sourceGroupId: sourceId, targetGroupId: targetId, offeringId }) },
        });
        return moved;
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2034' && attempt < 2) continue;
      throw error;
    }
  }
  throw new Error('Could not complete transfer');
}
