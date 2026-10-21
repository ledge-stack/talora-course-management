import { db } from '@talora/database';
import { validateCurriculumEntries } from '@talora/domain/academic-planning';
import { getAcademicActor, isInstitutionAdmin, respondAcademicError } from '@/lib/academic-planning';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const current = await getAcademicActor(request);
    if (!('actor' in current)) return NextResponse.json({ error: current.response.error }, { status: current.response.status });
    if (!isInstitutionAdmin(current.roles)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const { id } = await params;
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== 'object') return NextResponse.json({ error: 'Invalid decision.' }, { status: 400 });
    const body = raw as Record<string, unknown>;
    const decision = body.decision;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!['ACCEPT', 'REJECT'].includes(String(decision)) || reason.length < 3 || reason.length > 500) {
      return NextResponse.json({ error: 'Choose accept or reject and provide a decision note from 3 to 500 characters.' }, { status: 400 });
    }
    const result = await db.$transaction(async tx => {
      const suggestion = await tx.curriculumSuggestion.findFirst({
        where: { id, institutionId: current.actor.institutionId, status: 'PENDING' },
        include: { program: { include: { cohorts: { select: { durationYears: true } } } }, plan: { include: { versions: { orderBy: { version: 'desc' }, take: 1, include: { entries: true } } } } },
      });
      if (!suggestion) return null;
      if (decision === 'ACCEPT') {
        const latest = suggestion.plan.versions[0];
        if (!latest) throw new Error('CURRICULUM_VERSION_MISSING');
        const entries = latest.entries.map(entry => ({ courseUnitId: entry.courseUnitId, studyYear: entry.studyYear, semesterNumber: entry.semesterNumber, minGroupSize: entry.minGroupSize, maxGroupSize: entry.maxGroupSize, enrollmentRequiresApproval: entry.enrollmentRequiresApproval }));
        let updated = [...entries];
        if (suggestion.action === 'REMOVE') {
          const beforeCount = updated.length;
          updated = updated.filter(entry => !(entry.studyYear === suggestion.studyYear && entry.semesterNumber === suggestion.semesterNumber && entry.courseUnitId === suggestion.courseUnitId));
          if (beforeCount === updated.length) throw new Error('CURRICULUM_SUGGESTION_INVALID');
        } else if (suggestion.action === 'MOVE' && suggestion.courseUnitId) {
          const beforeCount = updated.length;
          updated = updated.filter(entry => !(entry.studyYear === suggestion.studyYear && entry.courseUnitId === suggestion.courseUnitId));
          if (beforeCount === updated.length) throw new Error('CURRICULUM_SUGGESTION_INVALID');
          updated.push({ courseUnitId: suggestion.courseUnitId, studyYear: suggestion.studyYear, semesterNumber: suggestion.semesterNumber, minGroupSize: 5, maxGroupSize: 10, enrollmentRequiresApproval: null });
        } else if (suggestion.action === 'ADD' && suggestion.courseUnitId) {
          updated.push({ courseUnitId: suggestion.courseUnitId, studyYear: suggestion.studyYear, semesterNumber: suggestion.semesterNumber, minGroupSize: 5, maxGroupSize: 10, enrollmentRequiresApproval: null });
        }
        const curriculumDurationYears = Math.max(suggestion.program.durationYears, ...suggestion.program.cohorts.map(cohort => cohort.durationYears));
        const errors = validateCurriculumEntries(updated, curriculumDurationYears, [1, 2, 3, 4]);
        if (errors.length) throw new Error('CURRICULUM_SUGGESTION_INVALID');
        const latestYear = await tx.academicYear.findFirst({ where: { institutionId: current.actor.institutionId }, orderBy: { startYear: 'desc' }, select: { startYear: true } });
        const effectiveFromYear = latestYear ? latestYear.startYear + 1 : new Date().getUTCFullYear();
        await tx.curriculumPlanVersion.create({
          data: {
            planId: suggestion.planId,
            version: latest.version + 1,
            effectiveFromYear,
            createdById: current.actor.id,
            entries: { create: updated },
          },
        });
      }
      const updatedSuggestion = await tx.curriculumSuggestion.updateMany({
        where: { id, institutionId: current.actor.institutionId, status: 'PENDING' },
        data: { status: decision === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED', decisionReason: reason, decidedById: current.actor.id, decidedAt: new Date() },
      });
      if (updatedSuggestion.count !== 1) return null;
      await tx.auditLog.create({ data: { userId: current.actor.id, action: `CURRICULUM_SUGGESTION_${decision}`, details: JSON.stringify({ suggestionId: id }) } });
      return { status: decision === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED' };
    });
    if (!result) return NextResponse.json({ error: 'Pending suggestion not found or already reviewed.' }, { status: 404 });
    return NextResponse.json({ data: result });
  } catch (error) {
    if (error instanceof Error && error.message === 'CURRICULUM_SUGGESTION_INVALID') return NextResponse.json({ error: 'This suggestion would create an invalid curriculum plan.' }, { status: 409 });
    if ((error as { code?: string })?.code === 'P2002') return NextResponse.json({ error: 'A curriculum plan update was saved concurrently. Reload and review the plan.' }, { status: 409 });
    return respondAcademicError(error);
  }
}
