-- CreateEnum
CREATE TYPE "AcademicGenerationStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "CurriculumSuggestionStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

-- DropIndex
DROP INDEX "CourseUnit_code_key";

-- AlterTable
ALTER TABLE "AcademicTerm" ADD COLUMN     "academicYearId" TEXT,
ADD COLUMN     "semesterNumber" INTEGER;

-- AlterTable
ALTER TABLE "ClassCohort" ADD COLUMN     "academicYearId" TEXT,
ADD COLUMN     "cohortId" TEXT,
ADD COLUMN     "institutionId" TEXT,
ADD COLUMN     "studyYear" INTEGER;

-- AlterTable
ALTER TABLE "CourseUnit" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "CourseOffering" ADD COLUMN     "generationId" TEXT,
ADD COLUMN     "generationKey" TEXT,
ADD COLUMN     "creationKey" TEXT,
ADD COLUMN     "sourcePlanEntryId" TEXT,
ADD COLUMN     "sourcePlanVersionId" TEXT,
ADD COLUMN     "studyYear" INTEGER;

-- Backfill institution ownership only when every existing offering resolves to
-- one institution. Shared or unused legacy records stay unscoped for review.
UPDATE "ClassCohort" AS cohort
SET "institutionId" = resolved."institutionId"
FROM (
  SELECT offering."classId", MIN(term."institutionId") AS "institutionId"
  FROM "CourseOffering" AS offering
  JOIN "AcademicTerm" AS term ON term."id" = offering."termId"
  GROUP BY offering."classId"
  HAVING COUNT(DISTINCT term."institutionId") = 1
) AS resolved
WHERE cohort."id" = resolved."classId";

UPDATE "CourseUnit" AS unit
SET "institutionId" = resolved."institutionId"
FROM (
  SELECT offering."unitId", MIN(term."institutionId") AS "institutionId"
  FROM "CourseOffering" AS offering
  JOIN "AcademicTerm" AS term ON term."id" = offering."termId"
  GROUP BY offering."unitId"
  HAVING COUNT(DISTINCT term."institutionId") = 1
) AS resolved
WHERE unit."id" = resolved."unitId";

-- Preserve unique legacy offerings while leaving ambiguous duplicates for review.
WITH unique_offerings AS (
  SELECT "unitId", "termId", "classId"
  FROM "CourseOffering"
  GROUP BY "unitId", "termId", "classId"
  HAVING COUNT(*) = 1
)
UPDATE "CourseOffering" AS offering
SET "creationKey" = 'v1:' || json_build_array(offering."unitId", offering."termId", offering."classId")::text
FROM unique_offerings AS unique_offering
WHERE offering."unitId" = unique_offering."unitId"
  AND offering."termId" = unique_offering."termId"
  AND offering."classId" = unique_offering."classId";

