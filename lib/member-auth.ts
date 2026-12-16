import { randomBytes, scrypt as scryptCallback, scryptSync, timingSafeEqual } from "node:crypto";
import { hmacSha256Hex } from "./crypto";
import { env } from "./env";
import { e164India, indianMobile, mobileAccountEmail } from "./mobile-auth";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

export const DEFAULT_MEMBER_TEMP_PASSWORD = process.env.AINF_MEMBER_TEMP_PASSWORD?.trim() || "Ainf@2026";

function aadhaarSalt(): string {
  return env.PAN_HASH_SALT || env.CLERK_SECRET_KEY || "dev-aadhaar-salt";
}

export function memberAccountEmail(applicationNo: string): string {
  return `app-${applicationNo.trim().toLowerCase()}@member.theainf.in`;
}

export function memberPlaceholderClerkId(applicationNo: string): string {
  return `sheet_app_${applicationNo.trim().toLowerCase()}`;
}

/** Normalizes Aadhaar digits (12 standard digits, or 11–13 if recorded in sheet). */
export function normalizeAadhaarDigits(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  return /^\d{11,13}$/.test(digits) ? digits : null;
}

export function hashAadhaar(digits: string): string {
  return hmacSha256Hex(aadhaarSalt(), `aadhaar:${digits}`);
}

export type ParsedLoginIdentifier = {
  phone10s: string[];
  aadhaars: string[];
  regNo: string | null;
};

/**
 * Parses a login identifier entered by a member:
 * - Mobile number (10 digits, optional 0 or +91/91 prefix)
 * - Aadhaar ID (12 digits, or 11/13 digits from sheet; strips spaces/dashes)
 * - Sheet Registration No. (AINF...) as fallback when a member has neither phone nor Aadhaar
 */
export function parseLoginIdentifier(raw: string): ParsedLoginIdentifier {
  const clean = raw.trim();
  if (!clean) return { phone10s: [], aadhaars: [], regNo: null };

  if (/^AINF\d{5,10}$/i.test(clean)) {
    return { phone10s: [], aadhaars: [], regNo: clean.toUpperCase() };
  }

  const digits = clean.replace(/\D/g, "");
  const phone10s = new Set<string>();
  const aadhaars = new Set<string>();

  if (clean.startsWith("+")) {
    const mobile = indianMobile(clean);
    if (mobile) phone10s.add(mobile);
    return { phone10s: [...phone10s], aadhaars: [], regNo: null };
  }

  if (digits.length === 10) {
    const mobile = indianMobile(digits);
    if (mobile) phone10s.add(mobile);
  } else if (digits.length === 12) {
    aadhaars.add(digits);
    // A 12-digit number starting with 91[6-9]... could be either an Aadhaar ID
    // (like 918043098676) or a 91-prefixed mobile number — check both.
    const mobile = indianMobile(digits);
    if (mobile) phone10s.add(mobile);
  } else if (digits.length === 11) {
    aadhaars.add(digits);
    if (digits.startsWith("0")) {
      const mobile = indianMobile(digits);
      if (mobile) phone10s.add(mobile);
    }
  } else if (digits.length === 13) {
    aadhaars.add(digits);
  }

  return {
    phone10s: [...phone10s],
    aadhaars: [...aadhaars],
    regNo: null,
  };
}

export function loginLookupWhere(parsed: ParsedLoginIdentifier) {
  const or: Array<Record<string, unknown>> = [];
  for (const phone10 of parsed.phone10s) {
    or.push({ phone: e164India(phone10) });
    or.push({ email: mobileAccountEmail(phone10) });
  }
  for (const aadhaar of parsed.aadhaars) {
    or.push({ aadhaarHash: hashAadhaar(aadhaar) });
  }
  if (parsed.regNo) {
    or.push({ membershipCard: { is: { regNo: parsed.regNo } } });
  }
  return or;
}

export function hashMemberPassword(plain: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(plain, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString("hex")}`;
}

export async function hashMemberPasswordAsync(plain: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await new Promise<Buffer>((resolve, reject) => {
    scryptCallback(plain, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString("hex")}`;
}

export function verifyMemberPassword(plain: string, stored: string | null | undefined): boolean {
  if (!stored || !plain) return false;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const hashHex = parts[5];
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p) || !salt || !hashHex) {
    return false;
  }
  try {
    const expected = Buffer.from(hashHex, "hex");
    if (expected.length !== SCRYPT_KEYLEN) return false;
    const derived = scryptSync(plain, salt, SCRYPT_KEYLEN, { N: n, r, p });
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function maskAadhaarLast4(last4: string | null | undefined): string | null {
  if (!last4) return null;
  return `•••• •••• ${last4}`;
}
