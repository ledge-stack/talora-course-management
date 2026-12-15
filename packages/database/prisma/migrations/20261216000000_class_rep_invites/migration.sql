-- CreateTable
CREATE TABLE "ClassRepInvite" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "claimedById" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClassRepInvite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClassRepInvite_tokenHash_key" ON "ClassRepInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "ClassRepInvite_institutionId_createdAt_idx" ON "ClassRepInvite"("institutionId", "createdAt");

-- CreateIndex
CREATE INDEX "ClassRepInvite_classId_expiresAt_idx" ON "ClassRepInvite"("classId", "expiresAt");

-- AddForeignKey
ALTER TABLE "ClassRepInvite" ADD CONSTRAINT "ClassRepInvite_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassRepInvite" ADD CONSTRAINT "ClassRepInvite_classId_fkey" FOREIGN KEY ("classId") REFERENCES "ClassCohort"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassRepInvite" ADD CONSTRAINT "ClassRepInvite_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassRepInvite" ADD CONSTRAINT "ClassRepInvite_claimedById_fkey" FOREIGN KEY ("claimedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
