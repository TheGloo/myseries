-- CreateEnum
CREATE TYPE "Visibility" AS ENUM ('NOBODY', 'FRIENDS', 'PUBLIC');

-- CreateEnum
CREATE TYPE "FriendshipStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "profileVisibility" "Visibility" NOT NULL DEFAULT 'FRIENDS',
ADD COLUMN     "statsVisibility" "Visibility" NOT NULL DEFAULT 'FRIENDS',
ADD COLUMN     "watchlistVisibility" "Visibility" NOT NULL DEFAULT 'FRIENDS';

-- CreateTable
CREATE TABLE "Friendship" (
    "id" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "addresseeId" TEXT NOT NULL,
    "userLowId" TEXT NOT NULL,
    "userHighId" TEXT NOT NULL,
    "status" "FriendshipStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "Friendship_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Friendship_addresseeId_status_idx" ON "Friendship"("addresseeId", "status");

-- CreateIndex
CREATE INDEX "Friendship_requesterId_status_idx" ON "Friendship"("requesterId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Friendship_userLowId_userHighId_key" ON "Friendship"("userLowId", "userHighId");

-- AddForeignKey
ALTER TABLE "Friendship" ADD CONSTRAINT "Friendship_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Friendship" ADD CONSTRAINT "Friendship_addresseeId_fkey" FOREIGN KEY ("addresseeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Integrität: userLowId/userHighId sind die sortierten IDs von requesterId und addresseeId
-- (Sortierung wie in JavaScript, daher COLLATE "C"); keine Freundschaft mit sich selbst.
ALTER TABLE "Friendship" ADD CONSTRAINT "Friendship_user_pair_check" CHECK (
    "userLowId" COLLATE "C" < "userHighId" COLLATE "C"
    AND (
        ("requesterId" = "userLowId" AND "addresseeId" = "userHighId")
        OR ("requesterId" = "userHighId" AND "addresseeId" = "userLowId")
    )
);
