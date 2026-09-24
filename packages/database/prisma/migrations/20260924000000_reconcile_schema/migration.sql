-- Bring the original migration up to the Prisma schema used by the application.
-- Existing installations that used `prisma db push` should reconcile migration history
-- only after checking their schema and data; see infrastructure/deployment/README.md.
ALTER TABLE "CourseUnit" ADD COLUMN IF NOT EXISTS "lecturerName" TEXT,
  ADD COLUMN IF NOT EXISTS "lecturerEmail" TEXT,
  ADD COLUMN IF NOT EXISTS "lecturerPhone" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "phoneNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "acceptedTerms" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "isEmailVerified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "verificationToken" TEXT,
  ADD COLUMN IF NOT EXISTS "verificationTokenExpires" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "resetToken" TEXT,
  ADD COLUMN IF NOT EXISTS "resetTokenExpires" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "tookGapYear" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Group" ADD COLUMN IF NOT EXISTS "isOpen" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Announcement" ADD COLUMN IF NOT EXISTS "authorId" TEXT;
ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "description" TEXT NOT NULL DEFAULT 'No description provided.',
  ADD COLUMN IF NOT EXISTS "type" TEXT NOT NULL DEFAULT 'HOMEWORK';
ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "groupId" TEXT;
ALTER TABLE "Issue" ADD COLUMN IF NOT EXISTS "offeringId" TEXT;
ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "referenceId" TEXT,
  ADD COLUMN IF NOT EXISTS "referenceType" TEXT;

-- Preserve attribution: an old row without a known author, group or offering needs
-- manual remediation, rather than silently attaching it to the wrong record.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "Announcement" WHERE "authorId" IS NULL)
    OR EXISTS (SELECT 1 FROM "Submission" WHERE "groupId" IS NULL)
    OR EXISTS (SELECT 1 FROM "Issue" WHERE "offeringId" IS NULL) THEN
    RAISE EXCEPTION 'Reconcile legacy announcements, submissions and issues before migration';
  END IF;
END $$;
ALTER TABLE "Announcement" ALTER COLUMN "authorId" SET NOT NULL;
ALTER TABLE "Submission" ALTER COLUMN "groupId" SET NOT NULL;
ALTER TABLE "Issue" ALTER COLUMN "offeringId" SET NOT NULL;