-- CreateTable
CREATE TABLE "AcademicYear" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startYear" INTEGER NOT NULL,
    "endYear" INTEGER NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcademicYear_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcademicProgram" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "durationYears" INTEGER NOT NULL,
    "acceptsNewIntake" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcademicProgram_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cohort" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "intakeYear" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Cohort_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CurriculumPlan" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CurriculumPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CurriculumPlanVersion" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "effectiveFromYear" INTEGER NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CurriculumPlanVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CurriculumPlanEntry" (
    "id" TEXT NOT NULL,
    "planVersionId" TEXT NOT NULL,
    "courseUnitId" TEXT NOT NULL,
    "studyYear" INTEGER NOT NULL,
    "semesterNumber" INTEGER NOT NULL,
    "minGroupSize" INTEGER NOT NULL DEFAULT 5,
    "maxGroupSize" INTEGER NOT NULL DEFAULT 10,
    "enrollmentRequiresApproval" BOOLEAN,

    CONSTRAINT "CurriculumPlanEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AcademicYearGeneration" (
    "id" TEXT NOT NULL,
    "academicYearId" TEXT NOT NULL,
    "status" "AcademicGenerationStatus" NOT NULL DEFAULT 'RUNNING',
    "actorId" TEXT,
    "planVersions" JSONB NOT NULL,
    "result" JSONB,
    "errorSummary" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "AcademicYearGeneration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CurriculumSuggestion" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "suggestedById" TEXT NOT NULL,
    "sourcePlanVersionId" TEXT,
    "courseUnitId" TEXT,
    "studyYear" INTEGER NOT NULL,
    "semesterNumber" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "CurriculumSuggestionStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decisionReason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CurriculumSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AcademicYear_institutionId_isCurrent_idx" ON "AcademicYear"("institutionId", "isCurrent");

-- CreateIndex
CREATE UNIQUE INDEX "AcademicYear_institutionId_startYear_key" ON "AcademicYear"("institutionId", "startYear");

-- CreateIndex
CREATE INDEX "AcademicProgram_institutionId_isActive_idx" ON "AcademicProgram"("institutionId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "AcademicProgram_institutionId_code_key" ON "AcademicProgram"("institutionId", "code");

-- CreateIndex
CREATE INDEX "Cohort_programId_isActive_intakeYear_idx" ON "Cohort"("programId", "isActive", "intakeYear");

-- CreateIndex
CREATE UNIQUE INDEX "Cohort_programId_intakeYear_key" ON "Cohort"("programId", "intakeYear");

-- CreateIndex
CREATE INDEX "CurriculumPlan_institutionId_idx" ON "CurriculumPlan"("institutionId");

-- CreateIndex
CREATE UNIQUE INDEX "CurriculumPlan_programId_key" ON "CurriculumPlan"("programId");

-- CreateIndex
CREATE INDEX "CurriculumPlanVersion_planId_effectiveFromYear_idx" ON "CurriculumPlanVersion"("planId", "effectiveFromYear");

-- CreateIndex
CREATE UNIQUE INDEX "CurriculumPlanVersion_planId_version_key" ON "CurriculumPlanVersion"("planId", "version");

-- CreateIndex
CREATE INDEX "CurriculumPlanEntry_planVersionId_studyYear_semesterNumber_idx" ON "CurriculumPlanEntry"("planVersionId", "studyYear", "semesterNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CurriculumPlanEntry_planVersionId_courseUnitId_studyYear_se_key" ON "CurriculumPlanEntry"("planVersionId", "courseUnitId", "studyYear", "semesterNumber");

-- CreateIndex
CREATE UNIQUE INDEX "AcademicYearGeneration_academicYearId_key" ON "AcademicYearGeneration"("academicYearId");

-- CreateIndex
CREATE INDEX "AcademicYearGeneration_status_startedAt_idx" ON "AcademicYearGeneration"("status", "startedAt");

-- CreateIndex
CREATE INDEX "CurriculumSuggestion_institutionId_status_createdAt_idx" ON "CurriculumSuggestion"("institutionId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AcademicTerm_academicYearId_semesterNumber_key" ON "AcademicTerm"("academicYearId", "semesterNumber");

-- CreateIndex
CREATE INDEX "ClassCohort_institutionId_academicYearId_idx" ON "ClassCohort"("institutionId", "academicYearId");

-- CreateIndex
CREATE UNIQUE INDEX "ClassCohort_cohortId_academicYearId_key" ON "ClassCohort"("cohortId", "academicYearId");

-- CreateIndex
CREATE UNIQUE INDEX "CourseUnit_institutionId_code_key" ON "CourseUnit"("institutionId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "CourseOffering_generationKey_key" ON "CourseOffering"("generationKey");

-- CreateIndex
CREATE UNIQUE INDEX "CourseOffering_creationKey_key" ON "CourseOffering"("creationKey");

-- AddForeignKey
ALTER TABLE "AcademicYear" ADD CONSTRAINT "AcademicYear_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicTerm" ADD CONSTRAINT "AcademicTerm_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassCohort" ADD CONSTRAINT "ClassCohort_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassCohort" ADD CONSTRAINT "ClassCohort_cohortId_fkey" FOREIGN KEY ("cohortId") REFERENCES "Cohort"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassCohort" ADD CONSTRAINT "ClassCohort_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseUnit" ADD CONSTRAINT "CourseUnit_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseOffering" ADD CONSTRAINT "CourseOffering_sourcePlanVersionId_fkey" FOREIGN KEY ("sourcePlanVersionId") REFERENCES "CurriculumPlanVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseOffering" ADD CONSTRAINT "CourseOffering_sourcePlanEntryId_fkey" FOREIGN KEY ("sourcePlanEntryId") REFERENCES "CurriculumPlanEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseOffering" ADD CONSTRAINT "CourseOffering_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "AcademicYearGeneration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicProgram" ADD CONSTRAINT "AcademicProgram_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cohort" ADD CONSTRAINT "Cohort_programId_fkey" FOREIGN KEY ("programId") REFERENCES "AcademicProgram"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumPlan" ADD CONSTRAINT "CurriculumPlan_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumPlan" ADD CONSTRAINT "CurriculumPlan_programId_fkey" FOREIGN KEY ("programId") REFERENCES "AcademicProgram"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumPlanVersion" ADD CONSTRAINT "CurriculumPlanVersion_planId_fkey" FOREIGN KEY ("planId") REFERENCES "CurriculumPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumPlanVersion" ADD CONSTRAINT "CurriculumPlanVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumPlanEntry" ADD CONSTRAINT "CurriculumPlanEntry_planVersionId_fkey" FOREIGN KEY ("planVersionId") REFERENCES "CurriculumPlanVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumPlanEntry" ADD CONSTRAINT "CurriculumPlanEntry_courseUnitId_fkey" FOREIGN KEY ("courseUnitId") REFERENCES "CourseUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicYearGeneration" ADD CONSTRAINT "AcademicYearGeneration_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcademicYearGeneration" ADD CONSTRAINT "AcademicYearGeneration_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumSuggestion" ADD CONSTRAINT "CurriculumSuggestion_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumSuggestion" ADD CONSTRAINT "CurriculumSuggestion_programId_fkey" FOREIGN KEY ("programId") REFERENCES "AcademicProgram"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumSuggestion" ADD CONSTRAINT "CurriculumSuggestion_planId_fkey" FOREIGN KEY ("planId") REFERENCES "CurriculumPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumSuggestion" ADD CONSTRAINT "CurriculumSuggestion_classId_fkey" FOREIGN KEY ("classId") REFERENCES "ClassCohort"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumSuggestion" ADD CONSTRAINT "CurriculumSuggestion_suggestedById_fkey" FOREIGN KEY ("suggestedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumSuggestion" ADD CONSTRAINT "CurriculumSuggestion_sourcePlanVersionId_fkey" FOREIGN KEY ("sourcePlanVersionId") REFERENCES "CurriculumPlanVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumSuggestion" ADD CONSTRAINT "CurriculumSuggestion_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CurriculumSuggestion" ADD CONSTRAINT "CurriculumSuggestion_courseUnitId_fkey" FOREIGN KEY ("courseUnitId") REFERENCES "CourseUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

