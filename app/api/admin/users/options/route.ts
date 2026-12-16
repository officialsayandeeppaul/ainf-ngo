import { Role } from "@prisma/client";
import { contactLine } from "@/lib/account-contact";
import { guardApi } from "@/lib/auth/guard";
import { db } from "@/lib/db";
import { noStore } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMIT = 10;

function memberLabel(user: {
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  applicationNo?: string | null;
  aadhaarLast4?: string | null;
}) {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ");
  return name || contactLine(user);
}

/** Lightweight member picker for admin filters — never returns more than 10 rows. */
export const GET = noStore(async function GET(request: Request) {
  const guard = await guardApi({ required: Role.SUPER_ADMIN, limiter: "adminRead" });
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const limit = Math.min(LIMIT, Math.max(1, Number(url.searchParams.get("limit") ?? LIMIT) || LIMIT));

  const users = await db.user.findMany({
    where: q
      ? {
          OR: [
            { email: { contains: q, mode: "insensitive" } },
            { firstName: { contains: q, mode: "insensitive" } },
            { lastName: { contains: q, mode: "insensitive" } },
            { phone: { contains: q, mode: "insensitive" } },
            { applicationNo: { contains: q, mode: "insensitive" } },
            { aadhaarLast4: { contains: q, mode: "insensitive" } },
            { designation: { contains: q, mode: "insensitive" } },
            { membershipCard: { is: { regNo: { contains: q, mode: "insensitive" } } } },
          ],
        }
      : undefined,
    select: {
      id: true,
      email: true,
      phone: true,
      applicationNo: true,
      aadhaarLast4: true,
      firstName: true,
      lastName: true,
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { email: "asc" }],
    take: limit,
  });

  return Response.json({
    options: users.map((user) => ({
      value: user.id,
      label: memberLabel(user),
      hint: contactLine(user),
    })),
  });
});
