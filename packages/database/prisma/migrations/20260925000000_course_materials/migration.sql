CREATE TYPE "MaterialCategory" AS ENUM ('NOTE', 'PAST_PAPER', 'SLIDES', 'BOOK_LINK');
CREATE TYPE "MaterialStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "MaterialSource" AS ENUM ('LINK', 'R2');

CREATE TABLE "CourseMaterial" (
  "id" TEXT NOT NULL,
  "offeringId" TEXT NOT NULL,
  "uploaderId" TEXT NOT NULL,
  "reviewerId" TEXT,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "category" "MaterialCategory" NOT NULL,
  "status" "MaterialStatus" NOT NULL DEFAULT 'PENDING',
  "source" "MaterialSource" NOT NULL,
  "url" TEXT,
  "storageKey" TEXT,
  "sizeBytes" INTEGER,
  "paperYear" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  CONSTRAINT "CourseMaterial_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CourseMaterial_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "CourseOffering"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CourseMaterial_uploaderId_fkey" FOREIGN KEY ("uploaderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CourseMaterial_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CourseMaterial_source_check" CHECK (("source" = 'LINK' AND "url" IS NOT NULL AND "storageKey" IS NULL) OR ("source" = 'R2' AND "storageKey" IS NOT NULL AND "url" IS NULL))
);

CREATE UNIQUE INDEX "CourseMaterial_storageKey_key" ON "CourseMaterial"("storageKey");
CREATE INDEX "CourseMaterial_offeringId_status_category_idx" ON "CourseMaterial"("offeringId", "status", "category");
CREATE INDEX "CourseMaterial_uploaderId_status_idx" ON "CourseMaterial"("uploaderId", "status");
