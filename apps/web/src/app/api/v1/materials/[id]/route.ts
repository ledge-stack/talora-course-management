import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { canReadPublishedMaterial } from '@/lib/material-access';
import {
  deleteMaterialObject,
  DOWNLOAD_URL_TTL_SECONDS,
  getMaterialExtensionFromKey,
  isValidMaterialStorageKey,
  MaterialStorageUnavailableError,
  signMaterialDownload,
  verifyMaterialUpload,
} from '@/lib/material-storage';
import { buildNotificationDedupeKey, recordInAppNotifications } from '@/lib/notifications';
import { db } from '@talora/database';
import { logError } from '@talora/observability';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const header = request.headers.get('x-user-scope');
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(header);
    const { id } = await params;

    const material = await db.courseMaterial.findUnique({ where: { id } });
    if (
      !material ||
      (!(material.status === 'APPROVED' && (await canReadPublishedMaterial(scope, material))) &&
        !(material.status === 'PENDING' && (await canManageOffering(scope, material.offeringId))))
    ) {
      return NextResponse.json({ error: 'Resource unavailable' }, { status: 404 });
    }

    if (material.source === 'LINK') {
      if (!material.url) return NextResponse.json({ error: 'Resource unavailable' }, { status: 404 });
      return NextResponse.json(
        { url: material.url },
        {
          headers: {
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        },
      );
    }

    if (!isValidMaterialStorageKey(material.storageKey, material.offeringId)) {
      return NextResponse.json({ error: 'Resource unavailable' }, { status: 404 });
    }

    const url = await signMaterialDownload(material.storageKey!, material.title);
    return NextResponse.json(
      {
        url,
        expiresInSeconds: DOWNLOAD_URL_TTL_SECONDS,
        fileExtension: getMaterialExtensionFromKey(material.storageKey),
      },
      {
        headers: {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      },
    );
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (error instanceof MaterialStorageUnavailableError) {
      logError('Material storage unavailable during download sign', error, { module: 'Materials', action: 'DOWNLOAD' });
      return NextResponse.json({ code: 'STORAGE_UNAVAILABLE', error: error.message }, { status: 503 });
    }
    logError('Failed to open resource', error, { module: 'Materials', action: 'DOWNLOAD' });
    return NextResponse.json({ error: 'Could not open resource' }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const header = request.headers.get('x-user-scope');
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(header);
    const { id } = await params;

    const material = await db.courseMaterial.findUnique({ where: { id } });
    if (!material || !(await canManageOffering(scope, material.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (material.status !== 'PENDING') return NextResponse.json({ error: 'Already reviewed' }, { status: 409 });

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }
    const status =
      rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
        ? (rawBody as { status?: unknown }).status
        : undefined;
    if (status !== 'APPROVED' && status !== 'REJECTED') {
      return NextResponse.json({ error: 'Invalid decision' }, { status: 400 });
    }

    if (material.source === 'R2') {
      if (!isValidMaterialStorageKey(material.storageKey, material.offeringId)) {
        return NextResponse.json({ error: 'Invalid stored file reference' }, { status: 400 });
      }
      if (status === 'APPROVED') {
        if (material.sizeBytes === null || !(await verifyMaterialUpload(material.storageKey!, material.sizeBytes))) {
          return NextResponse.json({ error: 'The uploaded file is missing or its size/type differs' }, { status: 400 });
        }
      } else if (status === 'REJECTED' && material.storageKey) {
        await deleteMaterialObject(material.storageKey);
      }
    }

    const updated = await db.$transaction(async tx => {
      const changed = await tx.courseMaterial.updateMany({
        where: { id: material.id, status: 'PENDING' },
        data: { status, reviewerId: scope.userId, reviewedAt: new Date() },
      });
      if (!changed.count) return null;

      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: status === 'APPROVED' ? 'MATERIAL_APPROVED' : 'MATERIAL_REJECTED',
          details: JSON.stringify({
            materialId: material.id,
            offeringId: material.offeringId,
            source: material.source,
            category: material.category,
          }),
        },
      });

      if (status === 'APPROVED') {
        const enrollments = await tx.enrollment.findMany({
          where: {
            offeringId: material.offeringId,
            status: 'ACTIVE',
            student: { schoolEmailVerifiedAt: { not: null }, phoneVerifiedAt: { not: null } },
          },
          select: { studentId: true },
        });
        if (enrollments.length) {
          await recordInAppNotifications(
            tx,
            enrollments.map(e => ({
              userId: e.studentId,
              title: 'New course resource',
              message: material.title,
              referenceId: material.id,
              referenceType: 'MATERIAL',
              dedupeKey: buildNotificationDedupeKey(['material', material.id, e.studentId]),
            })),
          );
        }
      }

      return tx.courseMaterial.findUnique({ where: { id: material.id } });
    });

    if (!updated) return NextResponse.json({ error: 'Already reviewed' }, { status: 409 });
    return NextResponse.json({ data: updated });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (error instanceof MaterialStorageUnavailableError) {
      logError('Material storage unavailable during review', error, { module: 'Materials', action: 'REVIEW' });
      return NextResponse.json({ code: 'STORAGE_UNAVAILABLE', error: error.message }, { status: 503 });
    }
    logError('Failed to review resource', error, { module: 'Materials', action: 'REVIEW' });
    return NextResponse.json({ error: 'Could not review resource' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const header = request.headers.get('x-user-scope');
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(header);
    const { id } = await params;

    const material = await db.courseMaterial.findUnique({ where: { id } });
    if (!material || !(await canViewOffering(scope, material.offeringId))) {
      return NextResponse.json({ error: 'Resource unavailable' }, { status: 404 });
    }
    const canManage = await canManageOffering(scope, material.offeringId);
    if (material.uploaderId !== scope.userId && !canManage) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (material.uploaderId === scope.userId && material.status === 'APPROVED' && !canManage) {
      return NextResponse.json(
        { error: 'Ask your representative to remove a published resource' },
        { status: 403 },
      );
    }

    if (material.storageKey && isValidMaterialStorageKey(material.storageKey, material.offeringId)) {
      await deleteMaterialObject(material.storageKey);
    }

    await db.$transaction(async tx => {
      await tx.notification.deleteMany({
        where: { referenceType: 'MATERIAL', referenceId: material.id },
      });
      await tx.courseMaterial.delete({ where: { id: material.id } });
      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'MATERIAL_DELETED',
          details: JSON.stringify({
            materialId: material.id,
            offeringId: material.offeringId,
            source: material.source,
            category: material.category,
          }),
        },
      });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (error instanceof MaterialStorageUnavailableError) {
      logError('Material storage unavailable during delete', error, { module: 'Materials', action: 'DELETE' });
      return NextResponse.json({ code: 'STORAGE_UNAVAILABLE', error: error.message }, { status: 503 });
    }
    logError('Failed to delete resource', error, { module: 'Materials', action: 'DELETE' });
    return NextResponse.json({ error: 'Could not delete resource' }, { status: 500 });
  }
}
