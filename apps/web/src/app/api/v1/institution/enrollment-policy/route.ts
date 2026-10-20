import { db } from '@talora/database';
import { UnauthorizedError, loadCurrentScope } from '@/lib/authorization';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

async function institutionAdmin(scopeHeader: string) {
  const scope = await loadCurrentScope(scopeHeader);
  const admin = await db.user.findUnique({
    where: { id: scope.userId },
    select: { id: true, institutionId: true, roles: { select: { role: true } } },
  });
  return admin?.roles.some(role => role.role === 'PLATFORM_ADMIN') ? admin : null;
}

export async function GET(req: NextRequest) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const admin = await institutionAdmin(scopeHeader);
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const institution = await db.institution.findUnique({
      where: { id: admin.institutionId },
      select: { id: true, name: true, enrollmentRequiresApproval: true },
    });
    return institution ? NextResponse.json({ data: institution }) : NextResponse.json({ error: 'Institution not found' }, { status: 404 });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: 'Unable to load enrollment policy' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const scopeHeader = req.headers.get('x-user-scope');
    if (!scopeHeader) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const admin = await institutionAdmin(scopeHeader);
    if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const body: unknown = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Provide a valid enrollment policy.' }, { status: 400 });
    const requiresApproval = 'requiresApproval' in body ? body.requiresApproval : undefined;
    if (typeof requiresApproval !== 'boolean') return NextResponse.json({ error: 'requiresApproval must be a boolean.' }, { status: 400 });
    await db.$transaction(async tx => {
      await tx.institution.update({ where: { id: admin.institutionId }, data: { enrollmentRequiresApproval: requiresApproval } });
      await tx.auditLog.create({
        data: { userId: admin.id, action: 'INSTITUTION_ENROLLMENT_POLICY_UPDATED', details: JSON.stringify({ requiresApproval }) },
      });
    });
    return NextResponse.json({ success: true, requiresApproval });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: 'Unable to save enrollment policy' }, { status: 500 });
  }
}
