import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { deleteMaterialObject, signMaterialDownload, verifyMaterialUpload } from '@/lib/material-storage';
import { db } from '@talora/database';
import { canReadPublishedMaterial } from '@/lib/material-access';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const header = request.headers.get('x-user-scope');
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(header);
    const material = await db.courseMaterial.findUnique({ where: { id: (await params).id } });
    if (!material || !(material.status === 'APPROVED' && await canReadPublishedMaterial(scope, material)) &&
      !(material.status === 'PENDING' && await canManageOffering(scope, material.offeringId)))
      return NextResponse.json({ error: 'Resource unavailable' }, { status: 404 });
    const url = material.source === 'LINK' ? material.url : await signMaterialDownload(material.storageKey!);
    return NextResponse.json({ url });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Failed to open resource', error);
    return NextResponse.json({ error: 'Could not open resource' }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const header = request.headers.get('x-user-scope');
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(header);
    const material = await db.courseMaterial.findUnique({ where: { id: (await params).id } });
    if (!material || !(await canManageOffering(scope, material.offeringId)))
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    if (material.status !== 'PENDING') return NextResponse.json({ error: 'Already reviewed' }, { status: 409 });
    const { status } = await request.json();
    if (status !== 'APPROVED' && status !== 'REJECTED') return NextResponse.json({ error: 'Invalid decision' }, { status: 400 });
    if (status === 'APPROVED' && material.source === 'R2') {
      try {
        if (!await verifyMaterialUpload(material.storageKey!, material.sizeBytes!))
          return NextResponse.json({ error: 'The uploaded PDF is missing or its size/type differs' }, { status: 400 });
      } catch { return NextResponse.json({ error: 'Upload the PDF before approving it' }, { status: 400 }); }
    }
    if (status === 'REJECTED' && material.storageKey) await deleteMaterialObject(material.storageKey);
    const updated = await db.$transaction(async tx => {
      const changed = await tx.courseMaterial.updateMany({ where: { id: material.id, status: 'PENDING' },
        data: { status, reviewerId: scope.userId, reviewedAt: new Date() } });
      if (!changed.count) return null;
      if (status === 'APPROVED') {
        const enrollments = await tx.enrollment.findMany({
          where: {
            offeringId: material.offeringId,
            status: 'ACTIVE',
            student: { schoolEmailVerifiedAt: { not: null }, phoneVerifiedAt: { not: null } },
          },
          select: { studentId: true },
        });
        if (enrollments.length) await tx.notification.createMany({ data: enrollments.map(e => ({
          userId: e.studentId, title: 'New course resource', message: material.title,
          referenceId: material.id, referenceType: 'MATERIAL',
        })) });
      }
      return tx.courseMaterial.findUnique({ where: { id: material.id } });
    });
    if (!updated) return NextResponse.json({ error: 'Already reviewed' }, { status: 409 });
    return NextResponse.json({ data: updated });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Failed to review resource', error);
    return NextResponse.json({ error: 'Could not review resource' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const header = request.headers.get('x-user-scope');
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(header);
    const material = await db.courseMaterial.findUnique({ where: { id: (await params).id } });
    if (!material || !(await canViewOffering(scope, material.offeringId)))
      return NextResponse.json({ error: 'Resource unavailable' }, { status: 404 });
    if (material.uploaderId !== scope.userId && !(await canManageOffering(scope, material.offeringId)))
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    if (material.uploaderId === scope.userId && material.status === 'APPROVED' && !(await canManageOffering(scope, material.offeringId)))
      return NextResponse.json({ error: 'Ask your representative to remove a published resource' }, { status: 403 });
    if (material.storageKey) await deleteMaterialObject(material.storageKey);
    await db.$transaction([
      db.notification.deleteMany({ where: { referenceType: 'MATERIAL', referenceId: material.id } }),
      db.courseMaterial.delete({ where: { id: material.id } }),
    ]);
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Failed to delete resource', error);
    return NextResponse.json({ error: 'Could not delete resource' }, { status: 500 });
  }
}
