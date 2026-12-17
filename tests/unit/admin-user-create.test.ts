import { beforeEach, describe, expect, it, vi } from "vitest";
import { Role } from "@prisma/client";

const h = vi.hoisted(() => ({
  existingApp: null as { id: string } | null,
  existingEmail: null as { id: string } | null,
  existingCard: null as { id: string } | null,
  createdUserData: [] as Array<Record<string, unknown>>,
  tierUpserts: [] as Array<Record<string, unknown>>,
  ensureCard: vi.fn(async () => ({ regNo: "AINF-2026-0042", token: "tok_auto_0042" })),
  audit: vi.fn(async (_entry: { action: string }) => {}),
  revalidate: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { applicationNo?: string; email?: string } }) => {
        if (where.applicationNo !== undefined) return h.existingApp;
        if (where.email !== undefined) return h.existingEmail;
        return null;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        h.createdUserData.push(data);
        return {
          id: `usr_created_${h.createdUserData.length}`,
          applicationNo: data.applicationNo,
          email: data.email,
          firstName: data.firstName,
          lastName: data.lastName ?? null,
          role: data.role,
          designation: data.designation,
          featuredOnTeam: Boolean(data.featuredOnTeam),
        };
      }),
    },
    membershipCard: {
      findFirst: vi.fn(async () => h.existingCard),
    },
    membershipTier: {
      upsert: vi.fn(async ({ where }: { where: { slug: string } }) => {
        h.tierUpserts.push(where);
        return { id: `tier_${where.slug}` };
      }),
    },
  },
}));
vi.mock("@/lib/membership-card", () => ({ ensureMembershipCard: h.ensureCard }));
vi.mock("@/lib/audit", async () => {
  const actual = await vi.importActual<typeof import("@/lib/audit-actions")>("@/lib/audit-actions");
  return { AuditAction: actual.AuditAction, recordAudit: h.audit };
});

import { AuditAction } from "@/lib/audit-actions";
import { createMemberByAdmin, parseIsoDateBound } from "@/lib/admin-user-create";
import { DEFAULT_MEMBER_TEMP_PASSWORD, verifyMemberPassword } from "@/lib/member-auth";

const actor = { userId: "admin_1", clerkId: "clerk_admin_1", role: Role.SUPER_ADMIN };
const context = { ip: "127.0.0.1", userAgent: "vitest", requestId: "req-1" };

beforeEach(() => {
  h.existingApp = null;
  h.existingEmail = null;
  h.existingCard = null;
  h.createdUserData = [];
  h.tierUpserts = [];
  h.ensureCard.mockClear();
  h.audit.mockClear();
  h.revalidate.mockClear();
});

describe("parseIsoDateBound", () => {
  it("parses calendar-valid YYYY-MM-DD dates into IST bounds and rejects impossible dates", () => {
    expect(parseIsoDateBound("2026-07-12", "start")?.toISOString()).toBe("2026-07-12T00:00:00.000Z");
    expect(parseIsoDateBound("2031-07-12", "end")?.toISOString()).toBe("2031-07-12T18:29:59.999Z");
    expect(parseIsoDateBound("2026-02-30", "start")).toBeNull();
    expect(parseIsoDateBound("12/07/2026", "start")).toBeNull();
  });
});

