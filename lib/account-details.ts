import { isMobileAccountEmail } from "@/lib/account-contact";

/**
 * The details a signed-in member's public forms are filled with and locked to
 * (ainf-page-boot.js): name, email, mobile. The contact and donation endpoints
 * apply the same values, so a gift or message from a signed-in member is filed
 * under the account whatever the browser sends.
 *
 * A detail the account lacks stays whatever the visitor typed: mobile sign-ups
 * have a placeholder email that receives nothing, and some accounts have no
 * mobile on file.
 */

export type AccountDetailsSource = {
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 10-digit Indian mobile from a stored number (+91…, 91…, 0…, or 10 digits), or null. */
function localMobile(stored: string | null): string | null {
  if (!stored) return null;
  const digits = stored.replace(/\D/g, "").replace(/^0+/, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? local : null;
}

/** The account's usable details; "" for any it does not have. Phone is 10 digits. */
export function accountDetails(user: AccountDetailsSource): { name: string; email: string; phone: string } {
  const name = [user.firstName, user.lastName]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ")
    .slice(0, 80);
  const email = user.email.trim().toLowerCase();
  return {
    name: name.length >= 2 ? name : "",
    email: !isMobileAccountEmail(email) && EMAIL.test(email) ? email : "",
    phone: localMobile(user.phone) ?? "",
  };
}

/**
 * The typed form values with the account's details laid over them. The phone
 * keeps the shape the caller gives (10 digits or +91…): the account's number is
 * returned as 10 digits, for the caller's own normalising.
 */
export function withAccountDetails<T extends { name: string; email: string; phone: string | null }>(
  typed: T,
  user: AccountDetailsSource | null | undefined
): T {
  if (!user) return typed;
  const account = accountDetails(user);
  return {
    ...typed,
    name: account.name || typed.name,
    email: account.email || typed.email,
    phone: account.phone || typed.phone,
  };
}
