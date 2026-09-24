import { canManageOffering, canViewOffering, loadCurrentScope, UnauthorizedError } from '@/lib/authorization';
import { isMaterialStorageReady, MATERIAL_STORAGE_BUDGET, MAX_MATERIAL_SIZE, signMaterialUpload } from '@/lib/material-storage';
import { validMaterialLink, validMaterialMetadata } from '@/lib/material-validation';
import { db } from '@talora/database';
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
    const currentOffering = await db.courseOffering.findUnique({ where: { id: offeringId }, select: { unitId: true, term: { select: { institutionId: true } } } });
    if (!currentOffering) return NextResponse.json({ error: 'Course not found' }, { status: 404 });
    const materials = await db.courseMaterial.findMany({
      where: { OR: [
        { offeringId, ...(canManage ? { status: { not: 'REJECTED' } } : { OR: [{ status: 'APPROVED' }, { uploaderId: scope.userId, status: 'PENDING' }] }) },
        { category: 'PAST_PAPER', status: 'APPROVED', offering: {
          unitId: currentOffering.unitId, term: { institutionId: currentOffering.term.institutionId },
        } },
      ] },
      select: { id: true, title: true, description: true, category: true, paperYear: true,
        sizeBytes: true, source: true, status: true, uploaderId: true, createdAt: true,
        uploader: { select: { fullName: true } } },
      orderBy: [{ status: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
    return NextResponse.json({ data: materials, canManage, storageReady: isMaterialStorageReady() });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Failed to list materials', error);
    return NextResponse.json({ error: 'Could not load materials' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const header = request.headers.get('x-user-scope');
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const scope = await loadCurrentScope(header);
    const input = await request.json();
    if (typeof input.offeringId !== 'string' || !(await canViewOffering(scope, input.offeringId)))
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const meta = validMaterialMetadata(input);
    if (!meta) return NextResponse.json({ error: 'Check the title, category, and exam year' }, { status: 400 });

    if (input.source === 'LINK') {
      const url = validMaterialLink(input.url);
      if (!url) return NextResponse.json({ error: 'Use a valid HTTPS resource link' }, { status: 400 });
      const material = await db.courseMaterial.create({
        data: { ...meta, source: 'LINK', url, offeringId: input.offeringId, uploaderId: scope.userId },
      });
      return NextResponse.json({ data: material }, { status: 201 });
    }
    if (input.source !== 'R2') return NextResponse.json({ error: 'Choose a link or PDF' }, { status: 400 });
    if (!isMaterialStorageReady()) return NextResponse.json({ error: 'PDF uploads are not configured yet. Suggest a link instead.' }, { status: 503 });
    const size = Number(input.sizeBytes);
    if (!Number.isInteger(size) || size < 1 || size > MAX_MATERIAL_SIZE)
      return NextResponse.json({ error: 'PDFs must be 10 MB or smaller' }, { status: 400 });
    if (input.mimeType !== 'application/pdf') return NextResponse.json({ error: 'Only PDFs are supported' }, { status: 400 });
    const usage = await db.courseMaterial.aggregate({ where: { source: 'R2' }, _sum: { sizeBytes: true } });
    if ((usage._sum.sizeBytes ?? 0) + size > MATERIAL_STORAGE_BUDGET)
      return NextResponse.json({ error: 'The materials storage budget is full' }, { status: 413 });

    const storageKey = `materials/${input.offeringId}/${randomUUID()}.pdf`;
    const uploadUrl = await signMaterialUpload(storageKey);
    const material = await db.courseMaterial.create({
      data: { ...meta, source: 'R2', storageKey, sizeBytes: size, offeringId: input.offeringId, uploaderId: scope.userId },
    });
    return NextResponse.json({ data: material, uploadUrl }, { status: 201 });
  } catch (error) {
    if (error instanceof UnauthorizedError) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    console.error('Failed to create material', error);
    return NextResponse.json({ error: 'Could not save resource' }, { status: 500 });
  }
}
