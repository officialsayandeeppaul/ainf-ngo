import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { env } from "./env";

/**
 * Full Aadhaar numbers, kept encrypted so a super admin can look one up.
 *
 * Sign-in only needs `aadhaarHash` (one-way) and the dossier shows
 * `aadhaarLast4`; the full number lives only in `aadhaarSealed`, AES-256-GCM
 * encrypted, opened on an explicit, audited request (POST
 * /api/admin/users/[id]/aadhaar). The key is derived from PAN_HASH_SALT, which
 * is already permanent: changing it would break every Aadhaar sign-in hash too.
 * It is deliberately not derived from CLERK_SECRET_KEY, which changes with the
 * Clerk instance.
 *
 * Format: `v1.<iv>.<tag>.<ciphertext>` (base64url), so a later key can sit
 * beside this one.
 */

const VERSION = "v1";

function vaultKey(salt = env.PAN_HASH_SALT): Buffer | null {
  if (!salt) return null;
  return Buffer.from(hkdfSync("sha256", salt, "ainf-aadhaar-vault", `aadhaar:${VERSION}`, 32));
}

/** Encrypted form of normalised Aadhaar digits, or null when no key is configured. */
export function sealAadhaar(digits: string, salt?: string): string | null {
  const key = vaultKey(salt);
  if (!key || !/^\d{11,13}$/.test(digits)) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(digits, "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

/** The digits, or null when absent, tampered with, or sealed under another key. */
export function openAadhaar(sealed: string | null | undefined, salt?: string): string | null {
  if (!sealed) return null;
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || !body) return null;
  const key = vaultKey(salt);
  if (!key) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const digits = Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
    return /^\d{11,13}$/.test(digits) ? digits : null;
  } catch {
    return null;
  }
}

/** "1234 5678 9012"; sheet numbers of 11 or 13 digits are grouped the same way from the left. */
export function formatAadhaar(digits: string): string {
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ");
}
