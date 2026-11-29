-- Bootstrap AdminAccess when missing (soft-launch panel secret).
-- Hash of the established ops secret; plaintext never stored.
-- Safe to re-run: only inserts when the table is empty.
INSERT INTO "AdminAccess" ("secretPassword", "createdBy", "createdAt", "updatedAt")
SELECT
  '$2b$10$CiqLVyXZO2sTYrJhb20PP.YlLd54UzO.8QeE2ugsP4yBB1E.kjasG',
  1,
  NOW(),
  NOW()
WHERE NOT EXISTS (SELECT 1 FROM "AdminAccess" LIMIT 1);
