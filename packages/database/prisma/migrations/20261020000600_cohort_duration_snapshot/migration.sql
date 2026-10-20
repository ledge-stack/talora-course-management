ALTER TABLE "Cohort" ADD COLUMN "durationYears" INTEGER;

UPDATE "Cohort" AS cohort
SET "durationYears" = program."durationYears"
FROM "AcademicProgram" AS program
WHERE cohort."programId" = program."id";

ALTER TABLE "Cohort" ALTER COLUMN "durationYears" SET NOT NULL;
