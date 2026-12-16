/**
 * Signed HttpOnly session & setup tokens for directly-added / imported AINF members.
 *
 * Uses Web Crypto (`crypto.subtle`) with zero Node-only imports so Edge/Node proxy
 * (`proxy.ts`) and Node route handlers share the exact same verification logic.
 */

export const LOCAL_SESSION_COOKIE = "ainf_session";
export const LOCAL_SESSION_MAX_AGE = 30 * 24 * 60 * 60;
export const SETUP_TOKEN_MAX_AGE = 15 * 60;

export type LocalSessionPayload = {
  uid: string;
  sv: number;
  purpose: "session";
  exp: number;
};

export type PasswordSetupPayload = {
  uid: string;
  sv: number;
  purpose: "force_pw";
  exp: number;
};

type TokenPayload = LocalSessionPayload | PasswordSetupPayload;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function portalSessionSecret(): string {
  return process.env.CLERK_SECRET_KEY || process.env.PAN_HASH_SALT || "dev-local-session";
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array | null {
  try {
    const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (value.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(`ainf-portal-token\0${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function signPayload(payload: TokenPayload, secret: string): Promise<string> {
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await hmacKey(secret);
  const sig = new Uint8Array(await globalThis.crypto.subtle.sign("HMAC", key, encoder.encode(body)));
  return `${body}.${toBase64Url(sig)}`;
}

async function verifyToken<T extends TokenPayload>(
  token: string | null | undefined,
  secret: string,
  expectedPurpose: T["purpose"],
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<T | null> {
  if (!token || typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot === token.length - 1) return null;
  const body = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  if (!body || !sigB64 || sigB64.includes(".")) return null;

  const sigBytes = fromBase64Url(sigB64);
  if (!sigBytes || sigBytes.length !== 32) return null;

  const key = await hmacKey(secret);
  const sigCopy = new Uint8Array(sigBytes.length);
  sigCopy.set(sigBytes);
  const valid = await globalThis.crypto.subtle.verify("HMAC", key, sigCopy, encoder.encode(body));
  if (!valid) return null;

  const rawJson = fromBase64Url(body);
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(decoder.decode(rawJson)) as Partial<T>;
    if (
      !parsed ||
      parsed.purpose !== expectedPurpose ||
      typeof parsed.uid !== "string" ||
      !parsed.uid ||
      typeof parsed.sv !== "number" ||
      !Number.isInteger(parsed.sv) ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= nowSeconds
    ) {
      return null;
    }
    return parsed as T;
  } catch {
    return null;
  }
}

export function createLocalSessionToken(
  input: { uid: string; sv: number },
  secret = portalSessionSecret(),
  ttlSeconds = LOCAL_SESSION_MAX_AGE,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<string> {
  return signPayload(
    { uid: input.uid, sv: input.sv, purpose: "session", exp: nowSeconds + ttlSeconds },
    secret
  );
}

export function verifyLocalSessionToken(
  token: string | null | undefined,
  secret = portalSessionSecret(),
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<LocalSessionPayload | null> {
  return verifyToken<LocalSessionPayload>(token, secret, "session", nowSeconds);
}

export function createPasswordSetupToken(
  input: { uid: string; sv: number },
  secret = portalSessionSecret(),
  ttlSeconds = SETUP_TOKEN_MAX_AGE,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<string> {
  return signPayload(
    { uid: input.uid, sv: input.sv, purpose: "force_pw", exp: nowSeconds + ttlSeconds },
    secret
  );
}

export function verifyPasswordSetupToken(
  token: string | null | undefined,
  secret = portalSessionSecret(),
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<PasswordSetupPayload | null> {
  return verifyToken<PasswordSetupPayload>(token, secret, "force_pw", nowSeconds);
}
