-- Full Aadhaar digits, AES-256-GCM sealed by lib/aadhaar-vault.ts. Additive and nullable.
ALTER TABLE "User" ADD COLUMN "aadhaarSealed" TEXT;
