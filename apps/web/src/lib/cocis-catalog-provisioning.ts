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
        select: { id: true, programId: true, intakeYear: true, stream: true },
      })
    : [];

  const cohortIdByKey = new Map(
    existingCohorts.map((c) => [`${c.programId}:${c.intakeYear}:${c.stream}`, c.id]),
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
    const cohortId = cohortIdByKey.get(`${existingProgram.id}:${cohort.intakeYear}:${cohort.stream}`);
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
    const cohortId = cohortIdByKey.get(`${existingProgram.id}:${spec.intakeYear}:${spec.stream}`);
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
      const existingPrograms = await tx.academicProgram.findMany({
        where: { institutionId, code: { in: MAK_COCIS_PROGRAMS.map((p) => p.code) } },
        select: { id: true, code: true, defaultStreams: true },
      });
      const programByCode = new Map(existingPrograms.map((p) => [p.code, { id: p.id }]));
      const missingPrograms = MAK_COCIS_PROGRAMS.filter((p) => !programByCode.has(p.code));
      let programsCreated = 0;

      for (const existingProg of existingPrograms) {
        if (!existingProg.defaultStreams?.length) {
          const spec = MAK_COCIS_PROGRAMS.find((p) => p.code === existingProg.code);
          if (spec && spec.defaultStreams.length > 0 && tx.academicProgram.updateMany) {
            await tx.academicProgram.updateMany({
              where: { id: existingProg.id, defaultStreams: { equals: [] } },
              data: { defaultStreams: [...spec.defaultStreams] },
            });
          }
        }
      }

      if (missingPrograms.length > 0) {
        const res = await tx.academicProgram.createMany({
          data: missingPrograms.map((prog) => ({
            institutionId,
            code: prog.code,
            name: prog.name,
            durationYears: prog.durationYears,
            defaultStreams: [...prog.defaultStreams],
            acceptsNewIntake: true,
            isActive: true,
          })),
          skipDuplicates: true,
        });
        programsCreated = res.count;
        const createdPrograms = await tx.academicProgram.findMany({
          where: { institutionId, code: { in: missingPrograms.map((p) => p.code) } },
          select: { id: true, code: true },
        });
        for (const p of createdPrograms) {
          programByCode.set(p.code, { id: p.id });
        }
      }
      const programsExisting = MAK_COCIS_PROGRAMS.length - programsCreated;

      const existingUnits = await tx.courseUnit.findMany({
        where: { institutionId, code: { in: uniqueUnits.map((u) => u.code) } },
        select: { id: true, code: true },
      });
      const unitByCode = new Map(existingUnits.map((u) => [u.code, { id: u.id }]));
      const missingUnits = uniqueUnits.filter((u) => !unitByCode.has(u.code));
      let unitsCreated = 0;

      if (missingUnits.length > 0) {
        const res = await tx.courseUnit.createMany({
          data: missingUnits.map((unit) => ({
            institutionId,
            code: unit.code,
            title: unit.title,
          })),
          skipDuplicates: true,
        });
        unitsCreated = res.count;
        const createdUnits = await tx.courseUnit.findMany({
          where: { institutionId, code: { in: missingUnits.map((u) => u.code) } },
          select: { id: true, code: true },
        });
        for (const u of createdUnits) {
          unitByCode.set(u.code, { id: u.id });
        }
      }
      const unitsExisting = uniqueUnits.length - unitsCreated;

      const planSeeds = MAK_COCIS_PROGRAMS.flatMap((prog) => {
        const programRecord = programByCode.get(prog.code);
        return programRecord
          ? [{ institutionId, programId: programRecord.id, name: prog.planName }]
          : [];
      });
      if (planSeeds.length > 0) {
        await tx.curriculumPlan.createMany({ data: planSeeds, skipDuplicates: true });
      }

      const programIds = Array.from(programByCode.values()).map((p) => p.id);
      const plans = programIds.length
        ? await tx.curriculumPlan.findMany({
            where: { programId: { in: programIds } },
            select: { id: true, programId: true, versions: { select: { id: true }, take: 1 } },
          })
        : [];
      const planByProgramId = new Map(plans.map((plan) => [plan.programId, plan]));

      let curriculumVersionsCreated = 0;
      const allNewEntries: Array<{
        planVersionId: string;
        courseUnitId: string;
        studyYear: number;
        semesterNumber: number;
        minGroupSize: number;
        maxGroupSize: number;
      }> = [];

      for (const prog of MAK_COCIS_PROGRAMS) {
        if (prog.curriculumStatus !== 'VERIFIED_OFFICIAL' || prog.entries.length === 0) {
          continue;
        }
        const programRecord = programByCode.get(prog.code);
        if (!programRecord) continue;
        const plan = planByProgramId.get(programRecord.id);
        if (!plan || plan.versions.length > 0) continue;

        const version = await tx.curriculumPlanVersion.create({
          data: {
            planId: plan.id,
            version: 1,
            effectiveFromYear: MAK_2026_2027_CALENDAR.startYear,
            createdById: actorId,
          },
          select: { id: true },
        });
        for (const entry of prog.entries) {
          allNewEntries.push({
            planVersionId: version.id,
            courseUnitId: unitByCode.get(entry.code)!.id,
            studyYear: entry.studyYear,
            semesterNumber: entry.semesterNumber,
            minGroupSize: 5,
            maxGroupSize: 10,
          });
        }
        curriculumVersionsCreated += 1;
      }

      if (allNewEntries.length > 0) {
        await tx.curriculumPlanEntry.createMany({
          data: allNewEntries,
          skipDuplicates: true,
        });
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

      const cohortByKey = new Map<string, { id: string }>();
      const existingCohorts = programIds.length
        ? await tx.cohort.findMany({
            where: { programId: { in: programIds } },
            select: { id: true, programId: true, intakeYear: true, stream: true },
          })
        : [];
      const cohortByProgramIntake = new Map(
        existingCohorts.map((c) => [`${c.programId}:${c.intakeYear}:${c.stream}`, { id: c.id }]),
      );

      const missingCohorts = activeCohorts.filter((spec) => {
        const programRecord = programByCode.get(spec.programCode)!;
        const found = cohortByProgramIntake.get(`${programRecord.id}:${spec.intakeYear}:${spec.stream}`);
        if (found) {
          cohortByKey.set(`${spec.programCode}:${spec.intakeYear}:${spec.stream}`, found);
          return false;
        }
        return true;
      });

      let cohortsCreated = 0;
      if (missingCohorts.length > 0) {
        const res = await tx.cohort.createMany({
          data: missingCohorts.map((spec) => ({
            programId: programByCode.get(spec.programCode)!.id,
            name: spec.cohortName,
            intakeYear: spec.intakeYear,
            stream: spec.stream,
            durationYears: spec.durationYears,
            isActive: true,
          })),
          skipDuplicates: true,
        });
        cohortsCreated = res.count;
        const reloadedCohorts = await tx.cohort.findMany({
          where: { programId: { in: programIds } },
          select: { id: true, programId: true, intakeYear: true, stream: true },
        });
        const reloadedMap = new Map(
          reloadedCohorts.map((c) => [`${c.programId}:${c.intakeYear}:${c.stream}`, { id: c.id }]),
        );
        for (const spec of missingCohorts) {
          const programRecord = programByCode.get(spec.programCode)!;
          const cohort = reloadedMap.get(`${programRecord.id}:${spec.intakeYear}:${spec.stream}`);
          if (cohort) cohortByKey.set(`${spec.programCode}:${spec.intakeYear}:${spec.stream}`, cohort);
        }
      }
      const cohortsExisting = activeCohorts.length - cohortsCreated;

      const allCohortIds = Array.from(cohortByKey.values()).map((c) => c.id);
      const existingClasses = allCohortIds.length
        ? await tx.classCohort.findMany({
            where: { academicYearId: academicYear.id, cohortId: { in: allCohortIds } },
            select: { id: true, cohortId: true },
          })
        : [];
      const classByCohortId = new Map(
        existingClasses.filter((c) => c.cohortId).map((c) => [c.cohortId!, { id: c.id }]),
      );
      const classByCohortKey = new Map<string, { id: string }>();

      const missingClassCohorts = activeCohorts.filter((spec) => {
        const cohort = cohortByKey.get(`${spec.programCode}:${spec.intakeYear}:${spec.stream}`);
        const found = cohort ? classByCohortId.get(cohort.id) : undefined;
        if (found) {
          classByCohortKey.set(`${spec.programCode}:${spec.intakeYear}:${spec.stream}`, found);
          return false;
        }
        return Boolean(cohort);
      });

      let classCohortsCreated = 0;
      if (missingClassCohorts.length > 0) {
        const res = await tx.classCohort.createMany({
          data: missingClassCohorts.map((spec) => ({
            name: spec.classCohortName,
            year: spec.intakeYear,
            institutionId,
            cohortId: cohortByKey.get(`${spec.programCode}:${spec.intakeYear}:${spec.stream}`)!.id,
            academicYearId: academicYear.id,
            studyYear: spec.studyYear,
          })),
          skipDuplicates: true,
        });
        classCohortsCreated = res.count;
        const reloadedClasses = await tx.classCohort.findMany({
          where: { academicYearId: academicYear.id, cohortId: { in: allCohortIds } },
          select: { id: true, cohortId: true },
        });
        const reloadedClassMap = new Map(
          reloadedClasses.filter((c) => c.cohortId).map((c) => [c.cohortId!, { id: c.id }]),
        );
        for (const spec of missingClassCohorts) {
          const cohort = cohortByKey.get(`${spec.programCode}:${spec.intakeYear}:${spec.stream}`)!;
          const classCohort = reloadedClassMap.get(cohort.id);
          if (classCohort) classByCohortKey.set(`${spec.programCode}:${spec.intakeYear}:${spec.stream}`, classCohort);
        }
      }
      const classCohortsExisting = activeCohorts.length - classCohortsCreated;

      const allClassIds = Array.from(new Set(Array.from(classByCohortKey.values()).map((c) => c.id)));
      const candidateOfferings = sem2Specs.map((spec) => {
        const cohortKey = `${spec.programCode}:${spec.intakeYear}:${spec.stream}`;
        const cohort = cohortByKey.get(cohortKey)!;
        const classCohort = classByCohortKey.get(cohortKey)!;
        const unitRecord = unitByCode.get(spec.unitCode)!;
        return {
          unitId: unitRecord.id,
          termId: semester2Term.id,
          classId: classCohort.id,
          minGroupSize: 5,
          maxGroupSize: 10,
          studyYear: spec.studyYear,
          creationKey: offeringCreationKey(unitRecord.id, semester2Term.id, classCohort.id),
          generationKey: offeringGenerationKey(
            academicYear.id,
            cohort.id,
            unitRecord.id,
            semester2Term.id,
          ),
        };
      });

      const existingOffers = allClassIds.length
        ? await tx.courseOffering.findMany({
            where: {
              OR: [
                { termId: semester2Term.id, classId: { in: allClassIds } },
                { creationKey: { in: candidateOfferings.map((o) => o.creationKey) } },
                { generationKey: { in: candidateOfferings.map((o) => o.generationKey) } },
              ],
            },
            select: { unitId: true, classId: true, creationKey: true, generationKey: true },
          })
        : [];
      const existingPairSet = new Set(existingOffers.map((o) => `${o.unitId}:${o.classId}`));
      const existingCreationKeys = new Set(
        existingOffers.map((o) => o.creationKey).filter((key): key is string => Boolean(key)),
      );
      const existingGenerationKeys = new Set(
        existingOffers.map((o) => o.generationKey).filter((key): key is string => Boolean(key)),
      );

      const missingOfferings = candidateOfferings.filter(
        (offer) =>
          !existingPairSet.has(`${offer.unitId}:${offer.classId}`) &&
          !existingCreationKeys.has(offer.creationKey) &&
          !existingGenerationKeys.has(offer.generationKey),
      );

      let semester2OfferingsCreated = 0;
      if (missingOfferings.length > 0) {
        const res = await tx.courseOffering.createMany({
          data: missingOfferings,
          skipDuplicates: true,
        });
        semester2OfferingsCreated = res.count;
      }
      const semester2OfferingsExisting = sem2Specs.length - semester2OfferingsCreated;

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
    { maxWait: 10_000, timeout: 45_000 },
  );
}
