import { BillingInterval, MembershipChangeKind, MembershipOrderStatus, Role } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { parseIsoDateBound } from "./admin-user-create";
import { AuditAction, recordAudit } from "./audit";
import { randomToken } from "./crypto";
import { db } from "./db";
import { sealAadhaar } from "./aadhaar-vault";
import { hashAadhaar, normalizeAadhaarDigits } from "./member-auth";
import { isValidCardRegNo } from "./membership-card-art";
import { e164India, indianMobile } from "./mobile-auth";
import type { RequestContext } from "./request-context";
import { DESIGNATION_TIER_SPECS, type SheetDesignation } from "./sheet-import";

export type AdminUpdateMemberInput = {
  firstName: string;
  lastName?: string | null;
  fatherName?: string | null;
  address?: string | null;
  designation?: string | null;
  phone?: string | null;
  aadhaar?: string | null;
  clearAadhaar?: boolean;
  email?: string | null;
  applicationNo?: string | null;
  regNo?: string | null;
  validFrom?: string | null;
  validUpto?: string | null;
  featuredOnTeam?: boolean;
};

export type AdminUpdateMemberResult =
  | {
      ok: true;
      changedFields: string[];
      user: {
        id: string;
        firstName: string | null;
        lastName: string | null;
        designation: string | null;
        featuredOnTeam: boolean;
      };
    }
  | { ok: false; status: number; error: string; message: string };

const IST_OFFSET_MS = 5.5 * 3600 * 1000;

