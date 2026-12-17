import { beforeEach, describe, expect, it, vi } from "vitest";
import { Role } from "@prisma/client";

const h = vi.hoisted(() => ({
  existingUser: null as Record<string, unknown> | null,
  conflictUser: null as { id: string } | null,
  conflictCard: null as { id: string; userId: string } | null,
  userUpdates: [] as Array<{ where: unknown; data: Record<string, unknown> }>,
  tierUpserts: [] as Array<{ slug: string }>,
  audit: vi.fn(async () => {}),
  revalidate: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string; applicationNo?: string } }) => {
        if (where.id !== undefined) return h.existingUser;
        if (where.email !== undefined || where.applicationNo !== undefined) return h.conflictUser;
        return null;
      }),
      update: vi.fn(async ({ where, data }: { where: unknown; data: Record<string, unknown> }) => {
        h.userUpdates.push({ where, data });
        return {
          id: "usr_1",
          firstName: data.firstName ?? h.existingUser?.firstName ?? null,
          lastName: data.lastName ?? null,
          designation: data.designation ?? h.existingUser?.designation ?? null,
          featuredOnTeam: data.featuredOnTeam ?? h.existingUser?.featuredOnTeam ?? false,
        };
      }),
    },
    membershipCard: {
      findFirst: vi.fn(async () => h.conflictCard),
    },
    membershipTier: {
      upsert: vi.fn(async ({ where }: { where: { slug: string } }) => {
        h.tierUpserts.push(where);
        return { id: `tier_${where.slug}` };
      }),
    },
  },
}));
vi.mock("@/lib/audit", async () => {
  const actual = await vi.importActual<typeof import("@/lib/audit-actions")>("@/lib/audit-actions");
  return { AuditAction: actual.AuditAction, recordAudit: h.audit };
});

import { AuditAction } from "@/lib/audit-actions";
import { formatIstDateIso, updateMemberDetailsByAdmin } from "@/lib/admin-user-update";

const actor = { userId: "admin_1", clerkId: "clerk_admin_1", role: Role.SUPER_ADMIN };
const context = { ip: "127.0.0.1", userAgent: "vitest", requestId: "req-edit" };

beforeEach(() => {
  h.existingUser = {
    id: "usr_1",
    firstName: "SAIMAN",
    lastName: "MARANDI",
    fatherName: "GURDHA MARANDI",
    address: "JHARKHAND",
    designation: "MEMBER",
    phone: null,
    aadhaarHash: "old_hash",
    aadhaarLast4: "7407",
    email: "app-811538@member.theainf.in",
    applicationNo: "811538",
    featuredOnTeam: false,
    membershipTierId: "tier_member",
    membershipPeriodStartedAt: new Date("2026-11-24T00:00:00.000Z"),
    membershipExpiresAt: new Date("2031-11-24T18:29:59.999Z"),
    membershipCard: {
      regNo: "AINF009586",
      issuedAt: new Date("2026-11-24T00:00:00.000Z"),
      expiresAt: new Date("2031-11-24T18:29:59.999Z"),
    },
  };
  h.conflictUser = null;
  h.conflictCard = null;
  h.userUpdates = [];
  h.tierUpserts = [];
  h.audit.mockClear();
  h.revalidate.mockClear();
});

describe("formatIstDateIso", () => {
  it("formats India-aligned UTC date endpoints back into clean YYYY-MM-DD strings", () => {
    expect(formatIstDateIso(new Date("2031-11-24T18:29:59.999Z"))).toBe("2031-11-24");
    expect(formatIstDateIso(new Date("2026-07-12T00:00:00.000Z"))).toBe("2026-07-12");
    expect(formatIstDateIso(null)).toBe("");
  });
});

describe("updateMemberDetailsByAdmin", () => {
  it("rejects bad mobile/Aadhaar/Regd No/dates and returns 409 on duplicate conflicts", async () => {
    const badPhone = await updateMemberDetailsByAdmin({
      targetUserId: "usr_1",
      input: { firstName: "SAIMAN MARANDI", phone: "1234" },
      actor,
      context,
    });
    expect(badPhone).toMatchObject({ ok: false, status: 400, error: "invalid_phone" });

    const badReg = await updateMemberDetailsByAdmin({
      targetUserId: "usr_1",
      input: { firstName: "SAIMAN MARANDI", regNo: "BAD" },
      actor,
      context,
    });
    expect(badReg).toMatchObject({ ok: false, status: 400, error: "invalid_reg_no" });

    h.conflictUser = { id: "other_user" };
    const dupEmail = await updateMemberDetailsByAdmin({
      targetUserId: "usr_1",
      input: { firstName: "SAIMAN MARANDI", email: "taken@theainf.in" },
      actor,
      context,
    });
    expect(dupEmail).toMatchObject({ ok: false, status: 409, error: "duplicate_email" });

    h.conflictUser = null;
    h.conflictCard = { id: "c2", userId: "other_user" };
    const dupCard = await updateMemberDetailsByAdmin({
      targetUserId: "usr_1",
      input: { firstName: "SAIMAN MARANDI", regNo: "AINF009587" },
      actor,
      context,
    });
    expect(dupCard).toMatchObject({ ok: false, status: 409, error: "duplicate_reg_no" });
  });

  it("fills missing mobile, preserves existing Aadhaar when blank, syncs tier/card on promotion, and audits changes", async () => {
    const res = await updateMemberDetailsByAdmin({
      targetUserId: "usr_1",
      input: {
        firstName: "SAIMAN",
        lastName: "MARANDI",
        fatherName: "GURDHA MARANDI",
        address: "DUMKA, JHARKHAND",
        designation: "HEAD OBSERVER",
        phone: "9876543210",
        aadhaar: "",
        regNo: "AINF009586",
        validFrom: "2026-11-24",
        validUpto: "2032-11-24",
        featuredOnTeam: true,
      },
      actor,
      context,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.changedFields).toEqual(
      expect.arrayContaining(["address", "designation", "phone", "validUpto", "featuredOnTeam"])
    );
    expect(h.tierUpserts).toEqual([{ slug: "head-observer" }]);

    const updateData = h.userUpdates[0]!.data;
    expect(updateData.phone).toBe("+919876543210");
    // Blank aadhaar input leaves existing Aadhaar untouched
    expect(updateData.aadhaarHash).toBeUndefined();
    expect(updateData.featuredOnTeam).toBe(true);
    expect(updateData.membershipCard).toMatchObject({
      update: {
        tierName: "HEAD OBSERVER",
        badge: "Head Observer",
      },
    });
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AuditAction.UserUpdated,
        targetId: "usr_1",
      })
    );
    expect(h.revalidate).toHaveBeenCalledWith("/admin/crm/usr_1");
  });

  it("creates a MembershipCard when assigning an explicit Regd No to a cardless member", async () => {
    h.existingUser!.membershipCard = null;
    const res = await updateMemberDetailsByAdmin({
      targetUserId: "usr_1",
      input: {
        firstName: "SAIMAN",
        regNo: "AINF009999",
        validFrom: "2026-12-17",
        validUpto: "2031-12-17",
      },
      actor,
      context,
    });

    expect(res.ok).toBe(true);
    expect(h.userUpdates).toHaveLength(2);
    expect(h.userUpdates[1]!.data.membershipCard).toMatchObject({
      create: {
        regNo: "AINF009999",
        frontPath: "/ilove-pdf/AINF009999/front.svg",
      },
    });
  });
});
