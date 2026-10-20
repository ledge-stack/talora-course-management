import { db } from '@talora/database';
import { UnauthorizedError, loadCurrentScope } from '@/lib/authorization';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

async function getInstitutionAdmin(scopeHeader: string) {
  const scope = await loadCurrentScope(scopeHeader);
  const admin = await db.user.findUnique({
    where: { id: scope.userId },
    select: { id: true, institutionId: true, roles: { select: { role: true } } },
  });
  if (!admin || !admin.roles.some(role => role.role === 'PLATFORM_ADMIN')) return null;
  return admin;
}

export async function GET(req: NextRequest) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const admin = await getInstitutionAdmin(scopeHeader);
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const claims = await db.identifierClaim.findMany({
      where: { institutionId: admin.institutionId, status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: 100,
      select: {
        id: true,
        studentNumber: true,
        registrationNumber: true,
        createdAt: true,
        claimant: {
          select: { id: true, fullName: true, email: true, studentNumber: true, registrationNumber: true },
        },
      },
    });
    return NextResponse.json({ data: claims });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: 'Unable to load identifier claims' }, { status: 500 });
  }
}
