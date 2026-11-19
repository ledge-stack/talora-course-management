ALTER TABLE "GroupMembership" ADD COLUMN "activeOfferingId" TEXT;
ALTER TABLE "GroupMembership" ADD COLUMN "archivedAt" TIMESTAMP(3);

UPDATE "GroupMembership" m
SET "activeOfferingId" = m."offeringId"
FROM "Group" g
WHERE g."id" = m."groupId" AND g."status" <> 'ARCHIVED';

UPDATE "GroupMembership" m
SET "archivedAt" = COALESCE(g."updatedAt", m."joinedAt", CURRENT_TIMESTAMP)
FROM "Group" g
WHERE g."id" = m."groupId" AND g."status" = 'ARCHIVED';

DROP INDEX "GroupMembership_studentId_offeringId_key";
CREATE UNIQUE INDEX "GroupMembership_studentId_activeOfferingId_key" ON "GroupMembership"("studentId", "activeOfferingId");
CREATE UNIQUE INDEX "GroupMembership_groupId_studentId_key" ON "GroupMembership"("groupId", "studentId");
CREATE INDEX "GroupMembership_studentId_offeringId_idx" ON "GroupMembership"("studentId", "offeringId");
