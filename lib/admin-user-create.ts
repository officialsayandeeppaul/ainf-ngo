import {
  BillingInterval,
  KycStatus,
  MembershipChangeKind,
  MembershipOrderStatus,
  Role,
  UserStatus,
} from "@prisma/client";
import { revalidatePath } from "next/cache";
import { sealAadhaar } from "./aadhaar-vault";
import { AuditAction, recordAudit } from "./audit";
import { randomToken } from "./crypto";
import { db } from "./db";
import {
  DEFAULT_MEMBER_TEMP_PASSWORD,
  hashAadhaar,
  hashMemberPasswordAsync,
  memberAccountEmail,
  memberPlaceholderClerkId,
  normalizeAadhaarDigits,
} from "./member-auth";
import { ensureMembershipCard } from "./membership-card";
import { isValidCardRegNo } from "./membership-card-art";
import { e164India, indianMobile, mobileAccountEmail, passwordOk } from "./mobile-auth";
import type { RequestContext } from "./request-context";
import { DESIGNATION_TIER_SPECS, type SheetDesignation } from "./sheet-import";

export const MANUAL_DESIGNATIONS: readonly SheetDesignation[] = [
  "MEMBER",
  "OBSERVER",
  "HEAD OBSERVER",
  "SECRETARY",
] as const;

export type AdminCreateMemberInput = {
  firstName: string;
  lastName?: string;
  fatherName?: string;
  address?: string;
  email?: string;
  phone?: string;
  aadhaar?: string;
  applicationNo?: string;
  regNo?: string;
  designation?: SheetDesignation;
  verified?: boolean;
  issueCard?: boolean;
  validFrom?: string;
  validUpto?: string;
  tempPassword?: string;
  featuredOnTeam?: boolean;
};

export type AdminCreateMemberResult =
  | {
      ok: true;
      user: {
        id: string;
        applicationNo: string;
        email: string;
        phone: string | null;
        aadhaarLast4: string | null;
        firstName: string;
        lastName: string | null;
        role: Role;
        designation: string | null;
        featuredOnTeam: boolean;
        regNo: string | null;
        cardToken: string | null;
        tempPassword: string;
      };
    }
  | { ok: false; status: number; error: string; message: string };

/** Parses `YYYY-MM-DD` dates strictly into India-aligned bounds (00:00Z start, 23:59:59.999 IST end). */
export function parseIsoDateBound(raw: string, boundary: "start" | "end"): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = boundary === "start" ? 0 : 18;
  const minute = boundary === "start" ? 0 : 29;
  const second = boundary === "start" ? 0 : 59;
  const ms = boundary === "start" ? 0 : 999;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function defaultPeriodBounds(): { from: Date; upto: Date } {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  const d = ist.getUTCDate();
  return {
    from: new Date(Date.UTC(y, m, d, 0, 0, 0, 0)),
    upto: new Date(Date.UTC(y + 5, m, d, 18, 29, 59, 999)),
  };
}

function autoApplicationNo(): string {
  const ts = Date.now().toString().slice(-6);
  const suffix = Math.floor(10 + Math.random() * 90);
  return `ADM${ts}${suffix}`;
}

