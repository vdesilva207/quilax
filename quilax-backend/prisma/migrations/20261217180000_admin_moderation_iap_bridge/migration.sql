-- Admin moderation + Identity bridge support
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "moderationReviewedAt" TIMESTAMP(3);
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "hiddenReason" TEXT;

CREATE TABLE IF NOT EXISTS "PostReport" (
    "id" SERIAL NOT NULL,
    "postId" INTEGER NOT NULL,
    "reporterId" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PostReport_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PostReport_postId_idx" ON "PostReport"("postId");
CREATE INDEX IF NOT EXISTS "PostReport_reporterId_idx" ON "PostReport"("reporterId");
CREATE INDEX IF NOT EXISTS "PostReport_createdAt_idx" ON "PostReport"("createdAt");
CREATE INDEX IF NOT EXISTS "Post_moderationReviewedAt_idx" ON "Post"("moderationReviewedAt");

DO $$ BEGIN
  ALTER TABLE "PostReport" ADD CONSTRAINT "PostReport_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PostReport" ADD CONSTRAINT "PostReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