describe("createMemberByAdmin", () => {
  it("rejects missing identifiers, bad phone/Aadhaar/Regd No, or invalid validity dates", async () => {
    const noId = await createMemberByAdmin({ input: { firstName: "Sita Devi" }, actor, context });
    expect(noId).toMatchObject({ ok: false, status: 400, error: "identifier_required" });

    const badPhone = await createMemberByAdmin({
      input: { firstName: "Sita Devi", phone: "12345" },
      actor,
      context,
    });
    expect(badPhone).toMatchObject({ ok: false, status: 400, error: "invalid_phone" });

    const badAadhaar = await createMemberByAdmin({
      input: { firstName: "Sita Devi", aadhaar: "1234" },
      actor,
      context,
    });
    expect(badAadhaar).toMatchObject({ ok: false, status: 400, error: "invalid_aadhaar" });

    const badReg = await createMemberByAdmin({
      input: { firstName: "Sita Devi", phone: "9876543210", regNo: "INVALID" },
      actor,
      context,
    });
    expect(badReg).toMatchObject({ ok: false, status: 400, error: "invalid_reg_no" });

    const badDates = await createMemberByAdmin({
      input: {
        firstName: "Sita Devi",
        phone: "9876543210",
        validFrom: "2031-01-01",
        validUpto: "2026-01-01",
      },
      actor,
      context,
    });
    expect(badDates).toMatchObject({ ok: false, status: 400, error: "invalid_dates" });
  });

  it("returns 409 when applicationNo, email, or regNo already exists", async () => {
    h.existingApp = { id: "usr_old" };
    const dupApp = await createMemberByAdmin({
      input: { firstName: "Sita Devi", phone: "9876543210", applicationNo: "880011" },
      actor,
      context,
    });
    expect(dupApp).toMatchObject({ ok: false, status: 409, error: "duplicate_application_no" });

    h.existingApp = null;
    h.existingEmail = { id: "usr_old_email" };
    const dupEmail = await createMemberByAdmin({
      input: { firstName: "Sita Devi", email: "sita@example.com" },
      actor,
      context,
    });
    expect(dupEmail).toMatchObject({ ok: false, status: 409, error: "duplicate_email" });

    h.existingEmail = null;
    h.existingCard = { id: "card_old" };
    const dupCard = await createMemberByAdmin({
      input: { firstName: "Sita Devi", phone: "9876543210", regNo: "AINF009557" },
      actor,
      context,
    });
    expect(dupCard).toMatchObject({ ok: false, status: 409, error: "duplicate_reg_no" });
  });

  it("creates a verified SECRETARY with explicit Regd No., forced temp-password setup, Aadhaar hash, and featuredOnTeam", async () => {
    const res = await createMemberByAdmin({
      input: {
        firstName: "Rani Marandi",
        fatherName: "Late Soma Marandi",
        address: "Dumka, Jharkhand",
        phone: "9876543210",
        aadhaar: "5052 8809 6057",
        applicationNo: "224499",
        regNo: "AINF970999",
        designation: "SECRETARY",
        verified: true,
        issueCard: true,
        validFrom: "2026-12-17",
        validUpto: "2031-12-17",
        featuredOnTeam: true,
      },
      actor,
      context,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.user).toMatchObject({
      applicationNo: "224499",
      role: Role.VERIFIED_USER,
      designation: "SECRETARY",
      featuredOnTeam: true,
      regNo: "AINF970999",
      tempPassword: DEFAULT_MEMBER_TEMP_PASSWORD,
    });
    expect(res.user.cardToken).toBeTruthy();
    expect(h.ensureCard).not.toHaveBeenCalled();
    expect(h.tierUpserts).toEqual([{ slug: "secretary" }]);

    const row = h.createdUserData[0]!;
    expect(row.phone).toBe("+919876543210");
    expect(row.aadhaarLast4).toBe("6057");
    expect(typeof row.aadhaarHash).toBe("string");
    expect(row.mustChangePassword).toBe(true);
    expect(verifyMemberPassword(DEFAULT_MEMBER_TEMP_PASSWORD, row.passwordHash as string)).toBe(true);

    expect(h.audit).toHaveBeenCalledTimes(3);
    expect(h.audit.mock.calls.map((c) => c[0].action)).toEqual([
      AuditAction.UserCreated,
      AuditAction.IdentityVerifiedByAdmin,
      AuditAction.MembershipGranted,
    ]);
    expect(h.revalidate).toHaveBeenCalledWith("/admin/users");
    expect(h.revalidate).toHaveBeenCalledWith("/admin/crm");
  });

  it("allocates a fresh Regd No. automatically via ensureMembershipCard when omitted", async () => {
    const res = await createMemberByAdmin({
      input: {
        firstName: "Mohan Soren",
        phone: "9876500001",
        designation: "OBSERVER",
      },
      actor,
      context,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(h.ensureCard).toHaveBeenCalledTimes(1);
    expect(res.user.regNo).toBe("AINF-2026-0042");
    expect(res.user.cardToken).toBe("tok_auto_0042");
  });
});
