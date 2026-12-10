-- AlterTable
ALTER TABLE "User" ADD COLUMN     "favoriteTitleId" TEXT;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_favoriteTitleId_fkey" FOREIGN KEY ("favoriteTitleId") REFERENCES "Title"("id") ON DELETE SET NULL ON UPDATE CASCADE;