/** Formats a UTC Date into `YYYY-MM-DD` in India Standard Time for `<input type="date">`. */
export function formatIstDateIso(date: Date | null | undefined): string {
  if (!date) return "";
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function updateMemberDetailsByAdmin(params: {
  targetUserId: string;
  input: AdminUpdateMemberInput;
  actor: { userId: string; clerkId: string; role: Role };
  context: RequestContext;
}): Promise<AdminUpdateMemberResult> {
  const { targetUserId, input, actor, context } = params;

  const existing = await db.user.findUnique({
    where: { id: targetUserId },
    include: { membershipCard: true },
  });
  if (!existing) {
    return { ok: false, status: 404, error: "not_found", message: "Member not found." };
  }

  const firstName = input.firstName.trim().replace(/\s+/g, " ");
  if (!firstName) {
    return { ok: false, status: 400, error: "invalid_input", message: "Enter the member's full name." };
  }
  const lastName = input.lastName?.trim() ? input.lastName.trim().replace(/\s+/g, " ") : null;
  const fatherName = input.fatherName?.trim() ? input.fatherName.trim().replace(/\s+/g, " ") : null;
  const address = input.address?.trim() ? input.address.trim().replace(/\s+/g, " ") : null;

  let phoneE164: string | null | undefined = undefined;
  if (input.phone !== undefined) {
    const trimmedPhone = (input.phone ?? "").trim();
    if (!trimmedPhone) {
      phoneE164 = null;
    } else {
      const mobile10 = indianMobile(trimmedPhone);
      if (!mobile10) {
        return {
          ok: false,
          status: 400,
          error: "invalid_phone",
          message: "Enter a valid 10-digit Indian mobile number, or leave blank to clear.",
        };
      }
      phoneE164 = e164India(mobile10);
    }
  }

  let nextAadhaarHash: string | null | undefined = undefined;
  let nextAadhaarLast4: string | null | undefined = undefined;
  let nextAadhaarSealed: string | null | undefined = undefined;
  const rawAadhaar = (input.aadhaar ?? "").trim();
  if (input.clearAadhaar) {
    nextAadhaarHash = null;
    nextAadhaarLast4 = null;
    nextAadhaarSealed = null;
  } else if (rawAadhaar) {
    const digits = normalizeAadhaarDigits(rawAadhaar);
    if (!digits) {
      return {
        ok: false,
        status: 400,
        error: "invalid_aadhaar",
        message: "Enter a valid 12-digit Aadhaar ID (11–13 digits accepted), or leave blank to keep existing.",
      };
    }
    nextAadhaarHash = hashAadhaar(digits);
    nextAadhaarLast4 = digits.slice(-4);
    nextAadhaarSealed = sealAadhaar(digits);
  }

  let nextEmail: string | undefined = undefined;
  if (input.email !== undefined) {
    const cleanEmail = (input.email ?? "").trim().toLowerCase();
    if (cleanEmail && cleanEmail !== existing.email.toLowerCase()) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { ok: false, status: 400, error: "invalid_email", message: "Enter a valid email address." };
      }
      const conflict = await db.user.findUnique({ where: { email: cleanEmail }, select: { id: true } });
      if (conflict && conflict.id !== existing.id) {
        return {
          ok: false,
          status: 409,
          error: "duplicate_email",
          message: `Email ${cleanEmail} is already used by another account.`,
        };
      }
      nextEmail = cleanEmail;
    }
  }

  let nextAppNo: string | null | undefined = undefined;
  if (input.applicationNo !== undefined) {
    const cleanApp = (input.applicationNo ?? "").trim().toUpperCase();
    if (!cleanApp) {
      nextAppNo = null;
    } else if (!/^[A-Z0-9_-]{3,32}$/.test(cleanApp)) {
      return {
        ok: false,
        status: 400,
        error: "invalid_application_no",
        message: "Application No. may contain only letters, numbers, '-' or '_' (3–32 chars).",
      };
    } else if (cleanApp !== existing.applicationNo) {
      const conflict = await db.user.findUnique({ where: { applicationNo: cleanApp }, select: { id: true } });
      if (conflict && conflict.id !== existing.id) {
        return {
          ok: false,
          status: 409,
          error: "duplicate_application_no",
          message: `Application No. ${cleanApp} is already assigned to another member.`,
        };
      }
      nextAppNo = cleanApp;
    }
  }

  let nextRegNo: string | undefined = undefined;
  if (input.regNo !== undefined) {
    const cleanReg = (input.regNo ?? "").trim().toUpperCase();
    if (cleanReg) {
      if (!isValidCardRegNo(cleanReg)) {
        return {
          ok: false,
          status: 400,
          error: "invalid_reg_no",
          message: "Registration No. must look like AINF009557 or AINF-2026-0001.",
        };
      }
      if (cleanReg !== existing.membershipCard?.regNo) {
        const conflict = await db.membershipCard.findFirst({ where: { regNo: cleanReg }, select: { id: true, userId: true } });
        if (conflict && conflict.userId !== existing.id) {
          return {
            ok: false,
            status: 409,
            error: "duplicate_reg_no",
            message: `Registration No. ${cleanReg} is already assigned to another ID card.`,
          };
        }
        nextRegNo = cleanReg;
      }
    }
  }

  let nextValidFrom: Date | undefined = undefined;
  let nextValidUpto: Date | undefined = undefined;
  if (input.validFrom?.trim()) {
    const d = parseIsoDateBound(input.validFrom, "start");
    if (!d) {
      return { ok: false, status: 400, error: "invalid_dates", message: "Invalid validity start date." };
    }
    nextValidFrom = d;
  }
  if (input.validUpto?.trim()) {
    const d = parseIsoDateBound(input.validUpto, "end");
    if (!d) {
      return { ok: false, status: 400, error: "invalid_dates", message: "Invalid validity end date." };
    }
    nextValidUpto = d;
  }
  const effectiveFrom = nextValidFrom ?? existing.membershipPeriodStartedAt ?? existing.membershipCard?.issuedAt ?? null;
  const effectiveUpto = nextValidUpto ?? existing.membershipExpiresAt ?? existing.membershipCard?.expiresAt ?? null;
  if (effectiveFrom && effectiveUpto && effectiveUpto <= effectiveFrom) {
    return {
      ok: false,
      status: 400,
      error: "invalid_dates",
      message: "Validity end date must be after the start date.",
    };
  }

  const nextDesignationRaw = input.designation?.trim().toUpperCase();
  const validDesignationSpec =
    nextDesignationRaw && nextDesignationRaw in DESIGNATION_TIER_SPECS
      ? DESIGNATION_TIER_SPECS[nextDesignationRaw as SheetDesignation]
      : null;

  let syncedTierId: string | undefined = undefined;
  if (validDesignationSpec && nextDesignationRaw !== existing.designation) {
    const tier = await db.membershipTier.upsert({
      where: { slug: validDesignationSpec.slug },
      create: {
        slug: validDesignationSpec.slug,
        name: validDesignationSpec.name,
        badge: validDesignationSpec.badge,
        badgeColor: validDesignationSpec.badgeColor,
        description: validDesignationSpec.description,
        benefits: [
          { label: "Admin-verified AINF identity & portal access", included: true },
          { label: "Official QR-verifiable AINF Membership ID card", included: true },
        ],
        monthlyPaise: 0,
        yearlyDiscountKind: "PERCENT",
        yearlyDiscountValue: 0,
        active: false,
        sortOrder: validDesignationSpec.sortOrder,
      },
      update: {},
      select: { id: true },
    });
    syncedTierId = tier.id;
  }

  const changedFields: string[] = [];
  if (firstName !== existing.firstName) changedFields.push("firstName");
  if (lastName !== existing.lastName) changedFields.push("lastName");
  if (fatherName !== existing.fatherName) changedFields.push("fatherName");
  if (address !== existing.address) changedFields.push("address");
  if (nextDesignationRaw && nextDesignationRaw !== existing.designation) changedFields.push("designation");
  if (phoneE164 !== undefined && phoneE164 !== existing.phone) changedFields.push("phone");
  if (nextAadhaarHash !== undefined && nextAadhaarHash !== existing.aadhaarHash) changedFields.push("aadhaar");
  if (nextEmail !== undefined) changedFields.push("email");
  if (nextAppNo !== undefined) changedFields.push("applicationNo");
  if (nextRegNo !== undefined) changedFields.push("regNo");
  if (nextValidFrom !== undefined) changedFields.push("validFrom");
  if (nextValidUpto !== undefined) changedFields.push("validUpto");
  if (input.featuredOnTeam !== undefined && input.featuredOnTeam !== existing.featuredOnTeam) {
    changedFields.push("featuredOnTeam");
  }

  const updated = await db.user.update({
    where: { id: existing.id },
    data: {
      firstName,
      lastName,
      fatherName,
      address,
      ...(nextDesignationRaw ? { designation: nextDesignationRaw } : {}),
      ...(phoneE164 !== undefined ? { phone: phoneE164 } : {}),
      ...(nextAadhaarHash !== undefined ? { aadhaarHash: nextAadhaarHash, aadhaarLast4: nextAadhaarLast4, aadhaarSealed: nextAadhaarSealed } : {}),
      ...(nextEmail !== undefined ? { email: nextEmail } : {}),
      ...(nextAppNo !== undefined ? { applicationNo: nextAppNo } : {}),
      ...(nextValidFrom !== undefined ? { membershipPeriodStartedAt: nextValidFrom } : {}),
      ...(nextValidUpto !== undefined ? { membershipExpiresAt: nextValidUpto } : {}),
      ...(input.featuredOnTeam !== undefined ? { featuredOnTeam: input.featuredOnTeam } : {}),
      ...(syncedTierId ? { membershipTierId: syncedTierId } : {}),
      ...(existing.membershipCard && (nextRegNo || nextValidFrom || nextValidUpto || validDesignationSpec)
        ? {
            membershipCard: {
              update: {
                ...(nextRegNo ? { regNo: nextRegNo, frontPath: `/ilove-pdf/${nextRegNo}/front.svg`, backPath: `/ilove-pdf/${nextRegNo}/back.svg` } : {}),
                ...(nextValidFrom ? { issuedAt: nextValidFrom } : {}),
                ...(nextValidUpto ? { expiresAt: nextValidUpto } : {}),
                ...(validDesignationSpec && nextDesignationRaw !== existing.designation
                  ? { tierName: validDesignationSpec.name, badge: validDesignationSpec.badge }
                  : {}),
              },
            },
          }
        : {}),
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      designation: true,
      featuredOnTeam: true,
    },
  });

  // If member had no card yet and admin provided an explicit Regd. No., create the card + ₹0 order cleanly.
  if (!existing.membershipCard && nextRegNo) {
    const now = new Date();
    const from = effectiveFrom ?? now;
    const upto = effectiveUpto ?? new Date(Date.UTC(now.getUTCFullYear() + 5, now.getUTCMonth(), now.getUTCDate(), 18, 29, 59, 999));
    const cardSpec =
      validDesignationSpec ??
      DESIGNATION_TIER_SPECS[(updated.designation as SheetDesignation) || "MEMBER"] ??
      DESIGNATION_TIER_SPECS.MEMBER;
    const tierIdToUse =
      syncedTierId ??
      existing.membershipTierId ??
      (
        await db.membershipTier.upsert({
          where: { slug: cardSpec.slug },
          create: {
            slug: cardSpec.slug,
            name: cardSpec.name,
            badge: cardSpec.badge,
            badgeColor: cardSpec.badgeColor,
            description: cardSpec.description,
            benefits: [{ label: "Official QR-verifiable AINF Membership ID card", included: true }],
            monthlyPaise: 0,
            yearlyDiscountKind: "PERCENT",
            yearlyDiscountValue: 0,
            active: false,
            sortOrder: cardSpec.sortOrder,
          },
          update: {},
          select: { id: true },
        })
      ).id;

    await db.user.update({
      where: { id: existing.id },
      data: {
        membershipTierId: tierIdToUse,
        membershipInterval: BillingInterval.YEARLY,
        membershipPeriodStartedAt: from,
        membershipExpiresAt: upto,
        membershipTermPaise: 0,
        membershipOrders: {
          create: {
            tierId: tierIdToUse,
            interval: BillingInterval.YEARLY,
            amountPaise: 0,
            currency: "INR",
            status: MembershipOrderStatus.PAID,
            recurring: false,
            changeKind: MembershipChangeKind.NEW,
            restartTerm: true,
            listPaise: 0,
            creditPaise: 0,
            grantedByUserId: actor.userId,
            grantNote: "Card assigned via admin edit",
            paidAt: from,
          },
        },
        membershipCard: {
          create: {
            regNo: nextRegNo,
            token: randomToken(18),
            frontPath: `/ilove-pdf/${nextRegNo}/front.svg`,
            backPath: `/ilove-pdf/${nextRegNo}/back.svg`,
            tierName: cardSpec.name,
            badge: cardSpec.badge,
            issuedAt: from,
            expiresAt: upto,
          },
        },
      },
    });
  }

  await recordAudit({
    action: AuditAction.UserUpdated,
    actorUserId: actor.userId,
    actorClerkId: actor.clerkId,
    actorRole: actor.role,
    targetType: "user",
    targetId: existing.id,
    context,
    metadata: { source: "admin_member_edit", changedFields },
  });

  revalidatePath("/admin/users");
  revalidatePath("/admin/crm");
  revalidatePath(`/admin/crm/${existing.id}`);

  return { ok: true, changedFields, user: updated };
}
