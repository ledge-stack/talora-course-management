import { NextRequest, NextResponse } from 'next/server';
import { getAcademicActor, isInstitutionAdmin, respondAcademicError } from '@/lib/academic-planning';
import { logApiError } from '@/lib/api-logging';
import {
  applyCocisCatalogProvisioning,
  previewCocisCatalogProvisioning,
} from '@/lib/cocis-catalog-provisioning';
import { rateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) {
      return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    }
    if (!isInstitutionAdmin(current.roles)) {
      return NextResponse.json({ error: 'Institution administrator access required.' }, { status: 403 });
    }

    const data = await previewCocisCatalogProvisioning(current.actor.institutionId);
    return NextResponse.json({ data }, { status: 200 });
  } catch (error) {
    return respondAcademicError(error, request, 'COCIS_CATALOG_PREVIEW');
  }
}

export async function POST(request: NextRequest) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) {
      return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    }
    if (!isInstitutionAdmin(current.roles)) {
      return NextResponse.json({ error: 'Institution administrator access required.' }, { status: 403 });
    }

    const limitResult = await rateLimit(`cocis-catalog-provision:${current.actor.id}`, 5, 15 * 60 * 1000);
    if (!limitResult.success) {
      return NextResponse.json(
        { error: 'Too many catalog provisioning requests. Please wait before trying again.' },
        { status: 429 },
      );
    }

    let markSemester2Current = false;
    const rawBody = await request.text();
    if (rawBody.trim().length > 0) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
      }
      if (parsed && typeof parsed === 'object' && 'markSemester2Current' in parsed) {
        if (typeof (parsed as { markSemester2Current?: unknown }).markSemester2Current !== 'boolean') {
          return NextResponse.json({ error: 'markSemester2Current must be a boolean.' }, { status: 400 });
        }
        markSemester2Current = (parsed as { markSemester2Current: boolean }).markSemester2Current;
      }
    }

    const result = await applyCocisCatalogProvisioning(current.actor.institutionId, current.actor.id, {
      markSemester2Current,
    });
    return NextResponse.json({ data: result }, { status: 200 });
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error ? (error as { code?: unknown }).code : null;
    if (code === 'P2024' || code === 'P2028') {
      logApiError('Academic planning catalog provisioning timed out', error, {
        request,
        module: 'AcademicPlanning',
        action: 'COCIS_CATALOG_APPLY',
      });
      return NextResponse.json(
        { error: 'Database connection or transaction timed out while provisioning the catalog. Please retry.' },
        { status: 503 },
      );
    }
    return respondAcademicError(error, request, 'COCIS_CATALOG_APPLY');
  }
}
