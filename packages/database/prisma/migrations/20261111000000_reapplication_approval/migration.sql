ALTER TABLE "Enrollment" ADD COLUMN "requiresReapplicationApproval" BOOLEAN NOT NULL DEFAULT false;

-- Current negative decisions always require review. For an interrupted reapplication,
-- carry forward a recorded negative decision unless a later activation superseded it.
-- Equal timestamps conservatively retain review; current ACTIVE rows stay active.
UPDATE "Enrollment" AS enrollment
SET "requiresReapplicationApproval" = true
WHERE enrollment."status" IN ('DENIED', 'REMOVED')
   OR (enrollment."status" IN ('PENDING', 'WITHDRAWN') AND EXISTS (
     SELECT 1 FROM "EnrollmentEvent" AS negative
     WHERE negative."enrollmentId" = enrollment."id"
       AND negative."status" IN ('DENIED', 'REMOVED')
       AND NOT EXISTS (
         SELECT 1 FROM "EnrollmentEvent" AS approved
         WHERE approved."enrollmentId" = enrollment."id"
           AND approved."status" = 'ACTIVE'
           AND approved."createdAt" > negative."createdAt"
       )
   ));