export async function createMemberByAdmin(params: {
  input: AdminCreateMemberInput;
  actor: { userId: string; clerkId: string; role: Role };
  context: RequestContext;
}): Promise<AdminCreateMemberResult> {
  const { input, actor, context } = params;

  const firstName = input.firstName.trim().replace(/\s+/g, " ");
  const lastName = input.lastName?.trim().replace(/\s+/g, " ") || null;
  if (!firstName) {
    return { ok: false, status: 400, error: "invalid_input", message: "Enter the member's full name." };
  }

  let phoneE164: string | null = null;
  let mobile10: string | null = null;
  if (input.phone?.trim()) {
    mobile10 = indianMobile(input.phone.trim());
    if (!mobile10) {
      return {
        ok: false,
        status: 400,
        error: "invalid_phone",
        message: "Enter a valid 10-digit Indian mobile number.",
      };
    }
    phoneE164 = e164India(mobile10);
  }

  let aadhaarDigits: string | null = null;
  if (input.aadhaar?.trim()) {
    aadhaarDigits = normalizeAadhaarDigits(input.aadhaar.trim());
    if (!aadhaarDigits) {
      return {
        ok: false,
        status: 400,
        error: "invalid_aadhaar",
        message: "Enter a valid 12-digit Aadhaar ID (11–13 digits accepted).",
      };
    }
  }

  const rawEmail = input.email?.trim().toLowerCase() || null;
  if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    return { ok: false, status: 400, error: "invalid_email", message: "Enter a valid email address." };
  }

  const rawAppNo = input.applicationNo?.trim().toUpperCase() || null;
  if (rawAppNo && !/^[A-Z0-9_-]{3,32}$/.test(rawAppNo)) {
    return {
      ok: false,
      status: 400,
      error: "invalid_application_no",
      message: "Application No. may contain only letters, numbers, '-' or '_' (3–32 chars).",
    };
  }
  const applicationNo = rawAppNo ?? autoApplicationNo();

  const rawRegNo = input.regNo?.trim().toUpperCase() || null;
  if (rawRegNo && !isValidCardRegNo(rawRegNo)) {
    return {
      ok: false,
      status: 400,
      error: "invalid_reg_no",
      message: "Registration No. must look like AINF009557 or AINF-2026-0001.",
    };
  }

  if (!phoneE164 && !aadhaarDigits && !rawEmail && !rawRegNo) {
    return {
      ok: false,
      status: 400,
      error: "identifier_required",
      message: "Provide at least one sign-in identifier (mobile number, Aadhaar ID, email, or Regd. No.).",
    };
  }

  const tempPassword = input.tempPassword?.trim() || DEFAULT_MEMBER_TEMP_PASSWORD;
  if (!passwordOk(tempPassword)) {
    return {
      ok: false,
      status: 400,
      error: "invalid_password",
      message: "Temporary password must be at least 8 characters with a letter and a number.",
    };
  }

  const designation: SheetDesignation =
    input.designation && MANUAL_DESIGNATIONS.includes(input.designation) ? input.designation : "MEMBER";
  const verified = input.verified !== false;
  const issueCard = input.issueCard !== false && verified;
  const featuredOnTeam = Boolean(input.featuredOnTeam);

  const defaults = defaultPeriodBounds();
  const validFrom = input.validFrom?.trim() ? parseIsoDateBound(input.validFrom, "start") : defaults.from;
  const validUpto = input.validUpto?.trim() ? parseIsoDateBound(input.validUpto, "end") : defaults.upto;
  if (!validFrom || !validUpto || validUpto <= validFrom) {
    return {
      ok: false,
      status: 400,
      error: "invalid_dates",
      message: "Validity end date must be after the start date.",
    };
  }

  const email = rawEmail ?? (mobile10 && !rawAppNo ? mobileAccountEmail(mobile10) : memberAccountEmail(applicationNo));

  const [existingApp, existingEmail, existingCard] = await Promise.all([
    db.user.findUnique({ where: { applicationNo }, select: { id: true } }),
    db.user.findUnique({ where: { email }, select: { id: true } }),
    rawRegNo ? db.membershipCard.findFirst({ where: { regNo: rawRegNo }, select: { id: true } }) : Promise.resolve(null),
  ]);
  if (existingApp) {
    return {
      ok: false,
      status: 409,
      error: "duplicate_application_no",
      message: `Application No. ${applicationNo} is already assigned to another member.`,
    };
  }
  if (existingEmail) {
    return {
      ok: false,
      status: 409,
      error: "duplicate_email",
      message: `An account with email ${email} already exists.`,
    };
  }
  if (existingCard) {
    return {
      ok: false,
      status: 409,
      error: "duplicate_reg_no",
      message: `Registration No. ${rawRegNo} is already assigned to another ID card.`,
    };
  }

  const spec = DESIGNATION_TIER_SPECS[designation];
  let tierId: string | null = null;
  if (issueCard) {
    const tier = await db.membershipTier.upsert({
      where: { slug: spec.slug },
      create: {
        slug: spec.slug,
        name: spec.name,
        badge: spec.badge,
        badgeColor: spec.badgeColor,
        description: spec.description,
        benefits: [
          { label: "Admin-verified AINF identity & portal access", included: true },
          { label: "Official QR-verifiable AINF Membership ID card", included: true },
        ],
        monthlyPaise: 0,
        yearlyDiscountKind: "PERCENT",
        yearlyDiscountValue: 0,
        active: false,
        sortOrder: spec.sortOrder,
      },
      update: {},
      select: { id: true },
    });
    tierId = tier.id;
  }

  const passwordHash = await hashMemberPasswordAsync(tempPassword);
  const now = new Date();
  const explicitCardToken = issueCard && rawRegNo ? randomToken(18) : null;

  const created = await db.user.create({
    data: {
      clerkId: memberPlaceholderClerkId(applicationNo),
      email,
      phone: phoneE164,
      firstName,
      lastName,
      fatherName: input.fatherName?.trim() || null,
      address: input.address?.trim() || null,
      applicationNo,
      aadhaarHash: aadhaarDigits ? hashAadhaar(aadhaarDigits) : null,
      aadhaarLast4: aadhaarDigits ? aadhaarDigits.slice(-4) : null,
      aadhaarSealed: aadhaarDigits ? sealAadhaar(aadhaarDigits) : null,
      designation,
      featuredOnTeam,
      passwordHash,
      mustChangePassword: true,
      role: verified ? Role.VERIFIED_USER : Role.USER,
      status: UserStatus.ACTIVE,
      kycStatus: verified ? KycStatus.APPROVED : KycStatus.NOT_STARTED,
      panVerified: verified,
      ...(verified
        ? {
            identityVerifiedByAdminAt: now,
            identityVerifiedByUserId: actor.userId,
            identityVerifiedNote: "Manually created and verified by admin",
          }
        : {}),
      ...(issueCard && tierId
        ? {
            membershipTierId: tierId,
            membershipInterval: BillingInterval.YEARLY,
            membershipPeriodStartedAt: validFrom,
            membershipExpiresAt: validUpto,
            membershipTermPaise: 0,
            membershipOrders: {
              create: {
                tierId,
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
                grantNote: "Manually created by admin",
                paidAt: validFrom,
              },
            },
            ...(rawRegNo && explicitCardToken
              ? {
                  membershipCard: {
                    create: {
                      regNo: rawRegNo,
                      token: explicitCardToken,
                      frontPath: `/ilove-pdf/${rawRegNo}/front.svg`,
                      backPath: `/ilove-pdf/${rawRegNo}/back.svg`,
                      tierName: spec.name,
                      badge: spec.badge,
                      issuedAt: validFrom,
                      expiresAt: validUpto,
                    },
                  },
                }
              : {}),
          }
        : {}),
    },
    select: {
      id: true,
      applicationNo: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      designation: true,
      featuredOnTeam: true,
      phone: true,
      aadhaarLast4: true,
    },
  });

  let issuedRegNo: string | null = rawRegNo;
  let issuedToken: string | null = explicitCardToken;

  if (issueCard && !explicitCardToken) {
    const autoCard = await ensureMembershipCard(created.id);
    if (autoCard) {
      issuedRegNo = autoCard.regNo;
      issuedToken = autoCard.token;
    }
  }

  await recordAudit({
    action: AuditAction.UserCreated,
    actorUserId: actor.userId,
    actorClerkId: actor.clerkId,
    actorRole: actor.role,
    targetType: "user",
    targetId: created.id,
    context,
    metadata: {
      source: "admin_manual_create",
      applicationNo,
      designation,
      verified,
      issueCard,
      featuredOnTeam,
      regNo: issuedRegNo,
    },
  });

  if (verified) {
    await recordAudit({
      action: AuditAction.IdentityVerifiedByAdmin,
      actorUserId: actor.userId,
      actorClerkId: actor.clerkId,
      actorRole: actor.role,
      targetType: "user",
      targetId: created.id,
      context,
      metadata: { source: "admin_manual_create" },
    });
  }

  if (issueCard && issuedRegNo && tierId) {
    await recordAudit({
      action: AuditAction.MembershipGranted,
      actorUserId: actor.userId,
      actorClerkId: actor.clerkId,
      actorRole: actor.role,
      targetType: "membership",
      targetId: created.id,
      context,
      metadata: { tierId, designation, validUpto: validUpto.toISOString(), source: "admin_manual_create" },
    });
  }

  revalidatePath("/admin/users");
  revalidatePath("/admin/crm");

  return {
    ok: true,
    user: {
      id: created.id,
      applicationNo,
      email: created.email,
      phone: created.phone,
      aadhaarLast4: created.aadhaarLast4,
      firstName: created.firstName ?? firstName,
      lastName: created.lastName,
      role: created.role,
      designation: created.designation,
      featuredOnTeam: created.featuredOnTeam,
      regNo: issuedRegNo,
      cardToken: issuedToken,
      tempPassword,
    },
  };
}
