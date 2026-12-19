import { Role } from "@prisma/client";
import { formatAadhaar, openAadhaar } from "@/lib/aadhaar-vault";
import { AuditAction, recordAudit } from "@/lib/audit";
import { guardApi } from "@/lib/auth/guard";
import { db } from "@/lib/db";
import { hashAadhaar } from "@/lib/member-auth";
import { contextFromRequest } from "@/lib/request-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * A super admin looks up a member's full Aadhaar number. Every look-up is in
 * the audit log. The number is only returned when it still matches the hash
 * sign-in uses, so what the admin sees is exactly what the member signs in with.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await guardApi({ required: Role.SUPER_ADMIN, limiter: "adminRead" });
  if (!guard.ok) return guard.response;
  const { id } = await params;

  const member = await db.user.findUnique({
    where: { id },
    select: { id: true, aadhaarHash: true, aadhaarLast4: true, aadhaarSealed: true },
  });
  if (!member) {
    return Response.json({ error: "not_found", message: "Member not found." }, { status: 404, headers: NO_STORE });
  }
  if (!member.aadhaarHash) {
    return Response.json(
      { error: "none", message: "No Aadhaar ID on file for this member." },
      { status: 404, headers: NO_STORE }
    );
  }

  const digits = openAadhaar(member.aadhaarSealed);
  if (!digits || hashAadhaar(digits) !== member.aadhaarHash) {
    return Response.json(
      {
        error: "not_stored",
        message: "Only the last 4 digits are on file. Enter the full Aadhaar ID once in Edit details to store it.",
      },
      { status: 409, headers: NO_STORE }
    );
  }

  await recordAudit({
    action: AuditAction.AadhaarRevealed,
    actorUserId: guard.ctx.user.id,
    actorClerkId: guard.ctx.clerkId,
    actorRole: guard.ctx.role,
    targetType: "user",
    targetId: member.id,
    context: contextFromRequest(request),
    metadata: { last4: member.aadhaarLast4 },
  });

  return Response.json({ ok: true, aadhaar: formatAadhaar(digits) }, { headers: NO_STORE });
}
