-- CreateTable
CREATE TABLE "TitleRating" (
    "userId" TEXT NOT NULL,
    "titleId" TEXT NOT NULL,
    "stars" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TitleRating_pkey" PRIMARY KEY ("userId","titleId"),
    CONSTRAINT "TitleRating_stars_check" CHECK ("stars" BETWEEN 1 AND 5)
);

-- CreateIndex
CREATE INDEX "TitleRating_titleId_idx" ON "TitleRating"("titleId");

-- CreateIndex
CREATE INDEX "TitleRating_userId_updatedAt_idx" ON "TitleRating"("userId", "updatedAt");

-- AddForeignKey
ALTER TABLE "TitleRating" ADD CONSTRAINT "TitleRating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TitleRating" ADD CONSTRAINT "TitleRating_titleId_fkey" FOREIGN KEY ("titleId") REFERENCES "Title"("id") ON DELETE CASCADE ON UPDATE CASCADE;
