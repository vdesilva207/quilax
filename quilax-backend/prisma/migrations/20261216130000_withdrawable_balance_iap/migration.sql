-- AlterEnum: IAP credits are distinct from bank deposits
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'IAP_CREDITS';

-- AlterTable: withdrawable bucket (IAP never cash-out)
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "withdrawableBalance" INTEGER NOT NULL DEFAULT 0;

-- Backfill: treat historical IAP-credited packs as non-withdrawable.
-- withdrawableBalance ≈ max(0, balance - sum(CREDITED IAP credits))
UPDATE "User" u
SET "withdrawableBalance" = GREATEST(
  0,
  u.balance - COALESCE((
    SELECT SUM(i."creditsGranted")
    FROM "IapPurchase" i
    WHERE i."userId" = u.id
      AND i.status = 'CREDITED'
  ), 0)
);
