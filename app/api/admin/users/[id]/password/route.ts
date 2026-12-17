import { Role } from "@prisma/client";
import { z } from "zod";
import { AuditAction, recordAudit } from "@/lib/audit";
import { guardApi } from "@/lib/auth/guard";
import { db } from "@/lib/db";
import { DEFAULT_MEMBER_TEMP_PASSWORD, hashMemberPasswordAsync } from "@/lib/member-auth";
import { passwordOk } from "@/lib/mobile-auth";
import { contextFromRequest } from "@/lib/request-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  tempPassword: z.string().min(8).max(72).optional(),
});

/** Allows a super admin to issue or reset a temporary password for a member account. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await guardApi({ required: Role.SUPER_ADMIN, limiter: "adminMutation" });
  if (!guard.ok) return guard.response;
  const { id } = await params;

  let input: z.infer<typeof schema>;
  try {
    input = schema.parse(await request.json().catch(() => ({})));
  } catch {
    return Response.json(
      { error: "invalid_input", message: "Use at least 8 characters, with a letter and a number." },
      { status: 400 }
    );
  }

  const tempPassword = input.tempPassword?.trim() || DEFAULT_MEMBER_TEMP_PASSWORD;
  if (!passwordOk(tempPassword)) {
    return Response.json(
      { error: "invalid_input", message: "Use at least 8 characters, with a letter and a number." },
      { status: 400 }
    );
  }

  const target = await db.user.findUnique({ where: { id } });
  if (!target) {
    return Response.json({ error: "not_found", message: "User not found." }, { status: 404 });
  }
  if (target.role === Role.SUPER_ADMIN) {
    return Response.json(
      { error: "forbidden", message: "Super admin passwords cannot be reset from this tool." },
      { status: 403 }
    );
  }

  await db.user.update({
    where: { id: target.id },
    data: {
      passwordHash: await hashMemberPasswordAsync(tempPassword),
      mustChangePassword: true,
      sessionVersion: { increment: 1 },
    },
  });

  await recordAudit({
    action: AuditAction.UserUpdated,
    actorUserId: guard.ctx.user.id,
    actorClerkId: guard.ctx.clerkId,
    actorRole: guard.ctx.role,
    targetType: "user",
    targetId: target.id,
    context: contextFromRequest(request),
    metadata: { source: "admin_temp_password_reset" },
  });

  return Response.json({ ok: true, tempPassword });
}
