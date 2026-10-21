CREATE TYPE "IdentifierClaimStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "IdentifierClaim" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "claimantId" TEXT NOT NULL,
    "studentNumber" TEXT,
    "registrationNumber" TEXT,
    "status" "IdentifierClaimStatus" NOT NULL DEFAULT 'PENDING',
    "decisionReason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdentifierClaim_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "IdentifierClaim_institutionId_status_createdAt_idx" ON "IdentifierClaim"("institutionId", "status", "createdAt");
CREATE INDEX "IdentifierClaim_claimantId_status_idx" ON "IdentifierClaim"("claimantId", "status");

ALTER TABLE "IdentifierClaim" ADD CONSTRAINT "IdentifierClaim_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IdentifierClaim" ADD CONSTRAINT "IdentifierClaim_claimantId_fkey" FOREIGN KEY ("claimantId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IdentifierClaim" ADD CONSTRAINT "IdentifierClaim_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
