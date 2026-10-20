ALTER TABLE "Institution"
ADD COLUMN "schoolEmailDomains" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- The deployment's initial institution is Makerere University. New institutions
-- must configure their own verified mail domains during onboarding.
WITH initial_institution AS (
  SELECT "id" FROM "Institution" ORDER BY "createdAt" ASC, "id" ASC LIMIT 1
)
UPDATE "Institution" AS institution
SET "schoolEmailDomains" = ARRAY['students.mak.ac.ug']::TEXT[]
FROM initial_institution
WHERE institution."id" = initial_institution."id"
  AND cardinality(institution."schoolEmailDomains") = 0;

ALTER TABLE "User"
ADD COLUMN "schoolEmail" TEXT,
ADD COLUMN "schoolEmailVerifiedAt" TIMESTAMP(3),
ADD COLUMN "schoolEmailVerificationToken" TEXT,
ADD COLUMN "schoolEmailVerificationExpires" TIMESTAMP(3),
ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);

-- Old constraints were platform-wide. Keep identifiers unique within their
-- institution and allow students from different institutions to share values.
DROP INDEX IF EXISTS "User_studentNumber_key";
DROP INDEX IF EXISTS "User_registrationNumber_key";
DROP INDEX IF EXISTS "User_phoneNumber_key";

CREATE UNIQUE INDEX "User_institutionId_studentNumber_key"
ON "User"("institutionId", "studentNumber");
CREATE UNIQUE INDEX "User_institutionId_registrationNumber_key"
ON "User"("institutionId", "registrationNumber");
CREATE UNIQUE INDEX "User_schoolEmail_key" ON "User"("schoolEmail");
