-- AlterTable
ALTER TABLE "WatchlistItem" ADD COLUMN "watchedAt" TIMESTAMP(3);

-- Backfill: bestehende WATCHED-Einträge gelten ab ihrer letzten Änderung als gesehen.
UPDATE "WatchlistItem" SET "watchedAt" = "updatedAt" WHERE "status" = 'WATCHED';
