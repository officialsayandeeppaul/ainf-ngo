/**
 * Synchronizes all non-blank member tabs from the official AINF Google Sheet into
 * Postgres (`User`, `MembershipTier`, `MembershipOrder`, `MembershipCard`), marks every
 * imported member as admin-verified (`VERIFIED_USER`, `APPROVED`), assigns a freshly
 * salted temporary password (`mustChangePassword = true` on new accounts), and verifies
 * every imported record & ID card against Postgres before exiting.
 *
 * Usage:
 *   npx tsx scripts/import-sheet-members.mts --env .env.local --dry-run
 *   npx tsx scripts/import-sheet-members.mts --env .env.production
 *   npx tsx scripts/import-sheet-members.mts --env .env.production --verify-only
 *   npx tsx scripts/import-sheet-members.mts --env .env.local --dir path/to/csvs
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

type CliOptions = {
  envFile: string;
  csvDir: string | null;
  dryRun: boolean;
  verifyOnly: boolean;
  concurrency: number;
};

function parseArgs(argv: string[]): CliOptions {
  let envFile = ".env.local";
  let csvDir: string | null = null;
  let dryRun = false;
  let verifyOnly = false;
  let concurrency = 8;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--verify-only") {
      verifyOnly = true;
    } else if (arg === "--env" && argv[i + 1]) {
      envFile = argv[i + 1]!;
      i += 1;
    } else if (arg.startsWith("--env=")) {
      envFile = arg.slice("--env=".length);
    } else if (arg === "--dir" && argv[i + 1]) {
      csvDir = argv[i + 1]!;
      i += 1;
    } else if (arg.startsWith("--dir=")) {
      csvDir = arg.slice("--dir=".length);
    } else if (arg === "--concurrency" && argv[i + 1]) {
      concurrency = Math.max(1, Math.min(16, Number(argv[i + 1]) || 8));
      i += 1;
    } else if (arg.startsWith("--concurrency=")) {
      concurrency = Math.max(1, Math.min(16, Number(arg.slice("--concurrency=".length)) || 8));
    }
  }

  return { envFile, csvDir, dryRun, verifyOnly, concurrency };
}

function loadEnvFile(envFile: string) {
  const abs = path.resolve(process.cwd(), envFile);
  if (!existsSync(abs)) {
    throw new Error(`Env file not found: ${abs}`);
  }
  const content = readFileSync(abs, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).replace(/^export\s+/i, "").trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) {
      process.env[key] = val;
    }
  }
}

async function runPool<T>(items: T[], limit: number, worker: (item: T, index: number) => Promise<void>) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) return;
      await worker(items[idx]!, idx);
    }
  });
  await Promise.all(runners);
}

async function withDbRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const msg = error instanceof Error ? error.message : String(error);
      const transient =
        msg.includes("ConnectionClosed") ||
        msg.includes("Server has closed the connection") ||
        msg.includes("ECONNRESET") ||
        msg.includes("P1017") ||
        msg.includes("timeout");
      if (!transient || i === attempts - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 600 * (i + 1)));
    }
  }
  throw lastError;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  loadEnvFile(opts.envFile);

  const { PrismaClient, Role, UserStatus, KycStatus, BillingInterval, MembershipOrderStatus, MembershipChangeKind } =
    await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const { randomToken } = await import("../lib/crypto");
  const { isValidCardRegNo, isCardToken } = await import("../lib/membership-card-art");
  const {
    DEFAULT_MEMBER_TEMP_PASSWORD,
    hashAadhaar,
    hashMemberPasswordAsync,
    memberAccountEmail,
    memberPlaceholderClerkId,
  } = await import("../lib/member-auth");
  const { neonPoolConfig } = await import("../lib/pg");
  const { openAadhaar, sealAadhaar } = await import("../lib/aadhaar-vault");
  const {
    DESIGNATION_TIER_SPECS,
    SHEET_TABS,
    mergeParsedSheetTabs,
    parseSheetTabCsv,
    sheetCsvExportUrl,
  } = await import("../lib/sheet-import");

  const dbUrl = process.env.DATABASE_URL || process.env.DIRECT_URL;
  if (!dbUrl) {
    throw new Error(`DATABASE_URL / DIRECT_URL missing after loading ${opts.envFile}`);
  }

  const parsedTabs = [];
  for (const tab of SHEET_TABS) {
    let csvText: string;
    if (opts.csvDir) {
      const filePath = path.resolve(opts.csvDir, tab.localFile);
      csvText = readFileSync(filePath, "utf8");
    } else {
      const url = sheetCsvExportUrl(tab.gid);
      const response = await fetch(url, { redirect: "follow" });
      if (!response.ok) {
        throw new Error(`Failed fetching Google Sheet tab "${tab.name}" (${url}): HTTP ${response.status}`);
      }
      csvText = await response.text();
      if (csvText.trimStart().startsWith("<!DOCTYPE") || csvText.trimStart().startsWith("<html")) {
        throw new Error(`Google Sheet tab "${tab.name}" returned HTML instead of CSV — check sharing permissions.`);
      }
    }
    const parsed = parseSheetTabCsv({ tabName: tab.name, csvText });
    parsedTabs.push({ tabName: tab.name, isMirrorCheck: tab.isMirrorCheck, ...parsed });
  }

  const merged = mergeParsedSheetTabs(parsedTabs);
  console.log("Sheet summary:", {
    source: opts.csvDir ? `local:${opts.csvDir}` : "google-sheets-live",
    totalUniqueRecords: merged.records.length,
    perTabCounts: merged.perTabCounts,
    perDesignationCounts: merged.perDesignationCounts,
    skippedEmptyRows: merged.skippedEmptyRows,
    deduplicatedMirrors: merged.deduplicatedMirrors,
  });

  if (merged.records.length === 0) {
    throw new Error("No valid records parsed from sheet — aborting.");
  }

  const adapter = new PrismaPg(
    neonPoolConfig(dbUrl, {
      max: opts.concurrency,
      connectionTimeoutMillis: 25_000,
      idleTimeoutMillis: 30_000,
    })
  );
  const prisma = new PrismaClient({ adapter, log: ["error"] });

  try {
    const adminActor = await withDbRetry(() =>
      prisma.user.findFirst({
        where: { role: Role.SUPER_ADMIN },
        orderBy: { createdAt: "asc" },
        select: { id: true, email: true },
      })
    );

    const existingUsers = await prisma.user.findMany({
      where: { applicationNo: { not: null } },
      select: {
        id: true,
        applicationNo: true,
        email: true,
        clerkId: true,
        phone: true,
        firstName: true,
        fatherName: true,
        address: true,
        designation: true,
        aadhaarHash: true,
        aadhaarLast4: true,
        aadhaarSealed: true,
        passwordHash: true,
        role: true,
        status: true,
        kycStatus: true,
        panVerified: true,
        identityVerifiedByAdminAt: true,
        membershipTierId: true,
        membershipPeriodStartedAt: true,
        membershipExpiresAt: true,
        membershipCard: {
          select: {
            id: true,
            regNo: true,
            token: true,
            tierName: true,
            badge: true,
            issuedAt: true,
            expiresAt: true,
          },
        },
        _count: {
          select: { membershipOrders: true },
        },
      },
    });
    const existingByApp = new Map(
      existingUsers
        .filter((u) => Boolean(u.applicationNo))
        .map((u) => [u.applicationNo!, u])
    );

    if (opts.dryRun) {
      let toCreate = 0;
      let toUpdate = 0;
      let alreadyUpToDate = 0;
      for (const rec of merged.records) {
        const cur = existingByApp.get(rec.applicationNo);
        if (!cur) toCreate += 1;
        else if (!cur.membershipCard || cur._count.membershipOrders === 0) toUpdate += 1;
        else alreadyUpToDate += 1;
      }
      console.log("DRY RUN DB plan:", {
        envFile: opts.envFile,
        existingSheetUsersInDb: existingByApp.size,
        toCreate,
        toUpdate,
        alreadyUpToDate,
        tempPasswordWillBe: DEFAULT_MEMBER_TEMP_PASSWORD,
      });
      return;
    }

    if (!opts.verifyOnly) {
      // 1. Upsert the 4 designation MembershipTiers (`active: false` so checkout plans remain unchanged).
      const tierByDesignation = new Map<string, { id: string; name: string; badge: string }>();
      for (const [designation, spec] of Object.entries(DESIGNATION_TIER_SPECS)) {
        const tier = await prisma.membershipTier.upsert({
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
          update: {
            name: spec.name,
            badge: spec.badge,
            badgeColor: spec.badgeColor,
            description: spec.description,
            sortOrder: spec.sortOrder,
          },
          select: { id: true, name: true, badge: true },
        });
        tierByDesignation.set(designation, tier);
      }

      // 2. Hash unique per-user scrypt temporary passwords locally first for new/unhashed accounts.
      const hashedByApp = new Map<string, string>();
      const needHash = merged.records.filter((r) => !existingByApp.get(r.applicationNo)?.passwordHash);
      await runPool(needHash, opts.concurrency, async (rec) => {
        hashedByApp.set(rec.applicationNo, await hashMemberPasswordAsync(DEFAULT_MEMBER_TEMP_PASSWORD));
      });

      const verifiedAt = new Date();
      let created = 0;
      let updated = 0;
      let unchanged = 0;
      const errors: Array<{ app: string; error: string }> = [];

      await runPool(merged.records, opts.concurrency, async (rec) => {
        try {
          const tier = tierByDesignation.get(rec.designation);
          if (!tier) throw new Error(`Missing tier for designation ${rec.designation}`);
          const email = memberAccountEmail(rec.applicationNo);
          const clerkId = memberPlaceholderClerkId(rec.applicationNo);
          const aadhaarHash = rec.aadhaarDigits ? hashAadhaar(rec.aadhaarDigits) : null;
          const frontPath = `/ilove-pdf/${rec.regNo}/front.svg`;
          const backPath = `/ilove-pdf/${rec.regNo}/back.svg`;
          const existing = existingByApp.get(rec.applicationNo);

          if (!existing) {
            const passwordHash = hashedByApp.get(rec.applicationNo)!;
            const cardToken = randomToken(18);
            await withDbRetry(() =>
              prisma.user.create({
              data: {
                clerkId,
                email,
                phone: rec.phoneE164,
                firstName: rec.name,
                lastName: null,
                fatherName: rec.fatherName,
                address: rec.area,
                applicationNo: rec.applicationNo,
                aadhaarHash,
                aadhaarLast4: rec.aadhaarLast4,
                aadhaarSealed: rec.aadhaarDigits ? sealAadhaar(rec.aadhaarDigits) : null,
                designation: rec.designation,
                passwordHash,
                mustChangePassword: true,
                role: Role.VERIFIED_USER,
                status: UserStatus.ACTIVE,
                kycStatus: KycStatus.APPROVED,
                panVerified: true,
                identityVerifiedByAdminAt: verifiedAt,
                identityVerifiedByUserId: adminActor?.id ?? null,
                identityVerifiedNote: `Imported from AINF sheet (${rec.tabName})`,
                membershipTierId: tier.id,
                membershipInterval: BillingInterval.YEARLY,
                membershipPeriodStartedAt: rec.validFrom,
                membershipExpiresAt: rec.validUpto,
                membershipTermPaise: 0,
                membershipOrders: {
                  create: {
                    tierId: tier.id,
                    interval: BillingInterval.YEARLY,
                    amountPaise: 0,
                    currency: "INR",
                    status: MembershipOrderStatus.PAID,
                    recurring: false,
                    changeKind: MembershipChangeKind.NEW,
                    restartTerm: true,
                    listPaise: 0,
                    creditPaise: 0,
                    grantedByUserId: adminActor?.id ?? null,
                    grantNote: `Imported from AINF sheet (${rec.tabName})`,
                    paidAt: rec.validFrom,
                  },
                },
                membershipCard: {
                  create: {
                    regNo: rec.regNo,
                    token: cardToken,
                    frontPath,
                    backPath,
                    tierName: tier.name,
                    badge: tier.badge,
                    issuedAt: rec.validFrom,
                    expiresAt: rec.validUpto,
                  },
                },
              },
            })
            );
            created += 1;
            return;
          }

          const userMatches =
            existing.phone === rec.phoneE164 &&
            existing.firstName === rec.name &&
            existing.fatherName === rec.fatherName &&
            existing.address === rec.area &&
            existing.designation === rec.designation &&
            existing.aadhaarHash === aadhaarHash &&
            existing.aadhaarLast4 === rec.aadhaarLast4 &&
            (rec.aadhaarDigits ? openAadhaar(existing.aadhaarSealed) === rec.aadhaarDigits : existing.aadhaarSealed === null) &&
            existing.passwordHash !== null &&
            existing.role === Role.VERIFIED_USER &&
            existing.kycStatus === KycStatus.APPROVED &&
            existing.panVerified === true &&
            existing.identityVerifiedByAdminAt !== null &&
            existing.membershipTierId === tier.id &&
            existing.membershipPeriodStartedAt?.getTime() === rec.validFrom.getTime() &&
            existing.membershipExpiresAt?.getTime() === rec.validUpto.getTime();

          const cardMatches =
            existing.membershipCard !== null &&
            existing.membershipCard.regNo === rec.regNo &&
            existing.membershipCard.tierName === tier.name &&
            existing.membershipCard.badge === tier.badge &&
            existing.membershipCard.issuedAt.getTime() === rec.validFrom.getTime() &&
            existing.membershipCard.expiresAt.getTime() === rec.validUpto.getTime();

          const hasOrder = existing._count.membershipOrders > 0;

          if (userMatches && cardMatches && hasOrder) {
            unchanged += 1;
            return;
          }

          // Re-sync metadata, verification & card without resetting an existing user's personal password.
          await withDbRetry(() =>
            prisma.$transaction(async (tx) => {
            await tx.user.update({
              where: { id: existing.id },
              data: {
                phone: rec.phoneE164,
                firstName: rec.name,
                fatherName: rec.fatherName,
                address: rec.area,
                designation: rec.designation,
                aadhaarHash,
                aadhaarLast4: rec.aadhaarLast4,
                aadhaarSealed: rec.aadhaarDigits ? sealAadhaar(rec.aadhaarDigits) : null,
                ...(existing.passwordHash
                  ? {}
                  : {
                      passwordHash: hashedByApp.get(rec.applicationNo)!,
                      mustChangePassword: true,
                    }),
                role: Role.VERIFIED_USER,
                kycStatus: KycStatus.APPROVED,
                panVerified: true,
                identityVerifiedByAdminAt: existing.identityVerifiedByAdminAt ?? verifiedAt,
                identityVerifiedByUserId: adminActor?.id ?? null,
                identityVerifiedNote: `Imported from AINF sheet (${rec.tabName})`,
                membershipTierId: tier.id,
                membershipInterval: BillingInterval.YEARLY,
                membershipPeriodStartedAt: rec.validFrom,
                membershipExpiresAt: rec.validUpto,
                membershipTermPaise: 0,
              },
            });

            if (!hasOrder) {
              await tx.membershipOrder.create({
                data: {
                  userId: existing.id,
                  tierId: tier.id,
                  interval: BillingInterval.YEARLY,
                  amountPaise: 0,
                  currency: "INR",
                  status: MembershipOrderStatus.PAID,
                  recurring: false,
                  changeKind: MembershipChangeKind.NEW,
                  restartTerm: true,
                  listPaise: 0,
                  creditPaise: 0,
                  grantedByUserId: adminActor?.id ?? null,
                  grantNote: `Imported from AINF sheet (${rec.tabName})`,
                  paidAt: rec.validFrom,
                },
              });
            }

            await tx.membershipCard.upsert({
              where: { userId: existing.id },
              create: {
                userId: existing.id,
                regNo: rec.regNo,
                token: randomToken(18),
                frontPath,
                backPath,
                tierName: tier.name,
                badge: tier.badge,
                issuedAt: rec.validFrom,
                expiresAt: rec.validUpto,
              },
              update: {
                regNo: rec.regNo,
                frontPath,
                backPath,
                tierName: tier.name,
                badge: tier.badge,
                issuedAt: rec.validFrom,
                expiresAt: rec.validUpto,
              },
            });
          })
          );
          updated += 1;
        } catch (error) {
          errors.push({
            app: rec.applicationNo,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      });

      await prisma.auditLog.create({
        data: {
          actorUserId: adminActor?.id ?? null,
          actorClerkId: adminActor ? "script_sheet_import" : null,
          actorRole: adminActor ? Role.SUPER_ADMIN : null,
          action: "user.updated",
          targetType: "sheet_import",
          targetId: "google_sheet_sync",
          success: errors.length === 0,
          metadata: {
            created,
            updated,
            unchanged,
            errorCount: errors.length,
            totalExpected: merged.records.length,
            skippedEmptyRows: merged.skippedEmptyRows,
            deduplicatedMirrors: merged.deduplicatedMirrors,
            perDesignationCounts: merged.perDesignationCounts,
          },
        },
      });

      console.log("Import write result:", { created, updated, unchanged, errors: errors.length });
      if (errors.length > 0) {
        console.error("First errors:", errors.slice(0, 10));
        throw new Error(`Sheet import had ${errors.length} failure(s).`);
      }
    }

    // 3. Strict post-import verification pass across all records.
    const dbRows = await prisma.user.findMany({
      where: { applicationNo: { not: null } },
      select: {
        id: true,
        applicationNo: true,
        role: true,
        kycStatus: true,
        panVerified: true,
        identityVerifiedByAdminAt: true,
        passwordHash: true,
        mustChangePassword: true,
        aadhaarHash: true,
        phone: true,
        designation: true,
        membershipTierId: true,
        membershipExpiresAt: true,
        membershipCard: {
          select: {
            regNo: true,
            token: true,
            tierName: true,
            badge: true,
            issuedAt: true,
            expiresAt: true,
          },
        },
        _count: {
          select: { membershipOrders: true },
        },
      },
    });
    const dbByApp = new Map(dbRows.filter((u) => u.applicationNo).map((u) => [u.applicationNo!, u]));
    const verifyFailures: Array<{ app: string; reason: string }> = [];
    const seenTokens = new Set<string>();
    const dbDesignationCounts: Record<string, number> = {};
    let pendingSetupCount = 0;

    for (const rec of merged.records) {
      const row = dbByApp.get(rec.applicationNo);
      if (!row) {
        verifyFailures.push({ app: rec.applicationNo, reason: "missing_user_row" });
        continue;
      }
      if (row.role !== Role.VERIFIED_USER) verifyFailures.push({ app: rec.applicationNo, reason: "not_verified_user" });
      if (row.kycStatus !== KycStatus.APPROVED) verifyFailures.push({ app: rec.applicationNo, reason: "kyc_not_approved" });
      if (!row.panVerified) verifyFailures.push({ app: rec.applicationNo, reason: "pan_not_verified" });
      if (!row.identityVerifiedByAdminAt) verifyFailures.push({ app: rec.applicationNo, reason: "missing_admin_verify_ts" });
      if (!row.passwordHash) verifyFailures.push({ app: rec.applicationNo, reason: "missing_password_hash" });
      if (rec.aadhaarDigits && !row.aadhaarHash) verifyFailures.push({ app: rec.applicationNo, reason: "missing_aadhaar_hash" });
      if (rec.phoneE164 && row.phone !== rec.phoneE164) verifyFailures.push({ app: rec.applicationNo, reason: "phone_mismatch" });
      if (row.designation !== rec.designation) verifyFailures.push({ app: rec.applicationNo, reason: "designation_mismatch" });
      if (!row.membershipTierId) verifyFailures.push({ app: rec.applicationNo, reason: "missing_tier" });
      if (row.membershipExpiresAt?.getTime() !== rec.validUpto.getTime()) {
        verifyFailures.push({ app: rec.applicationNo, reason: "expiry_mismatch" });
      }
      if (row._count.membershipOrders < 1) verifyFailures.push({ app: rec.applicationNo, reason: "missing_order" });
      const card = row.membershipCard;
      if (!card) {
        verifyFailures.push({ app: rec.applicationNo, reason: "missing_card" });
      } else {
        if (card.regNo !== rec.regNo || !isValidCardRegNo(card.regNo)) {
          verifyFailures.push({ app: rec.applicationNo, reason: `invalid_card_reg_${card.regNo}` });
        }
        if (!isCardToken(card.token) || seenTokens.has(card.token)) {
          verifyFailures.push({ app: rec.applicationNo, reason: "invalid_or_duplicate_token" });
        }
        seenTokens.add(card.token);
      }

      if (row.mustChangePassword) pendingSetupCount += 1;
      const d = row.designation ?? "UNKNOWN";
      dbDesignationCounts[d] = (dbDesignationCounts[d] ?? 0) + 1;
    }

    const totalUsersInDb = await prisma.user.count();
    const totalCardsInDb = await prisma.membershipCard.count();

    console.log("DB Verification Summary:", {
      expectedSheetMembers: merged.records.length,
      verifiedSheetMembersInDb: merged.records.length - verifyFailures.length,
      uniqueCardTokensVerified: seenTokens.size,
      pendingPasswordSetupCount: pendingSetupCount,
      dbDesignationCounts,
      totalUsersInDb,
      totalCardsInDb,
      verifyFailures: verifyFailures.length,
    });

    if (verifyFailures.length > 0) {
      console.error("Verification failures sample:", verifyFailures.slice(0, 15));
      throw new Error(`Verification failed for ${verifyFailures.length} member(s).`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("[import-sheet-members]", error);
  process.exit(1);
});
