CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP');

CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('PENDING', 'DELIVERED', 'FAILED');

ALTER TABLE "Notification"
  ADD COLUMN "readAt" TIMESTAMP(3),
  ADD COLUMN "deliveryChannel" "NotificationChannel" NOT NULL DEFAULT 'IN_APP',
  ADD COLUMN "deliveryStatus" "NotificationDeliveryStatus" NOT NULL DEFAULT 'DELIVERED',
  ADD COLUMN "deliveryAttempts" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "deliveredAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "lastAttemptAt" TIMESTAMP(3),
  ADD COLUMN "lastErrorCode" TEXT,
  ADD COLUMN "dedupeKey" TEXT;

UPDATE "Notification"
SET "deliveredAt" = "createdAt"
WHERE "deliveredAt" IS NULL AND "deliveryStatus" = 'DELIVERED';

UPDATE "Notification"
SET "readAt" = "createdAt"
WHERE "isRead" = true AND "readAt" IS NULL;

CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");

CREATE INDEX "Notification_deliveryStatus_createdAt_idx" ON "Notification"("deliveryStatus", "createdAt");
