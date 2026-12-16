ALTER TABLE "AcademicProgram"
  ADD COLUMN "defaultStreams" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "Cohort"
  ADD COLUMN "stream" TEXT NOT NULL DEFAULT '';

DROP INDEX "Cohort_programId_intakeYear_key";

CREATE UNIQUE INDEX "Cohort_programId_intakeYear_stream_key"
  ON "Cohort"("programId", "intakeYear", "stream");
