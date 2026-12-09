-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('CONTENT_EVENT', 'REMINDER');

-- CreateEnum
CREATE TYPE "EmailDeliveryStatus" AS ENUM ('SENT', 'FAILED');

-- AlterTable
ALTER TABLE "ContentEvent" ADD COLUMN     "notifiedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "UserAlertPreferences" (
    "userId" TEXT NOT NULL,
    "newSeason" BOOLEAN NOT NULL DEFAULT true,
    "newEpisode" BOOLEAN NOT NULL DEFAULT true,
    "releaseDate" BOOLEAN NOT NULL DEFAULT true,
    "emailEnabled" BOOLEAN NOT NULL DEFAULT true,
    "reminderDaysBefore" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserAlertPreferences_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "TitleAlertSetting" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "titleId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "newSeason" BOOLEAN,
    "newEpisode" BOOLEAN,
    "releaseDate" BOOLEAN,
    "reminderOverride" BOOLEAN NOT NULL DEFAULT false,
    "reminderDaysBefore" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TitleAlertSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "NotificationKind" NOT NULL,
    "contentEventId" TEXT,
    "titleId" TEXT NOT NULL,
    "eventDate" TIMESTAMP(3),
    "payload" JSONB NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "emailDeliveryId" TEXT,
    "emailedAt" TIMESTAMP(3),
    "emailAttempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailDelivery" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "EmailDeliveryStatus" NOT NULL,
    "error" TEXT,
    "notificationCount" INTEGER NOT NULL,

    CONSTRAINT "EmailDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TitleAlertSetting_titleId_idx" ON "TitleAlertSetting"("titleId");

-- CreateIndex
CREATE UNIQUE INDEX "TitleAlertSetting_userId_titleId_key" ON "TitleAlertSetting"("userId", "titleId");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_createdAt_idx" ON "Notification"("userId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_contentEventId_idx" ON "Notification"("contentEventId");

-- CreateIndex
CREATE INDEX "Notification_titleId_idx" ON "Notification"("titleId");

-- CreateIndex
CREATE INDEX "Notification_emailDeliveryId_idx" ON "Notification"("emailDeliveryId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");

-- CreateIndex
CREATE INDEX "EmailDelivery_userId_sentAt_idx" ON "EmailDelivery"("userId", "sentAt");

-- AddForeignKey
ALTER TABLE "UserAlertPreferences" ADD CONSTRAINT "UserAlertPreferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TitleAlertSetting" ADD CONSTRAINT "TitleAlertSetting_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TitleAlertSetting" ADD CONSTRAINT "TitleAlertSetting_titleId_fkey" FOREIGN KEY ("titleId") REFERENCES "Title"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_contentEventId_fkey" FOREIGN KEY ("contentEventId") REFERENCES "ContentEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_titleId_fkey" FOREIGN KEY ("titleId") REFERENCES "Title"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_emailDeliveryId_fkey" FOREIGN KEY ("emailDeliveryId") REFERENCES "EmailDelivery"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailDelivery" ADD CONSTRAINT "EmailDelivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Integrität: Erinnerungsabstand 0–30 Tage (null = keine Erinnerung).
ALTER TABLE "UserAlertPreferences" ADD CONSTRAINT "UserAlertPreferences_reminderDaysBefore_check" CHECK (
    "reminderDaysBefore" IS NULL OR "reminderDaysBefore" BETWEEN 0 AND 30
);

-- Integrität: Erinnerungsabstand 0–30 Tage; ein Wert ist nur mit aktivem Override zulässig.
ALTER TABLE "TitleAlertSetting" ADD CONSTRAINT "TitleAlertSetting_reminderDaysBefore_check" CHECK (
    "reminderDaysBefore" IS NULL OR ("reminderOverride" AND ("reminderDaysBefore" BETWEEN 0 AND 30))
);

-- Integrität: Versandzähler nicht negativ.
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_emailAttempts_check" CHECK ("emailAttempts" >= 0);
ALTER TABLE "EmailDelivery" ADD CONSTRAINT "EmailDelivery_notificationCount_check" CHECK ("notificationCount" >= 0);
