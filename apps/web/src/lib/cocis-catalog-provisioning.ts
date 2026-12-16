import { db } from '@talora/database';
import { offeringCreationKey, offeringGenerationKey } from '@talora/domain/academic-planning';
import {
  MAK_2026_2027_CALENDAR,
  MAK_COCIS_PROGRAMS,
  MAK_COCIS_SOURCE_URL,
  MAK_COCIS_VERIFIED_DATE,
  buildCocisActiveCohorts,
  collectSemester2OfferingSpecs,
  collectUniqueCocisCourseUnits,
  type CocisCurriculumStatus,
  type CocisSchoolCode,
} from '@talora/domain/cocis-catalog';

export interface CocisProgramPreview {
  code: string;
  name: string;
  school: CocisSchoolCode;
  durationYears: number;
  curriculumStatus: CocisCurriculumStatus;
  pendingReason: string | null;
  semester2UnitCount: number;
  exists: boolean;
}

export interface CocisCatalogPreview {
  sourceUrl: string;
  verifiedDate: string;
  calendar: {
    academicYearName: string;
    startYear: number;
    endYear: number;
    semester2Name: string;
    semester2StartDate: string;
    semester2EndDate: string;
  };
  counts: {
    programsTotal: number;
    programsToCreate: number;
    programsExisting: number;
    courseUnitsTotal: number;
    courseUnitsToCreate: number;
    courseUnitsExisting: number;
    cohortsTotal: number;
    cohortsToCreate: number;
    cohortsExisting: number;
    classCohortsTotal: number;
    classCohortsToCreate: number;
    classCohortsExisting: number;
    semester2OfferingsTotal: number;
    semester2OfferingsToCreate: number;
    semester2OfferingsExisting: number;
  };
  programs: CocisProgramPreview[];
}

export interface CocisProvisionResult {
  academicYearName: string;
  semester2TermName: string;
  markSemester2Current: boolean;
  created: {
    programs: number;
    courseUnits: number;
    curriculumVersions: number;
    cohorts: number;
    classCohorts: number;
    semester2Offerings: number;
  };
  alreadyExisting: {
    programs: number;
    courseUnits: number;
    cohorts: number;
    classCohorts: number;
    semester2Offerings: number;
  };
  pendingPrograms: Array<{
    code: string;
    name: string;
    school: CocisSchoolCode;
    reason: string;
  }>;
}

