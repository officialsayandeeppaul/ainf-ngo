-- Support directly-added sheet members (Aadhaar/mobile login, temporary password setup,
-- designation/application tracking) and allow non-unique printed sheet registration numbers on cards.

ALTER TABLE "User"
  ADD COLUMN "applicationNo" TEXT,
  ADD COLUMN "aadhaarHash" TEXT,
  ADD COLUMN "aadhaarLast4" TEXT,
  ADD COLUMN "designation" TEXT,
  ADD COLUMN "passwordHash" TEXT,
  ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX "User_applicationNo_key" ON "User"("applicationNo");
CREATE INDEX "User_phone_idx" ON "User"("phone");
CREATE INDEX "User_aadhaarHash_idx" ON "User"("aadhaarHash");

DROP INDEX IF EXISTS "MembershipCard_regNo_key";
CREATE INDEX "MembershipCard_regNo_idx" ON "MembershipCard"("regNo");
