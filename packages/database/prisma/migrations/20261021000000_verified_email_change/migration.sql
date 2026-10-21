CREATE TABLE "PendingEmailChange" (
  "userId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "verificationToken" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PendingEmailChange_pkey" PRIMARY KEY ("userId")
);

CREATE UNIQUE INDEX "PendingEmailChange_email_key" ON "PendingEmailChange"("email");

ALTER TABLE "PendingEmailChange"
ADD CONSTRAINT "PendingEmailChange_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
