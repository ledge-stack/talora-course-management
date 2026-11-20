import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import {
  getMaterialExtensionFromKey,
  isMaterialStorageReady,
  isValidMaterialStorageKey,
  MATERIAL_STORAGE_BUDGET,
  MaterialStorageUnavailableError,
  MAX_MATERIAL_SIZE,
  signMaterialUpload,
  UPLOAD_URL_TTL_SECONDS,
} from '@/lib/material-storage';
import { resolveMaterialFileType, validMaterialLink, validMaterialMetadata } from '@/lib/material-validation';
import { rateLimit } from '@/lib/rateLimit';
import { db } from '@talora/database';
import { logError } from '@talora/observability';
import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const header = request.headers.get('x-user-scope');
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(header);
    const offeringId = new URL(request.url).searchParams.get('offeringId');
    if (!offeringId) return NextResponse.json({ error: 'Choose a course first' }, { status: 400 });
    if (!(await canViewOffering(scope, offeringId))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const canManage = await canManageOffering(scope, offeringId);
    const currentOffering = await db.courseOffering.findUnique({
      where: { id: offeringId },
      select: { unitId: true, term: { select: { institutionId: true } } },
    });
    if (!currentOffering) return NextResponse.json({ error: 'Course not found' }, { status: 404 });
    const materials = await db.courseMaterial.findMany({
      where: {
        OR: [
          {
            offeringId,
            ...(canManage
              ? { status: { not: 'REJECTED' } }
              : { OR: [{ status: 'APPROVED' }, { uploaderId: scope.userId, status: 'PENDING' }] }),
          },
          {
            category: 'PAST_PAPER',
            status: 'APPROVED',
            offering: {
              unitId: currentOffering.unitId,
              term: { institutionId: currentOffering.term.institutionId },
            },
          },
        ],
      },
      select: {
        id: true,
        title: true,
        description: true,
        category: true,
        paperYear: true,
        sizeBytes: true,
        source: true,
        storageKey: true,
        status: true,
        uploaderId: true,
        createdAt: true,
        uploader: { select: { fullName: true } },
      },
      orderBy: [{ status: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
    const safeMaterials = materials.map(({ storageKey, ...rest }) => ({
      ...rest,
      fileExtension: rest.source === 'R2' ? getMaterialExtensionFromKey(storageKey) : null,
    }));
    return NextResponse.json(
      { data: safeMaterials, canManage, storageReady: isMaterialStorageReady() },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    logError('Failed to list materials', error, { module: 'Materials', action: 'LIST' });
    return NextResponse.json({ error: 'Could not load materials' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const header = request.headers.get('x-user-scope');
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(header);

    let rawInput: unknown;
    try {
      rawInput = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }
    if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
      return NextResponse.json({ error: 'Invalid request payload' }, { status: 400 });
    }
    const input = rawInput as Record<string, unknown>;

    if (typeof input.offeringId !== 'string' || !input.offeringId || !(await canViewOffering(scope, input.offeringId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const meta = validMaterialMetadata(input);
    if (!meta) return NextResponse.json({ error: 'Check the title, category, and exam year' }, { status: 400 });

    if (input.source === 'LINK') {
      const url = validMaterialLink(input.url);
      if (!url) return NextResponse.json({ error: 'Use a valid HTTPS resource link' }, { status: 400 });
      const material = await db.$transaction(async tx => {
        const created = await tx.courseMaterial.create({
          data: { ...meta, source: 'LINK', url, offeringId: input.offeringId as string, uploaderId: scope.userId },
        });
        await tx.auditLog.create({
          data: {
            userId: scope.userId,
            action: 'MATERIAL_LINK_SUBMITTED',
            details: JSON.stringify({
              materialId: created.id,
              offeringId: input.offeringId,
              category: meta.category,
            }),
          },
        });
        return created;
      });
      return NextResponse.json({ data: material }, { status: 201 });
    }

    if (input.source !== 'R2') return NextResponse.json({ error: 'Choose a link or supported file' }, { status: 400 });
    if (!isMaterialStorageReady()) {
      return NextResponse.json(
        { error: 'File uploads are not configured yet. Suggest a link instead.' },
        { status: 503 },
      );
    }

    const uploadLimit = await rateLimit(`material-upload:${scope.userId}`, 10, 60 * 60 * 1000);
    if (!uploadLimit.success) {
      return NextResponse.json(
        { error: 'Too many file upload requests. Please try again later.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(Math.max(1, Math.ceil((uploadLimit.reset - Date.now()) / 1000))),
          },
        },
      );
    }

    const fileSpec = resolveMaterialFileType({ fileName: input.fileName, mimeType: input.mimeType });
    if (!fileSpec) {
      return NextResponse.json(
        { error: 'Supported file types are PDF, Word (.doc/.docx), PowerPoint (.ppt/.pptx), and Markdown (.md).' },
        { status: 400 },
      );
    }

    const size = Number(input.sizeBytes);
    if (!Number.isInteger(size) || size < fileSpec.minSizeBytes || size > MAX_MATERIAL_SIZE) {
      return NextResponse.json(
        { error: `${fileSpec.label} files must be between ${fileSpec.minSizeBytes} bytes and 10 MB` },
        { status: 400 },
      );
    }
    const usage = await db.courseMaterial.aggregate({ where: { source: 'R2' }, _sum: { sizeBytes: true } });
    if ((usage._sum.sizeBytes ?? 0) + size > MATERIAL_STORAGE_BUDGET) {
      return NextResponse.json({ error: 'The materials storage budget is full' }, { status: 413 });
    }

    const storageKey = `materials/${input.offeringId}/${randomUUID()}.${fileSpec.extension}`;
    if (!isValidMaterialStorageKey(storageKey, input.offeringId)) {
      return NextResponse.json({ error: 'Invalid offering identifier for storage upload' }, { status: 400 });
    }
    const uploadUrl = await signMaterialUpload(storageKey, fileSpec.contentType);

    const material = await db.$transaction(async tx => {
      const created = await tx.courseMaterial.create({
        data: {
          ...meta,
          source: 'R2',
          storageKey,
          sizeBytes: size,
          offeringId: input.offeringId as string,
          uploaderId: scope.userId,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: scope.userId,
          action: 'MATERIAL_UPLOAD_INITIATED',
          details: JSON.stringify({
            materialId: created.id,
            offeringId: input.offeringId,
            category: meta.category,
            fileExtension: fileSpec.extension,
            sizeBytes: size,
          }),
        },
      });
      return created;
    });

    return NextResponse.json(
      {
        data: material,
        uploadUrl,
        contentType: fileSpec.contentType,
        fileExtension: fileSpec.extension,
        expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
      },
      {
        status: 201,
        headers: {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      },
    );
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (error instanceof MaterialStorageUnavailableError) {
      logError('Material storage unavailable during create', error, { module: 'Materials', action: 'CREATE' });
      return NextResponse.json({ code: 'STORAGE_UNAVAILABLE', error: error.message }, { status: 503 });
    }
    logError('Failed to create material', error, { module: 'Materials', action: 'CREATE' });
    return NextResponse.json({ error: 'Could not save resource' }, { status: 500 });
  }
}
