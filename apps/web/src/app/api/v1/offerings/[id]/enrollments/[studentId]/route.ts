import { canManageOffering } from '@/lib/authorization';
import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextResponse } from 'next/server';
import { db } from '@talora/database';

export const dynamic = 'force-dynamic';


export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string, studentId: string }> }
) {
  try {
    const scopeHeader = request.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ code: 'UNAUTHORIZED' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    if (!(await canManageOffering(scope, (await params).id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const isRepOrAdmin = scope.roles.some((r: any) => 
      r.role === 'CLASS_REPRESENTATIVE' || r.role === 'PLATFORM_ADMIN'
    );

    if (!isRepOrAdmin) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'Only Class Reps or Admins can unenroll students' }, { status: 403 });
    }

    if (scope.userId === (await params).studentId) {
      return NextResponse.json({ code: 'FORBIDDEN', message: 'You cannot unenroll yourself from the roster. Please contact an admin.' }, { status: 403 });
    }

    // Wrap in a transaction to ensure clean removal
    await db.$transaction([
      db.groupMembership.deleteMany({
        where: { offeringId: (await params).id, studentId: (await params).studentId }
      }),
      db.groupChangeRequest.deleteMany({
        where: { studentId: (await params).studentId, group: { offeringId: (await params).id } }
      }),
      db.enrollment.deleteMany({
        where: { offeringId: (await params).id, studentId: (await params).studentId }
      })
    ]);

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Error removing student from offering:', error);
    return NextResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
