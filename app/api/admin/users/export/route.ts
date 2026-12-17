import { Role, UserStatus } from "@prisma/client";
import { z } from "zod";
import { exportMembersSpreadsheet } from "@/lib/admin-user-export";
import { AuditAction, recordAudit } from "@/lib/audit";
import { guardApi } from "@/lib/auth/guard";
import { env } from "@/lib/env";
import { contextFromRequest } from "@/lib/request-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  format: z.enum(["xlsx", "csv"]).default("xlsx"),
  cols: z.string().max(500).optional(),
  designation: z.string().max(40).optional(),
  role: z.enum(["ALL", Role.USER, Role.VERIFIED_USER, Role.SUPER_ADMIN]).optional(),
  status: z.enum(["ALL", UserStatus.ACTIVE, UserStatus.SUSPENDED, UserStatus.BANNED]).optional(),
  verified: z.enum(["ALL", "VERIFIED_ONLY", "UNVERIFIED_ONLY"]).optional(),
  q: z.string().max(120).optional(),
});

/** Allows a super admin to export customized, styled Excel (.xlsx) or CSV member sheets. */
export async function GET(request: Request) {
  const guard = await guardApi({ required: Role.SUPER_ADMIN, limiter: "adminRead" });
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    format: url.searchParams.get("format") ?? undefined,
    cols: url.searchParams.get("cols") ?? undefined,
    designation: url.searchParams.get("designation") ?? undefined,
    role: url.searchParams.get("role") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
    verified: url.searchParams.get("verified") ?? undefined,
    q: url.searchParams.get("q") ?? undefined,
  });

  if (!parsed.success) {
    return Response.json(
      { error: "invalid_export_query", message: "Invalid export filter parameters." },
      { status: 400 }
    );
  }

  const cols = parsed.data.cols ? parsed.data.cols.split(",").filter(Boolean) : undefined;
  const result = await exportMembersSpreadsheet({
    query: {
      format: parsed.data.format,
      cols,
      designation: parsed.data.designation,
      role: parsed.data.role,
      status: parsed.data.status,
      verified: parsed.data.verified,
      q: parsed.data.q,
    },
    appOrigin: env.NEXT_PUBLIC_APP_URL,
  });

  await recordAudit({
    action: AuditAction.UsersExported,
    actorUserId: guard.ctx.user.id,
    actorClerkId: guard.ctx.clerkId,
    actorRole: guard.ctx.role,
    targetType: "users_export",
    targetId: result.filename,
    context: contextFromRequest(request),
    metadata: {
      format: result.format,
      rowCount: result.rowCount,
      columns: result.columnKeys,
      designation: parsed.data.designation ?? "ALL",
      verified: parsed.data.verified ?? "ALL",
      status: parsed.data.status ?? "ALL",
    },
  });

  return new Response(new Uint8Array(result.buffer), {
    status: 200,
    headers: {
      "Content-Type": result.contentType,
      "Content-Disposition": `attachment; filename="${result.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Export-Row-Count": String(result.rowCount),
    },
  });
}
