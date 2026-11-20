import { canManageOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { logApiError } from '@/lib/api-logging';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';
import { createGroupWithNextNumber } from '@/lib/group-membership';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    const payload = await loadCurrentScope(scopeHeader);
    const offeringId = (await params).id;
    if (!(await canManageOffering(payload, offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    
    // Verify user is rep or admin
    const isAdminOrRep = payload.roles.some((r: any) => 
      r.role === 'PLATFORM_ADMIN' || (r.role === 'CLASS_REPRESENTATIVE' && r.classId)
    );
    
    if (!isAdminOrRep) {
      return NextResponse.json({ message: 'Forbidden: Only Class Reps can bulk assign' }, { status: 403 });
    }
    
    const offering = await db.courseOffering.findUnique({
      where: { id: offeringId }
    });
    
    if (!offering) return NextResponse.json({ message: 'Offering not found' }, { status: 404 });

    // Find all enrolled students who are NOT in a group for this offering
    const enrollments = await db.enrollment.findMany({
      where: { offeringId, status: 'ACTIVE' },
      include: { student: true }
    });
    
    const memberships = await db.groupMembership.findMany({
      where: { offeringId, archivedAt: null }
    });
    
    const groupedStudentIds = new Set(memberships.map(m => m.studentId));
    
    const ungroupedStudents = enrollments
      .filter(e => !groupedStudentIds.has(e.studentId))
      .map(e => e.student);
      
    if (ungroupedStudents.length === 0) {
      return NextResponse.json({ message: 'No ungrouped students to assign' });
    }

    // Shuffle the students to ensure truly random allocation, especially when creating new groups
    for (let i = ungroupedStudents.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ungroupedStudents[i], ungroupedStudents[j]] = [ungroupedStudents[j], ungroupedStudents[i]];
    }

    // Find all groups that are active, open, not locked, and have space
    const groups = await db.group.findMany({
      where: {
        offeringId,
        status: { not: 'ARCHIVED' },
        isOpen: true,
        isLocked: false
      },
      include: {
        _count: { select: { memberships: { where: { archivedAt: null } }, placeholders: true } }
      }
    });

    const openGroupsWithSpace = groups
      .map(g => ({
        ...g,
        totalMembers: g._count.memberships + g._count.placeholders
      }))
      .filter(g => g.totalMembers < offering.maxGroupSize);

    let assignedCount = 0;
    let newGroupsCreated = 0;

    for (const student of ungroupedStudents) {
      if (openGroupsWithSpace.length > 0) {
        // Pick a random open group
        const randomIndex = Math.floor(Math.random() * openGroupsWithSpace.length);
        const targetGroup = openGroupsWithSpace[randomIndex];
        
        await db.groupMembership.create({
          data: {
            groupId: targetGroup.id,
            studentId: student.id,
            offeringId,
            activeOfferingId: offeringId
          }
        });
        assignedCount++;
        
        // Update local count
        targetGroup.totalMembers++;
        if (targetGroup.totalMembers >= offering.maxGroupSize) {
          // Remove from openGroupsWithSpace
          openGroupsWithSpace.splice(randomIndex, 1);
        }
      } else {
        const newGroup = await createGroupWithNextNumber(offeringId, student.id, { addLeaderAsMember: true });
        
        assignedCount++;
        newGroupsCreated++;
        
        // Add to open groups pool if it has space
        if (offering.maxGroupSize > 1) {
          openGroupsWithSpace.push({
            ...newGroup,
            _count: { memberships: 1, placeholders: 0 },
            totalMembers: 1
          } as any);
        }
      }
    }

    await db.auditLog.create({
      data: {
        userId: payload.userId,
        action: 'GROUPS_BULK_AUTO_ASSIGNED',
        details: JSON.stringify({
          offeringId,
          assignedCount,
          newGroupsCreated,
        }),
      },
    });

    return NextResponse.json({
      success: true,
      message: `Successfully assigned ${assignedCount} students. Created ${newGroupsCreated} new groups.`
    });

  } catch (error: unknown) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    logApiError('Bulk auto-assign failed', error, { request, module: 'Groups', action: 'BULK_AUTO_ASSIGN' });
    return NextResponse.json({ message: 'Unable to auto-assign students' }, { status: 500 });
  }
}
