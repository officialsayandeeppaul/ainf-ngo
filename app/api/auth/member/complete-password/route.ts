import { NextResponse } from "next/server";
import { UserStatus } from "@prisma/client";
import { z } from "zod";
import { AuditAction, recordAudit } from "@/lib/audit";
import { guardApi } from "@/lib/auth/guard";
import { db } from "@/lib/db";
import { isDatabaseConfigured } from "@/lib/env";
import {
  createLocalSessionToken,
  portalSessionSecret,
  verifyPasswordSetupToken,
} from "@/lib/local-session-token";
import { hashMemberPasswordAsync, verifyMemberPassword } from "@/lib/member-auth";
import { passwordOk } from "@/lib/mobile-auth";
import { checkRateLimit, rateLimitResponse } from "@/lib/ratelimit";
import { contextFromRequest } from "@/lib/request-context";
import { withLocalSessionCookie } from "@/lib/session-cookie";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  setupToken: z.string().trim().min(10).max(512).optional(),
  currentPassword: z.string().min(1).max(72).optional(),
  newPassword: z.string().min(8).max(72),
});

export async function POST(request: Request) {
  if (!isDatabaseConfigured) {
    return NextResponse.json({ error: "not_configured", message: "Database is not configured." }, { status: 503 });
  }

  const context = contextFromRequest(request);
  const limit = await checkRateLimit("auth", `member-pw:${context.ip}`);
  if (!limit.success) return rateLimitResponse(limit, "auth");

  let input: z.infer<typeof schema>;
  try {
    input = schema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "invalid_input", message: "Use at least 8 characters, with a letter and a number." },
      { status: 400 }
    );
  }

  if (!passwordOk(input.newPassword)) {
    return NextResponse.json(
      { error: "invalid_input", message: "Use at least 8 characters, with a letter and a number." },
      { status: 400 }
    );
  }

  let targetUserId: string | null = null;
  let viaSetupToken = false;

  if (input.setupToken) {
    const parsed = await verifyPasswordSetupToken(input.setupToken, portalSessionSecret());
    if (!parsed) {
      return NextResponse.json(
        { error: "expired", message: "That setup session expired. Sign in again with your temporary password." },
        { status: 401 }
      );
    }
    const found = await db.user.findUnique({ where: { id: parsed.uid } });
    if (!found || found.sessionVersion !== parsed.sv) {
      return NextResponse.json(
        { error: "expired", message: "That setup session is no longer valid. Sign in again." },
        { status: 401 }
      );
    }
    targetUserId = found.id;
    viaSetupToken = true;
  } else {
    const guard = await guardApi({ allowPasswordSetup: true, limiter: "auth" });
    if (!guard.ok) return guard.response;
    targetUserId = guard.ctx.user.id;
  }

  const user = await db.user.findUnique({ where: { id: targetUserId } });
  if (!user) {
    return NextResponse.json({ error: "not_found", message: "Account not found." }, { status: 404 });
  }
  if (user.status === UserStatus.BANNED) {
    return NextResponse.json({ error: "banned", message: "This account is closed." }, { status: 403 });
  }

  if (!viaSetupToken && !user.mustChangePassword) {
    if (!input.currentPassword || !verifyMemberPassword(input.currentPassword, user.passwordHash)) {
      return NextResponse.json(
        { error: "invalid_current", message: "Current password does not match." },
        { status: 401 }
      );
    }
  }

  if (user.passwordHash && verifyMemberPassword(input.newPassword, user.passwordHash)) {
    return NextResponse.json(
      {
        error: "same_password",
        message: user.mustChangePassword
          ? "Choose a new personal password different from the temporary password."
          : "Choose a new password different from your current password.",
      },
      { status: 400 }
    );
  }

  const nextHash = await hashMemberPasswordAsync(input.newPassword);
  const updated = await db.user.update({
    where: { id: user.id },
    data: {
      passwordHash: nextHash,
      mustChangePassword: false,
      sessionVersion: { increment: 1 },
    },
  });

  const sessionToken = await createLocalSessionToken(
    { uid: updated.id, sv: updated.sessionVersion },
    portalSessionSecret()
  );

  await recordAudit({
    action: AuditAction.UserUpdated,
    actorUserId: updated.id,
    actorClerkId: updated.clerkId,
    actorRole: updated.role,
    targetType: "user",
    targetId: updated.id,
    context,
    metadata: {
      source: user.mustChangePassword ? "member_first_password_setup" : "member_password_changed",
    },
  });

  return withLocalSessionCookie(
    NextResponse.json({
      ok: true,
      suspended: updated.status !== UserStatus.ACTIVE,
    }),
    sessionToken
  );
}