CREATE TABLE IF NOT EXISTS "GroupPlaceholder" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "groupId" TEXT NOT NULL,
  "studentNumber" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS "PasswordResetRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "studentId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "processedById" TEXT
);
CREATE TABLE IF NOT EXISTS "RateLimitBucket" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "count" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "RateLimitBucket_expiresAt_idx" ON "RateLimitBucket"("expiresAt");
CREATE UNIQUE INDEX IF NOT EXISTS "User_phoneNumber_key" ON "User"("phoneNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "Group_id_offeringId_key" ON "Group"("id", "offeringId");
CREATE UNIQUE INDEX IF NOT EXISTS "Submission_assignmentId_groupId_key" ON "Submission"("assignmentId", "groupId");
CREATE INDEX IF NOT EXISTS "Enrollment_studentId_idx" ON "Enrollment"("studentId");
CREATE INDEX IF NOT EXISTS "Enrollment_offeringId_idx" ON "Enrollment"("offeringId");
CREATE INDEX IF NOT EXISTS "Group_offeringId_idx" ON "Group"("offeringId");
CREATE INDEX IF NOT EXISTS "Group_status_idx" ON "Group"("status");
CREATE INDEX IF NOT EXISTS "GroupMembership_groupId_idx" ON "GroupMembership"("groupId");
CREATE INDEX IF NOT EXISTS "GroupMembership_offeringId_idx" ON "GroupMembership"("offeringId");
CREATE INDEX IF NOT EXISTS "GroupMembership_studentId_idx" ON "GroupMembership"("studentId");
CREATE INDEX IF NOT EXISTS "GroupPlaceholder_groupId_idx" ON "GroupPlaceholder"("groupId");
CREATE INDEX IF NOT EXISTS "GroupChangeRequest_groupId_idx" ON "GroupChangeRequest"("groupId");
CREATE INDEX IF NOT EXISTS "GroupChangeRequest_studentId_idx" ON "GroupChangeRequest"("studentId");
CREATE INDEX IF NOT EXISTS "GroupChangeRequest_status_idx" ON "GroupChangeRequest"("status");
CREATE INDEX IF NOT EXISTS "Announcement_offeringId_idx" ON "Announcement"("offeringId");
CREATE INDEX IF NOT EXISTS "Announcement_createdAt_idx" ON "Announcement"("createdAt");
CREATE INDEX IF NOT EXISTS "Assignment_offeringId_idx" ON "Assignment"("offeringId");
CREATE INDEX IF NOT EXISTS "Assignment_dueDate_idx" ON "Assignment"("dueDate");
CREATE INDEX IF NOT EXISTS "Submission_assignmentId_idx" ON "Submission"("assignmentId");
CREATE INDEX IF NOT EXISTS "Submission_groupId_idx" ON "Submission"("groupId");
CREATE INDEX IF NOT EXISTS "Submission_studentId_idx" ON "Submission"("studentId");
CREATE INDEX IF NOT EXISTS "Issue_offeringId_idx" ON "Issue"("offeringId");
CREATE INDEX IF NOT EXISTS "Issue_status_idx" ON "Issue"("status");
CREATE INDEX IF NOT EXISTS "Issue_studentId_idx" ON "Issue"("studentId");
CREATE INDEX IF NOT EXISTS "TimetableEvent_offeringId_idx" ON "TimetableEvent"("offeringId");
CREATE INDEX IF NOT EXISTS "TimetableEvent_dayOfWeek_idx" ON "TimetableEvent"("dayOfWeek");
CREATE INDEX IF NOT EXISTS "Notification_userId_idx" ON "Notification"("userId");
CREATE INDEX IF NOT EXISTS "Notification_isRead_idx" ON "Notification"("isRead");
CREATE INDEX IF NOT EXISTS "Notification_referenceId_referenceType_idx" ON "Notification"("referenceId", "referenceType");
CREATE INDEX IF NOT EXISTS "PasswordResetRequest_studentId_idx" ON "PasswordResetRequest"("studentId");
CREATE INDEX IF NOT EXISTS "PasswordResetRequest_status_idx" ON "PasswordResetRequest"("status");

-- Foreign keys added after the data checks. The compound group and enrollment
-- relationships prevent an unenrolled student or cross-offering group membership.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GroupMembership_groupId_offeringId_fkey') THEN
    ALTER TABLE "GroupMembership" DROP CONSTRAINT IF EXISTS "GroupMembership_groupId_fkey";
    ALTER TABLE "GroupMembership" ADD CONSTRAINT "GroupMembership_groupId_offeringId_fkey"
      FOREIGN KEY ("groupId", "offeringId") REFERENCES "Group"("id", "offeringId") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GroupMembership_studentId_offeringId_fkey') THEN
    ALTER TABLE "GroupMembership" ADD CONSTRAINT "GroupMembership_studentId_offeringId_fkey"
      FOREIGN KEY ("studentId", "offeringId") REFERENCES "Enrollment"("studentId", "offeringId") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GroupPlaceholder_groupId_fkey') THEN
    ALTER TABLE "GroupPlaceholder" ADD CONSTRAINT "GroupPlaceholder_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PasswordResetRequest_studentId_fkey') THEN
    ALTER TABLE "PasswordResetRequest" ADD CONSTRAINT "PasswordResetRequest_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PasswordResetRequest_processedById_fkey') THEN
    ALTER TABLE "PasswordResetRequest" ADD CONSTRAINT "PasswordResetRequest_processedById_fkey" FOREIGN KEY ("processedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Announcement_authorId_fkey') THEN
    ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Submission_groupId_fkey') THEN
    ALTER TABLE "Submission" ADD CONSTRAINT "Submission_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Issue_offeringId_fkey') THEN
    ALTER TABLE "Issue" ADD CONSTRAINT "Issue_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "CourseOffering"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
