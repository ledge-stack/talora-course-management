'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { PrismaClient } = require('@prisma/client');
const { assertSafeOpsTarget, requireWriteConfirmation } = require('./ops-safety.cjs');

function loadTranspiledTsModule(filePath) {
  const source = fs.readFileSync(filePath, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: filePath,
  });
  const mod = { exports: {} };
  const wrapper = `(function(exports, require, module, __filename, __dirname) {\n${compiled.outputText}\n})`;
  const fn = vm.runInThisContext(wrapper, { filename: filePath });
  fn(mod.exports, require, mod, filePath, path.dirname(filePath));
  return mod.exports;
}

function parseArgs(argv = process.argv.slice(2)) {
  let apply = false;
  let confirm;
  let institutionCode;
  let markSem2Current = false;

  for (const arg of argv) {
    if (arg === '--apply') {
      apply = true;
    } else if (arg.startsWith('--confirm=')) {
      confirm = arg.slice('--confirm='.length);
    } else if (arg.startsWith('--institution-code=')) {
      institutionCode = arg.slice('--institution-code='.length).trim();
    } else if (arg === '--mark-sem2-current') {
      markSem2Current = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return { apply, confirm, institutionCode, markSem2Current };
}

async function resolveInstitution(prisma, requestedCode) {
  if (requestedCode) {
    const inst = await prisma.institution.findUnique({
      where: { code: requestedCode },
      select: { id: true, code: true, name: true },
    });
    if (!inst) {
      throw new Error(`Institution with code "${requestedCode}" was not found.`);
    }
    return inst;
  }

  const institutions = await prisma.institution.findMany({
    select: { id: true, code: true, name: true },
    take: 2,
  });
  if (institutions.length !== 1) {
    throw new Error('Pass --institution-code=<CODE> when the database has zero or multiple institutions.');
  }
  return institutions[0];
}

async function main() {
  const options = parseArgs();
  const target = assertSafeOpsTarget(process.env, { disposableOnly: false });
  const expectedConfirm = `CONFIRM:${target.dbName}`;

  const catalog = loadTranspiledTsModule(
    path.resolve(__dirname, '../../packages/domain/src/catalogs/mak-cocis-undergraduate.ts'),
  );
  const planning = loadTranspiledTsModule(
    path.resolve(__dirname, '../../packages/domain/src/rules/academicPlanning.ts'),
  );

  const summary = catalog.summarizeCocisCatalog();
  const prisma = new PrismaClient();
  try {
    const institution = await resolveInstitution(prisma, options.institutionCode);

    const previewLines = [
      `Institution: ${institution.code} (${institution.name})`,
      `Calendar: ${catalog.MAK_2026_2027_CALENDAR.academicYearName} · ${catalog.MAK_2026_2027_CALENDAR.terms[1].name} (2027-01-16 to 2027-05-16)`,
      `Programs defined: ${summary.programCount} (SCIT verified: BSCS, BIST, BSSE; EASLIS cohorts-only pending units: BLIS, BRAM)`,
      `Unique official SCIT course units: ${summary.unitCount}`,
      `Active 2026/2027 class cohorts: ${summary.cohortCount}`,
      `Semester 2 course offerings to ensure: ${summary.semester2OfferingCount}`,
      `Mark Semester 2 as current term: ${options.markSem2Current ? 'yes' : 'no'}`,
    ];

    const { execute } = requireWriteConfirmation({
      apply: options.apply,
      confirm: options.confirm,
      expectedConfirm,
      targetSummary: target.redactedUrl,
      previewLines,
    });

    if (!execute) return;

    const units = catalog.collectUniqueCocisCourseUnits();
    const cohorts = catalog.buildCocisActiveCohorts(catalog.MAK_2026_2027_CALENDAR.startYear);
    const sem2Specs = catalog.collectSemester2OfferingSpecs(catalog.MAK_2026_2027_CALENDAR.startYear);

    const applied = await prisma.$transaction(
      async (tx) => {
        const programByCode = new Map();
        for (const prog of catalog.MAK_COCIS_PROGRAMS) {
          const record = await tx.academicProgram.upsert({
            where: { institutionId_code: { institutionId: institution.id, code: prog.code } },
            update: {},
            create: {
              institutionId: institution.id,
              code: prog.code,
              name: prog.name,
              durationYears: prog.durationYears,
              defaultStreams: [...prog.defaultStreams],
              acceptsNewIntake: true,
              isActive: true,
            },
            select: { id: true },
          });
          programByCode.set(prog.code, record);
        }

        const unitByCode = new Map();
        for (const unit of units) {
          const record = await tx.courseUnit.upsert({
            where: { institutionId_code: { institutionId: institution.id, code: unit.code } },
            update: {},
            create: {
              institutionId: institution.id,
              code: unit.code,
              title: unit.title,
            },
            select: { id: true },
          });
          unitByCode.set(unit.code, record);
        }

        for (const prog of catalog.MAK_COCIS_PROGRAMS) {
          const programRecord = programByCode.get(prog.code);
          const plan = await tx.curriculumPlan.upsert({
            where: { programId: programRecord.id },
            update: {},
            create: {
              institutionId: institution.id,
              programId: programRecord.id,
              name: prog.planName,
            },
            select: { id: true },
          });
          if (prog.curriculumStatus !== 'VERIFIED_OFFICIAL' || !prog.entries.length) continue;
          const existingVersions = await tx.curriculumPlanVersion.count({ where: { planId: plan.id } });
          if (existingVersions === 0) {
            const version = await tx.curriculumPlanVersion.create({
              data: {
                planId: plan.id,
                version: 1,
                effectiveFromYear: catalog.MAK_2026_2027_CALENDAR.startYear,
              },
              select: { id: true },
            });
            await tx.curriculumPlanEntry.createMany({
              data: prog.entries.map((entry) => ({
                planVersionId: version.id,
                courseUnitId: unitByCode.get(entry.code).id,
                studyYear: entry.studyYear,
                semesterNumber: entry.semesterNumber,
                minGroupSize: 5,
                maxGroupSize: 10,
              })),
              skipDuplicates: true,
            });
          }
        }

        if (options.markSem2Current) {
          await tx.academicYear.updateMany({
            where: { institutionId: institution.id, startYear: { not: catalog.MAK_2026_2027_CALENDAR.startYear } },
            data: { isCurrent: false },
          });
          await tx.academicTerm.updateMany({
            where: { institutionId: institution.id },
            data: { isCurrent: false },
          });
        }

        const year = await tx.academicYear.upsert({
          where: {
            institutionId_startYear: {
              institutionId: institution.id,
              startYear: catalog.MAK_2026_2027_CALENDAR.startYear,
            },
          },
          update: options.markSem2Current ? { isCurrent: true } : {},
          create: {
            institutionId: institution.id,
            name: catalog.MAK_2026_2027_CALENDAR.academicYearName,
            startYear: catalog.MAK_2026_2027_CALENDAR.startYear,
            endYear: catalog.MAK_2026_2027_CALENDAR.endYear,
            startDate: new Date(catalog.MAK_2026_2027_CALENDAR.startDate),
            endDate: new Date(catalog.MAK_2026_2027_CALENDAR.endDate),
            isCurrent: options.markSem2Current,
          },
          select: { id: true },
        });

        const sem1 = catalog.MAK_2026_2027_CALENDAR.terms[0];
        const sem2 = catalog.MAK_2026_2027_CALENDAR.terms[1];
        await tx.academicTerm.upsert({
          where: { academicYearId_semesterNumber: { academicYearId: year.id, semesterNumber: 1 } },
          update: {},
          create: {
            institutionId: institution.id,
            academicYearId: year.id,
            semesterNumber: 1,
            name: sem1.name,
            startDate: new Date(sem1.startDate),
            endDate: new Date(sem1.endDate),
            isCurrent: false,
          },
        });
        const term2 = await tx.academicTerm.upsert({
          where: { academicYearId_semesterNumber: { academicYearId: year.id, semesterNumber: 2 } },
          update: options.markSem2Current ? { isCurrent: true } : {},
          create: {
            institutionId: institution.id,
            academicYearId: year.id,
            semesterNumber: 2,
            name: sem2.name,
            startDate: new Date(sem2.startDate),
            endDate: new Date(sem2.endDate),
            isCurrent: options.markSem2Current,
          },
          select: { id: true },
        });

        const cohortByKey = new Map();
        const classByKey = new Map();
        for (const c of cohorts) {
          const programRecord = programByCode.get(c.programCode);
          const key = `${c.programCode}:${c.intakeYear}:${c.stream}`;
          const cohortRecord = await tx.cohort.upsert({
            where: {
              programId_intakeYear_stream: {
                programId: programRecord.id,
                intakeYear: c.intakeYear,
                stream: c.stream,
              },
            },
            update: {},
            create: {
              programId: programRecord.id,
              name: c.cohortName,
              intakeYear: c.intakeYear,
              stream: c.stream,
              durationYears: c.durationYears,
              isActive: true,
            },
            select: { id: true },
          });
          cohortByKey.set(key, cohortRecord);
          const classRecord = await tx.classCohort.upsert({
            where: { cohortId_academicYearId: { cohortId: cohortRecord.id, academicYearId: year.id } },
            update: {},
            create: {
              name: c.classCohortName,
              year: c.intakeYear,
              institutionId: institution.id,
              cohortId: cohortRecord.id,
              academicYearId: year.id,
              studyYear: c.studyYear,
            },
            select: { id: true },
          });
          classByKey.set(key, classRecord);
        }

        let createdOfferings = 0;
        let existingOfferings = 0;
        for (const spec of sem2Specs) {
          const key = `${spec.programCode}:${spec.intakeYear}:${spec.stream}`;
          const unitRecord = unitByCode.get(spec.unitCode);
          const cohortRecord = cohortByKey.get(key);
          const classRecord = classByKey.get(key);

          const existing = await tx.courseOffering.findFirst({
            where: { unitId: unitRecord.id, termId: term2.id, classId: classRecord.id },
            select: { id: true },
          });
          if (existing) {
            existingOfferings += 1;
            continue;
          }
          const creationKey = planning.offeringCreationKey(unitRecord.id, term2.id, classRecord.id);
          const generationKey = planning.offeringGenerationKey(year.id, cohortRecord.id, unitRecord.id, term2.id);
          await tx.courseOffering.upsert({
            where: { creationKey },
            update: {},
            create: {
              unitId: unitRecord.id,
              termId: term2.id,
              classId: classRecord.id,
              minGroupSize: 5,
              maxGroupSize: 10,
              studyYear: spec.studyYear,
              creationKey,
              generationKey,
            },
          });
          createdOfferings += 1;
        }

        return { createdOfferings, existingOfferings };
      },
      { timeout: 30_000 },
    );

    console.log(
      `Provisioned CoCIS catalog for ${institution.code}: ${applied.createdOfferings} Semester 2 offerings created, ${applied.existingOfferings} already existed.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
