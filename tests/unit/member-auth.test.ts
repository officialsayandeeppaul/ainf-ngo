import { describe, expect, it } from "vitest";
import {
  createLocalSessionToken,
  createPasswordSetupToken,
  verifyLocalSessionToken,
  verifyPasswordSetupToken,
} from "@/lib/local-session-token";
import {
  DEFAULT_MEMBER_TEMP_PASSWORD,
  hashAadhaar,
  hashMemberPassword,
  hashMemberPasswordAsync,
  loginLookupWhere,
  maskAadhaarLast4,
  memberAccountEmail,
  memberPlaceholderClerkId,
  normalizeAadhaarDigits,
  parseLoginIdentifier,
  verifyMemberPassword,
} from "@/lib/member-auth";

describe("local signed session & setup tokens", () => {
  const secret = "test-secret-for-unit-specs";

  it("signs and verifies a session token and rejects tampered/expired/wrong-purpose tokens", async () => {
    const token = await createLocalSessionToken({ uid: "usr_123", sv: 2 }, secret, 3600, 1_000_000);
    const verified = await verifyLocalSessionToken(token, secret, 1_000_100);
    expect(verified).toEqual({
      uid: "usr_123",
      sv: 2,
      purpose: "session",
      exp: 1_003_600,
    });

    // Expired
    expect(await verifyLocalSessionToken(token, secret, 1_003_600)).toBeNull();
    // Wrong secret
    expect(await verifyLocalSessionToken(token, "other-secret", 1_000_100)).toBeNull();
    // Tampered payload/signature
    const [head, sig] = token.split(".");
    expect(await verifyLocalSessionToken(`${head}.${sig?.slice(0, -1)}x`, secret, 1_000_100)).toBeNull();
    // Wrong purpose: setup token rejected by session verifier
    const setupToken = await createPasswordSetupToken({ uid: "usr_123", sv: 2 }, secret, 900, 1_000_000);
    expect(await verifyLocalSessionToken(setupToken, secret, 1_000_100)).toBeNull();
    expect(await verifyPasswordSetupToken(setupToken, secret, 1_000_100)).toMatchObject({
      uid: "usr_123",
      sv: 2,
      purpose: "force_pw",
    });
    expect(await verifyPasswordSetupToken(token, secret, 1_000_100)).toBeNull();
  });
});

describe("Aadhaar, mobile & regNo login parsing", () => {
  it("normalizes Aadhaar numbers including 11-13 digit sheet variants", () => {
    expect(normalizeAadhaarDigits("2345 6789 0123")).toBe("234567890123");
    expect(normalizeAadhaarDigits("2345-6789-0123")).toBe("234567890123");
    expect(normalizeAadhaarDigits("12345678901")).toBe("12345678901");
    expect(normalizeAadhaarDigits("1234567890123")).toBe("1234567890123");
    expect(normalizeAadhaarDigits("1234567890")).toBeNull();
    expect(normalizeAadhaarDigits("")).toBeNull();
  });

  it("parses mobile numbers, Aadhaar IDs (including 91-prefixed), and AINF regNos", () => {
    expect(parseLoginIdentifier("9876543210")).toEqual({
      phone10s: ["9876543210"],
      aadhaars: [],
      regNo: null,
    });
    expect(parseLoginIdentifier("+91 98765 43210")).toEqual({
      phone10s: ["9876543210"],
      aadhaars: [],
      regNo: null,
    });
    expect(parseLoginIdentifier("2345 6789 0123")).toEqual({
      phone10s: [],
      aadhaars: ["234567890123"],
      regNo: null,
    });
    // 12-digit Aadhaar starting with 91[6-9] checks both Aadhaar and mobile
    expect(parseLoginIdentifier("918043098676")).toEqual({
      phone10s: ["8043098676"],
      aadhaars: ["918043098676"],
      regNo: null,
    });
    // 11-digit sheet Aadhaar or 0-prefixed mobile
    expect(parseLoginIdentifier("09876543210")).toEqual({
      phone10s: ["9876543210"],
      aadhaars: ["09876543210"],
      regNo: null,
    });
    // 13-digit sheet Aadhaar
    expect(parseLoginIdentifier("1234567890123")).toEqual({
      phone10s: [],
      aadhaars: ["1234567890123"],
      regNo: null,
    });
    // Fallback Registration No.
    expect(parseLoginIdentifier("ainf009557")).toEqual({
      phone10s: [],
      aadhaars: [],
      regNo: "AINF009557",
    });
    expect(parseLoginIdentifier("not-an-id")).toEqual({
      phone10s: [],
      aadhaars: [],
      regNo: null,
    });
  });

  it("builds Prisma OR lookup filters cleanly", () => {
    const clauses = loginLookupWhere(parseLoginIdentifier("918043098676"));
    expect(clauses).toEqual([
      { phone: "+918043098676" },
      { email: "8043098676@mobile.theainf.in" },
      { aadhaarHash: hashAadhaar("918043098676") },
    ]);
    expect(loginLookupWhere(parseLoginIdentifier("AINF009557"))).toEqual([
      { membershipCard: { is: { regNo: "AINF009557" } } },
    ]);
  });

  it("hashes and verifies scrypt member passwords securely", async () => {
    const syncHash = hashMemberPassword(DEFAULT_MEMBER_TEMP_PASSWORD);
    const asyncHash = await hashMemberPasswordAsync("MySecret@2026");

    expect(syncHash.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(verifyMemberPassword(DEFAULT_MEMBER_TEMP_PASSWORD, syncHash)).toBe(true);
    expect(verifyMemberPassword("WrongPass1", syncHash)).toBe(false);
    expect(verifyMemberPassword("MySecret@2026", asyncHash)).toBe(true);
    expect(verifyMemberPassword("", asyncHash)).toBe(false);
    expect(verifyMemberPassword("MySecret@2026", "invalid-hash")).toBe(false);
  });

  it("formats deterministic synthetic member keys and masks Aadhaar last4", () => {
    expect(memberAccountEmail(" APP009557 ")).toBe("app-app009557@member.theainf.in");
    expect(memberPlaceholderClerkId("APP009557")).toBe("sheet_app_app009557");
    expect(maskAadhaarLast4("4321")).toBe("•••• •••• 4321");
    expect(maskAadhaarLast4(null)).toBeNull();
  });
});
