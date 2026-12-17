import { Role } from "@prisma/client";
import { z } from "zod";
import { createMemberByAdmin, MANUAL_DESIGNATIONS } from "@/lib/admin-user-create";
import { guardApi } from "@/lib/auth/guard";
import { contextFromRequest } from "@/lib/request-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  firstName: z.string().trim().min(1, "Enter the member's full name.").max(80),
  lastName: z.string().trim().max(60).optional(),
  fatherName: z.string().trim().max(80).optional(),
  address: z.string().trim().max(120).optional(),
  email: z.string().trim().max(160).optional(),
  phone: z.string().trim().max(24).optional(),
  aadhaar: z.string().trim().max(24).optional(),
  applicationNo: z.string().trim().max(32).optional(),
  regNo: z.string().trim().max(24).optional(),
  designation: z.enum(MANUAL_DESIGNATIONS).optional(),
  verified: z.boolean().optional(),
  issueCard: z.boolean().optional(),
  validFrom: z.string().trim().max(20).optional(),
  validUpto: z.string().trim().max(20).optional(),
  tempPassword: z.string().trim().max(72).optional(),
  featuredOnTeam: z.boolean().optional(),
});

/** Allows a super admin to manually create and verify a member account with optional ID card and temp password. */
export async function POST(request: Request) {
  const guard = await guardApi({ required: Role.SUPER_ADMIN, limiter: "adminMutation" });
  if (!guard.ok) return guard.response;

  let input: z.infer<typeof createSchema>;
  try {
    input = createSchema.parse(await request.json());
  } catch (error) {
    const message =
      error instanceof z.ZodError ? (error.issues[0]?.message ?? "Invalid member details.") : "Invalid member details.";
    return Response.json({ error: "invalid_input", message }, { status: 400 });
  }

  const result = await createMemberByAdmin({
    input,
    actor: {
      userId: guard.ctx.user.id,
      clerkId: guard.ctx.clerkId,
      role: guard.ctx.role,
    },
    context: contextFromRequest(request),
  });

  if (!result.ok) {
    return Response.json({ error: result.error, message: result.message }, { status: result.status });
  }

  return Response.json({ ok: true, user: result.user }, { status: 201 });
}