export async function previewCocisCatalogProvisioning(institutionId: string): Promise<CocisCatalogPreview> {
  const uniqueUnits = collectUniqueCocisCourseUnits();
  const activeCohorts = buildCocisActiveCohorts(MAK_2026_2027_CALENDAR.startYear);
  const sem2Specs = collectSemester2OfferingSpecs(MAK_2026_2027_CALENDAR.startYear);
  const sem2Calendar = MAK_2026_2027_CALENDAR.terms[1];

  const [existingPrograms, existingUnits, existingAcademicYear] = await Promise.all([
    db.academicProgram.findMany({
      where: { institutionId },
      select: { id: true, code: true },
    }),
    db.courseUnit.findMany({
      where: { institutionId },
      select: { id: true, code: true },
    }),
    db.academicYear.findFirst({
      where: { institutionId, startYear: MAK_2026_2027_CALENDAR.startYear },
      select: {
        id: true,
        terms: { select: { id: true, semesterNumber: true } },
      },
    }),
  ]);

  const programByCode = new Map(existingPrograms.map((p) => [p.code, p]));
  const unitByCode = new Map(existingUnits.map((u) => [u.code, u]));

  const existingCohorts = existingPrograms.length
    ? await db.cohort.findMany({
        where: { programId: { in: existingPrograms.map((p) => p.id) } },
        select: { id: true, programId: true, intakeYear: true },
      })
    : [];

  const cohortIdByKey = new Map(
    existingCohorts.map((c) => [`${c.programId}:${c.intakeYear}`, c.id]),
  );

  const existingClasses = existingAcademicYear
    ? await db.classCohort.findMany({
        where: { institutionId, academicYearId: existingAcademicYear.id },
        select: { id: true, cohortId: true },
      })
    : [];
  const classIdByCohortId = new Map(
    existingClasses.filter((c) => c.cohortId).map((c) => [c.cohortId!, c.id]),
  );

  const sem2Term = existingAcademicYear?.terms.find((t) => t.semesterNumber === 2) ?? null;
  const existingOfferings = sem2Term
    ? await db.courseOffering.findMany({
        where: { termId: sem2Term.id },
        select: { unitId: true, classId: true },
      })
    : [];
  const existingOfferingKeySet = new Set(existingOfferings.map((o) => `${o.unitId}:${o.classId}`));

  const programsExisting = MAK_COCIS_PROGRAMS.filter((p) => programByCode.has(p.code)).length;
  const courseUnitsExisting = uniqueUnits.filter((u) => unitByCode.has(u.code)).length;

  let cohortsExisting = 0;
  let classCohortsExisting = 0;
  for (const cohort of activeCohorts) {
    const existingProgram = programByCode.get(cohort.programCode);
    if (!existingProgram) continue;
    const cohortId = cohortIdByKey.get(`${existingProgram.id}:${cohort.intakeYear}`);
    if (!cohortId) continue;
    cohortsExisting += 1;
    if (classIdByCohortId.has(cohortId)) {
      classCohortsExisting += 1;
    }
  }

  let semester2OfferingsExisting = 0;
  for (const spec of sem2Specs) {
    const existingProgram = programByCode.get(spec.programCode);
    const existingUnit = unitByCode.get(spec.unitCode);
    if (!existingProgram || !existingUnit) continue;
    const cohortId = cohortIdByKey.get(`${existingProgram.id}:${spec.intakeYear}`);
    if (!cohortId) continue;
    const classId = classIdByCohortId.get(cohortId);
    if (!classId) continue;
    if (existingOfferingKeySet.has(`${existingUnit.id}:${classId}`)) {
      semester2OfferingsExisting += 1;
    }
  }

  return {
    sourceUrl: MAK_COCIS_SOURCE_URL,
    verifiedDate: MAK_COCIS_VERIFIED_DATE,
    calendar: {
      academicYearName: MAK_2026_2027_CALENDAR.academicYearName,
      startYear: MAK_2026_2027_CALENDAR.startYear,
      endYear: MAK_2026_2027_CALENDAR.endYear,
      semester2Name: sem2Calendar.name,
      semester2StartDate: sem2Calendar.startDate,
      semester2EndDate: sem2Calendar.endDate,
    },
    counts: {
      programsTotal: MAK_COCIS_PROGRAMS.length,
      programsToCreate: MAK_COCIS_PROGRAMS.length - programsExisting,
      programsExisting,
      courseUnitsTotal: uniqueUnits.length,
      courseUnitsToCreate: uniqueUnits.length - courseUnitsExisting,
      courseUnitsExisting,
      cohortsTotal: activeCohorts.length,
      cohortsToCreate: activeCohorts.length - cohortsExisting,
      cohortsExisting,
      classCohortsTotal: activeCohorts.length,
      classCohortsToCreate: activeCohorts.length - classCohortsExisting,
      classCohortsExisting,
      semester2OfferingsTotal: sem2Specs.length,
      semester2OfferingsToCreate: sem2Specs.length - semester2OfferingsExisting,
      semester2OfferingsExisting,
    },
    programs: MAK_COCIS_PROGRAMS.map((program) => ({
      code: program.code,
      name: program.name,
      school: program.school,
      durationYears: program.durationYears,
      curriculumStatus: program.curriculumStatus,
      pendingReason: program.pendingReason ?? null,
      semester2UnitCount: program.entries.filter((e) => e.semesterNumber === 2).length,
      exists: programByCode.has(program.code),
    })),
  };
}

