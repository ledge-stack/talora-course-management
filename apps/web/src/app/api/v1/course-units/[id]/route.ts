import { loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@talora/database';

export const dynamic = 'force-dynamic';



export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(scopeHeader);
    
    // Check if user is a rep or admin
    const caller = await db.user.findUnique({ where: { id: scope.userId }, select: { institutionId: true } });
    const offerings = await db.courseOffering.findMany({ where: { unitId: (await params).id }, select: { classId: true, term: { select: { institutionId: true } } } });
    const isAdmin = scope.roles.some(r => r.role === 'PLATFORM_ADMIN');
    if (!caller || offerings.length === 0 || offerings.some(o => o.term.institutionId !== caller.institutionId) ||
      (!isAdmin && !offerings.every(o => scope.roles.some(r => r.role === 'CLASS_REPRESENTATIVE' && r.classId === o.classId))))
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const body = await req.json();
    const { title, lecturerName, lecturerEmail, lecturerPhone } = body;

    const updatedUnit = await db.courseUnit.update({
      where: { id: (await params).id },
      data: {
        title,
        lecturerName,
        lecturerEmail,
        lecturerPhone
      }
    });

    return NextResponse.json({ data: updatedUnit });
  } catch (err: any) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
