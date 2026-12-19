/**
 * Accounts left behind by a Clerk instance move.
 *
 * Mobile sign-ups are Clerk users whose id is stored on the member row. When
 * the site moves from the development Clerk instance to production, those ids
 * no longer exist in the instance the site now talks to: the member can neither
 * sign in (Clerk cannot check a password for an unknown user) nor sign up again
 * (the number is on file). Such a row is "moved": after a text code proves the
 * number, sign-up gives it a new Clerk user on the same row, so membership, role
 * and history stay. Members with their own stored password (sheet imports) and
 * placeholder ids never count as moved.
 */

/** Clerk's answer for a user id this instance has never had. */
export function isClerkNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { status?: unknown; errors?: { code?: unknown }[] };
  if (e.status === 404) return true;
  return Array.isArray(e.errors) && e.errors.some((item) => item?.code === "resource_not_found");
}

export async function isMovedClerkAccount(
  users: { getUser(userId: string): Promise<unknown> },
  account: { clerkId: string; passwordHash?: string | null }
): Promise<boolean> {
  if (account.passwordHash || !account.clerkId.startsWith("user_")) return false;
  try {
    await users.getUser(account.clerkId);
    return false;
  } catch (error) {
    return isClerkNotFound(error);
  }
}

export const MOVED_ACCOUNT_MESSAGE =
  "Sign-in moved to our new system. Choose Sign up, enter this mobile number and the text code, and set a new password. Your membership and history stay.";
