-- AlterTable
ALTER TABLE "User" ADD COLUMN     "nowWatchingSince" TIMESTAMP(3),
ADD COLUMN     "nowWatchingTitleId" TEXT;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_nowWatchingTitleId_fkey" FOREIGN KEY ("nowWatchingTitleId") REFERENCES "Title"("id") ON DELETE SET NULL ON UPDATE CASCADE;
