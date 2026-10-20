ALTER TABLE "CourseOffering"
ADD COLUMN "nextGroupSequence" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "Group"
ADD COLUMN "sequenceNumber" INTEGER;

WITH numbered_groups AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "offeringId"
    ORDER BY "createdAt" ASC, "id" ASC
  )::INTEGER AS "sequenceNumber"
  FROM "Group"
)
UPDATE "Group" AS groups
SET "sequenceNumber" = numbered_groups."sequenceNumber"
FROM numbered_groups
WHERE groups."id" = numbered_groups."id";

UPDATE "CourseOffering" AS offerings
SET "nextGroupSequence" = COALESCE(
  (SELECT MAX(groups."sequenceNumber") + 1
   FROM "Group" AS groups
   WHERE groups."offeringId" = offerings."id"),
  1
);

ALTER TABLE "Group"
ALTER COLUMN "sequenceNumber" SET NOT NULL;

CREATE UNIQUE INDEX "Group_offeringId_sequenceNumber_key"
ON "Group"("offeringId", "sequenceNumber");
