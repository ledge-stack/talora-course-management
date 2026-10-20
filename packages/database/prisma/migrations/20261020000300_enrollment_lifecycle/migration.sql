CREATE TYPE "EnrollmentStatus" AS ENUM ('PENDING', 'ACTIVE', 'DENIED', 'WITHDRAWN', 'REMOVED');

ALTER TABLE "Institution" ADD COLUMN "enrollmentRequiresApproval" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CourseOffering" ADD COLUMN "enrollmentRequiresApproval" BOOLEAN;

ALTER TABLE "Enrollment"
  ADD COLUMN "status" "EnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "requestedAt" TIMESTAMP(3),
  ADD COLUMN "decidedAt" TIMESTAMP(3),
  ADD COLUMN "decidedById" TEXT,
  ADD COLUMN "decisionReason" TEXT,
  ADD COLUMN "withdrawnAt" TIMESTAMP(3),
  ADD COLUMN "removedAt" TIMESTAMP(3);

UPDATE "Enrollment" SET "requestedAt" = "createdAt";
ALTER TABLE "Enrollment" ALTER COLUMN "requestedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Enrollment" ALTER COLUMN "requestedAt" SET NOT NULL;

CREATE TABLE "EnrollmentEvent" (
  "id" TEXT NOT NULL,
  "enrollmentId" TEXT NOT NULL,
  "actorId" TEXT,
  "status" "EnrollmentStatus" NOT NULL,
  "action" TEXT NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EnrollmentEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EnrollmentEvent_enrollmentId_createdAt_idx" ON "EnrollmentEvent"("enrollmentId", "createdAt");
CREATE INDEX "EnrollmentEvent_actorId_createdAt_idx" ON "EnrollmentEvent"("actorId", "createdAt");
CREATE INDEX "Enrollment_status_offeringId_idx" ON "Enrollment"("status", "offeringId");

ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EnrollmentEvent" ADD CONSTRAINT "EnrollmentEvent_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "Enrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EnrollmentEvent" ADD CONSTRAINT "EnrollmentEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
