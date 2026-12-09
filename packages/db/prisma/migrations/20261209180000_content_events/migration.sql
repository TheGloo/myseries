-- CreateEnum
CREATE TYPE "ContentEventType" AS ENUM ('NEW_SEASON', 'NEW_EPISODE', 'RELEASE_DATE', 'DATE_CHANGED');

-- CreateEnum
CREATE TYPE "ReleaseKind" AS ENUM ('THEATRICAL', 'DIGITAL', 'EPISODE_AIR', 'SEASON_AIR');

-- AlterTable
ALTER TABLE "Title" ADD COLUMN     "digitalReleaseDate" TIMESTAMP(3),
ADD COLUMN     "lastCheckedAt" TIMESTAMP(3),
ADD COLUMN     "theatricalReleaseDate" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ContentEvent" (
    "id" TEXT NOT NULL,
    "titleId" TEXT NOT NULL,
    "type" "ContentEventType" NOT NULL,
    "releaseKind" "ReleaseKind",
    "seasonId" TEXT,
    "episodeId" TEXT,
    "seasonNumber" INTEGER,
    "episodeNumber" INTEGER,
    "eventDate" TIMESTAMP(3),
    "previousDate" TIMESTAMP(3),
    "dedupeKey" TEXT NOT NULL,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentEvent_detectedAt_idx" ON "ContentEvent"("detectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContentEvent_titleId_dedupeKey_key" ON "ContentEvent"("titleId", "dedupeKey");

-- AddForeignKey
ALTER TABLE "ContentEvent" ADD CONSTRAINT "ContentEvent_titleId_fkey" FOREIGN KEY ("titleId") REFERENCES "Title"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentEvent" ADD CONSTRAINT "ContentEvent_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentEvent" ADD CONSTRAINT "ContentEvent_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "Episode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

