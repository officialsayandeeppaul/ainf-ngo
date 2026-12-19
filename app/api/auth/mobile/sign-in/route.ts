import { clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AuditAction, recordAudit } from "@/lib/audit";
import { isMovedClerkAccount, MOVED_ACCOUNT_MESSAGE } from "@/lib/clerk-moved";
import { db } from "@/lib/db";
import { isClerkConfigured, isDatabaseConfigured } from "@/lib/env";
import {
  createLocalSessionToken,
  createPasswordSetupToken,
  portalSessionSecret,
} from "@/lib/local-session-token";
import { loginLookupWhere, parseLoginIdentifier, verifyMemberPassword } from "@/lib/member-auth";
import { indianMobile } from "@/lib/mobile-auth";
import { ensureMobileUser } from "@/lib/mobile-user";
import { checkRateLimit, rateLimitResponse } from "@/lib/ratelimit";
import { contextFromRequest } from "@/lib/request-context";
import { clearLocalSessionCookie, withLocalSessionCookie } from "@/lib/session-cookie";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  identifier: z.string().trim().min(4).max(36).optional(),
  phone: z.string().trim().min(4).max(36).optional(),
  password: z.string().min(1).max(72),
  accountId: z.string().trim().min(1).max(64).optional(),
});

export async function POST(request: Request) {
  if (!isDatabaseConfigured) {
    return NextResponse.json({ error: "not_configured", message: "Sign-in database is not available." }, { status: 503 });
  }

  const context = contextFromRequest(request);
  const limit = await checkRateLimit("auth", `mobile-sign:${context.ip}`);
  if (!limit.success) return rateLimitResponse(limit, "auth");

  let input: z.infer<typeof schema>;
  try {
    input = schema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "invalid_input", message: "Enter your mobile number or Aadhaar ID and password." },
      { status: 400 }
    );
  }

  const rawIdentifier = (input.identifier ?? input.phone ?? "").trim();
  const parsed = parseLoginIdentifier(rawIdentifier);
  const whereOr = loginLookupWhere(parsed);
  if (whereOr.length === 0) {
    return NextResponse.json(
      { error: "invalid_input", message: "Enter a valid 10-digit mobile number or 12-digit Aadhaar ID." },
      { status: 400 }
    );
  }

  const candidates = await db.user.findMany({
    where: { OR: whereOr as never },
    select: {
      id: true,
      clerkId: true,
      firstName: true,
      lastName: true,
      phone: true,
      designation: true,
      address: true,
      passwordHash: true,
      mustChangePassword: true,
      sessionVersion: true,
      membershipCard: { select: { regNo: true } },
    },
    take: 15,
  });

  const filtered = input.accountId
    ? candidates.filter((candidate) => candidate.id === input.accountId)
    : candidates;

  if (filtered.length === 0) {
    return NextResponse.json(
      { error: "invalid", message: "Mobile number, Aadhaar ID, or password is wrong." },
      { status: 401 }
    );
  }

  const clerk = isClerkConfigured ? await clerkClient() : null;
  const matched: typeof filtered = [];
  let moved = false;

  for (const candidate of filtered) {
    if (candidate.passwordHash) {
      if (verifyMemberPassword(input.password, candidate.passwordHash)) {
        matched.push(candidate);
      }
      continue;
    }
    if (clerk && candidate.clerkId.startsWith("user_")) {
      try {
        const checked = await clerk.users.verifyPassword({
          userId: candidate.clerkId,
          password: input.password,
        });
        if (checked.verified) matched.push(candidate);
      } catch {
        // A wrong password, or an account made on the previous Clerk instance.
        if (await isMovedClerkAccount(clerk.users, candidate)) moved = true;
      }
    }
  }

  if (matched.length === 0 && moved) {
    return NextResponse.json({ error: "moved", message: MOVED_ACCOUNT_MESSAGE }, { status: 401 });
  }

  if (matched.length === 0) {
    return NextResponse.json(
      { error: "invalid", message: "Mobile number, Aadhaar ID, or password is wrong." },
      { status: 401 }
    );
  }

  if (matched.length > 1) {
    return NextResponse.json({
      ok: false,
      chooseAccount: true,
      accounts: matched.map((account) => ({
        id: account.id,
        name: [account.firstName, account.lastName].filter(Boolean).join(" ") || "Member",
        designation: account.designation || "MEMBER",
        regNo: account.membershipCard?.regNo ?? null,
        area: account.address ?? null,
      })),
    });
  }

  const account = matched[0]!;
  const memberName = [account.firstName, account.lastName].filter(Boolean).join(" ") || "Member";

  // Imported / local-password accounts authenticate through signed HttpOnly sessions.
  if (account.passwordHash) {
    if (account.mustChangePassword) {
      const setupToken = await createPasswordSetupToken(
        { uid: account.id, sv: account.sessionVersion },
        portalSessionSecret()
      );
      await recordAudit({
        action: AuditAction.UserUpdated,
        actorUserId: account.id,
        actorClerkId: account.clerkId,
        targetType: "user",
        targetId: account.id,
        context,
        metadata: { source: "member_temp_password_verified", regNo: account.membershipCard?.regNo ?? null },
      });
      return NextResponse.json({
        ok: true,
        requiresPasswordSetup: true,
        setupToken,
        memberName,
        regNo: account.membershipCard?.regNo ?? null,
      });
    }

    const sessionToken = await createLocalSessionToken(
      { uid: account.id, sv: account.sessionVersion },
      portalSessionSecret()
    );
    await recordAudit({
      action: AuditAction.UserUpdated,
      actorUserId: account.id,
      actorClerkId: account.clerkId,
      targetType: "user",
      targetId: account.id,
      context,
      metadata: {
        source: "member_sign_in",
        method: parsed.aadhaars.length > 0 && parsed.phone10s.length === 0 ? "aadhaar" : "mobile",
        regNo: account.membershipCard?.regNo ?? null,
      },
    });
    return withLocalSessionCookie(NextResponse.json({ ok: true, localSession: true }), sessionToken);
  }

  // Legacy Clerk-backed mobile accounts continue issuing a Clerk sign-in ticket.
  if (!clerk) {
    return NextResponse.json({ error: "not_configured", message: "Mobile sign-in is not available." }, { status: 503 });
  }
  const phone10 =
    (account.phone ? indianMobile(account.phone) : null) ?? parsed.phone10s[0] ?? null;
  if (phone10) {
    await ensureMobileUser({
      clerkId: account.clerkId,
      phone10,
      firstName: account.firstName,
    });
  }
  const ticket = await clerk.signInTokens.createSignInToken({
    userId: account.clerkId,
    expiresInSeconds: 120,
  });

  await recordAudit({
    action: AuditAction.UserUpdated,
    actorClerkId: account.clerkId,
    targetType: "user",
    targetId: account.clerkId,
    context,
    metadata: { source: "mobile_sign_in", phoneLast4: phone10 ? phone10.slice(-4) : null },
  });

  return clearLocalSessionCookie(NextResponse.json({ ok: true, ticket: ticket.token }));
}
