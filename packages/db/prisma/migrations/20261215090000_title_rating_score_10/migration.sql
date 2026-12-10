-- Bewertungsskala 1–5 Sterne -> 1–10 Punkte: bestehende Bewertungen verdoppeln.
ALTER TABLE "TitleRating" DROP CONSTRAINT "TitleRating_stars_check";
ALTER TABLE "TitleRating" RENAME COLUMN "stars" TO "score";
UPDATE "TitleRating" SET "score" = "score" * 2;
ALTER TABLE "TitleRating" ADD CONSTRAINT "TitleRating_score_check" CHECK ("score" BETWEEN 1 AND 10);