export async function applyCocisCatalogProvisioning(
  institutionId: string,
  actorId: string | null,
  options: { markSemester2Current?: boolean } = {},
): Promise<CocisProvisionResult> {
  const uniqueUnits = collectUniqueCocisCourseUnits();
  const activeCohorts = buildCocisActiveCohorts(MAK_2026_2027_CALENDAR.startYear);
  const sem2Specs = collectSemester2OfferingSpecs(MAK_2026_2027_CALENDAR.startYear);
  const markSemester2Current = Boolean(options.markSemester2Current);

  return db.$transaction(
    async (tx) => {
      let programsCreated = 0;
      let programsExisting = 0;
      const programByCode = new Map<string, { id: string }>();

      for (const prog of MAK_COCIS_PROGRAMS) {
        const existing = await tx.academicProgram.findUnique({
          where: { institutionId_code: { institutionId, code: prog.code } },
          select: { id: true },
        });
        if (existing) {
          programByCode.set(prog.code, existing);
          programsExisting += 1;
        } else {
          const created = await tx.academicProgram.create({
            data: {
              institutionId,
              code: prog.code,
              name: prog.name,
              durationYears: prog.durationYears,
              acceptsNewIntake: true,
              isActive: true,
            },
            select: { id: true },
          });
          programByCode.set(prog.code, created);
          programsCreated += 1;
        }
      }

      let unitsCreated = 0;
      let unitsExisting = 0;
      const unitByCode = new Map<string, { id: string }>();

      for (const unit of uniqueUnits) {
        const existing = await tx.courseUnit.findUnique({
          where: { institutionId_code: { institutionId, code: unit.code } },
          select: { id: true },
        });
        if (existing) {
          unitByCode.set(unit.code, existing);
          unitsExisting += 1;
        } else {
          const created = await tx.courseUnit.create({
            data: {
              institutionId,
              code: unit.code,
              title: unit.title,
            },
            select: { id: true },
          });
          unitByCode.set(unit.code, created);
          unitsCreated += 1;
        }
      }

      let curriculumVersionsCreated = 0;
      for (const prog of MAK_COCIS_PROGRAMS) {
        const programRecord = programByCode.get(prog.code);
        if (!programRecord) continue;

        const plan = await tx.curriculumPlan.upsert({
          where: { programId: programRecord.id },
          update: {},
          create: {
            institutionId,
            programId: programRecord.id,
            name: prog.planName,
          },
          select: { id: true },
        });

        if (prog.curriculumStatus !== 'VERIFIED_OFFICIAL' || prog.entries.length === 0) {
          continue;
        }

        const existingVersions = await tx.curriculumPlanVersion.count({
          where: { planId: plan.id },
        });

        if (existingVersions === 0) {
          const version = await tx.curriculumPlanVersion.create({
            data: {
              planId: plan.id,
              version: 1,
              effectiveFromYear: MAK_2026_2027_CALENDAR.startYear,
              createdById: actorId,
            },
            select: { id: true },
          });

          await tx.curriculumPlanEntry.createMany({
            data: prog.entries.map((entry) => ({
              planVersionId: version.id,
              courseUnitId: unitByCode.get(entry.code)!.id,
              studyYear: entry.studyYear,
              semesterNumber: entry.semesterNumber,
              minGroupSize: 5,
              maxGroupSize: 10,
            })),
            skipDuplicates: true,
          });
          curriculumVersionsCreated += 1;
        }
      }

      if (markSemester2Current) {
        await tx.academicYear.updateMany({
          where: { institutionId, startYear: { not: MAK_2026_2027_CALENDAR.startYear } },
          data: { isCurrent: false },
        });
        await tx.academicTerm.updateMany({
          where: { institutionId },
          data: { isCurrent: false },
        });
      }

      const academicYear = await tx.academicYear.upsert({
        where: {
          institutionId_startYear: {
            institutionId,
            startYear: MAK_2026_2027_CALENDAR.startYear,
          },
        },
        update: markSemester2Current ? { isCurrent: true } : {},
        create: {
          institutionId,
          name: MAK_2026_2027_CALENDAR.academicYearName,
          startYear: MAK_2026_2027_CALENDAR.startYear,
          endYear: MAK_2026_2027_CALENDAR.endYear,
          startDate: new Date(MAK_2026_2027_CALENDAR.startDate),
          endDate: new Date(MAK_2026_2027_CALENDAR.endDate),
          isCurrent: markSemester2Current,
        },
        select: { id: true, name: true },
      });

      const sem1Spec = MAK_2026_2027_CALENDAR.terms[0];
      const sem2Spec = MAK_2026_2027_CALENDAR.terms[1];

      await tx.academicTerm.upsert({
        where: {
          academicYearId_semesterNumber: {
            academicYearId: academicYear.id,
            semesterNumber: 1,
          },
        },
        update: {},
        create: {
          institutionId,
          academicYearId: academicYear.id,
          semesterNumber: 1,
          name: sem1Spec.name,
          startDate: new Date(sem1Spec.startDate),
          endDate: new Date(sem1Spec.endDate),
          isCurrent: false,
        },
        select: { id: true },
      });

      const semester2Term = await tx.academicTerm.upsert({
        where: {
          academicYearId_semesterNumber: {
            academicYearId: academicYear.id,
            semesterNumber: 2,
          },
        },
        update: markSemester2Current ? { isCurrent: true } : {},
        create: {
          institutionId,
          academicYearId: academicYear.id,
          semesterNumber: 2,
          name: sem2Spec.name,
          startDate: new Date(sem2Spec.startDate),
          endDate: new Date(sem2Spec.endDate),
          isCurrent: markSemester2Current,
        },
        select: { id: true, name: true },
      });

      let cohortsCreated = 0;
      let cohortsExisting = 0;
      let classCohortsCreated = 0;
      let classCohortsExisting = 0;

      const cohortByKey = new Map<string, { id: string }>();
      const classByCohortKey = new Map<string, { id: string }>();

      for (const spec of activeCohorts) {
        const programRecord = programByCode.get(spec.programCode)!;
        const cohortKey = `${spec.programCode}:${spec.intakeYear}`;

        let cohort = await tx.cohort.findUnique({
          where: { programId_intakeYear: { programId: programRecord.id, intakeYear: spec.intakeYear } },
          select: { id: true },
        });
        if (cohort) {
          cohortsExisting += 1;
        } else {
          cohort = await tx.cohort.create({
            data: {
              programId: programRecord.id,
              name: spec.cohortName,
              intakeYear: spec.intakeYear,
              durationYears: spec.durationYears,
              isActive: true,
            },
            select: { id: true },
          });
          cohortsCreated += 1;
        }
        cohortByKey.set(cohortKey, cohort);

        let classCohort = await tx.classCohort.findUnique({
          where: { cohortId_academicYearId: { cohortId: cohort.id, academicYearId: academicYear.id } },
          select: { id: true },
        });
        if (classCohort) {
          classCohortsExisting += 1;
        } else {
          classCohort = await tx.classCohort.create({
            data: {
              name: spec.classCohortName,
              year: spec.intakeYear,
              institutionId,
              cohortId: cohort.id,
              academicYearId: academicYear.id,
              studyYear: spec.studyYear,
            },
            select: { id: true },
          });
          classCohortsCreated += 1;
        }
        classByCohortKey.set(cohortKey, classCohort);
      }

      let semester2OfferingsCreated = 0;
      let semester2OfferingsExisting = 0;

      for (const spec of sem2Specs) {
        const cohortKey = `${spec.programCode}:${spec.intakeYear}`;
        const cohort = cohortByKey.get(cohortKey)!;
        const classCohort = classByCohortKey.get(cohortKey)!;
        const unitRecord = unitByCode.get(spec.unitCode)!;

        const existingOffer = await tx.courseOffering.findFirst({
          where: {
            unitId: unitRecord.id,
            termId: semester2Term.id,
            classId: classCohort.id,
          },
          select: { id: true },
        });

        if (existingOffer) {
          semester2OfferingsExisting += 1;
          continue;
        }

        const creationKey = offeringCreationKey(unitRecord.id, semester2Term.id, classCohort.id);
        const generationKey = offeringGenerationKey(
          academicYear.id,
          cohort.id,
          unitRecord.id,
          semester2Term.id,
        );

        await tx.courseOffering.upsert({
          where: { creationKey },
          update: {},
          create: {
            unitId: unitRecord.id,
            termId: semester2Term.id,
            classId: classCohort.id,
            minGroupSize: 5,
            maxGroupSize: 10,
            studyYear: spec.studyYear,
            creationKey,
            generationKey,
          },
          select: { id: true },
        });
        semester2OfferingsCreated += 1;
      }

      if (actorId && tx.auditLog?.create) {
        await tx.auditLog.create({
          data: {
            userId: actorId,
            action: 'COCIS_CATALOG_PROVISIONED',
            details: JSON.stringify({
              academicYearId: academicYear.id,
              semester2TermId: semester2Term.id,
              markSemester2Current,
              programsCreated,
              unitsCreated,
              cohortsCreated,
              classCohortsCreated,
              semester2OfferingsCreated,
            }),
          },
        });
      }

      const pendingPrograms = MAK_COCIS_PROGRAMS.filter(
        (p) => p.curriculumStatus === 'PENDING_OFFICIAL_UNITS',
      ).map((p) => ({
        code: p.code,
        name: p.name,
        school: p.school,
        reason: p.pendingReason ?? '',
      }));

      return {
        academicYearName: academicYear.name,
        semester2TermName: semester2Term.name,
        markSemester2Current,
        created: {
          programs: programsCreated,
          courseUnits: unitsCreated,
          curriculumVersions: curriculumVersionsCreated,
          cohorts: cohortsCreated,
          classCohorts: classCohortsCreated,
          semester2Offerings: semester2OfferingsCreated,
        },
        alreadyExisting: {
          programs: programsExisting,
          courseUnits: unitsExisting,
          cohorts: cohortsExisting,
          classCohorts: classCohortsExisting,
          semester2Offerings: semester2OfferingsExisting,
        },
        pendingPrograms,
      };
    },
    { timeout: 30_000 },
  );
}
