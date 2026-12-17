import type { Metadata } from "next";
import Link from "next/link";
import { Prisma, Role } from "@prisma/client";
import { AuditAction } from "@/lib/audit";
import { requirePageSuperAdmin } from "@/lib/auth/guard";
import { db } from "@/lib/db";
import { isClerkConfigured, isDatabaseConfigured, officialWhatsAppDigits } from "@/lib/env";
import {
  emptyOtp,
  otpCountsFromActions,
  summariseUserVerification,
} from "@/lib/verification-summary";
import { DashShell } from "@/components/portal/DashShell";
import { Pagination } from "@/components/portal/Pagination";
import { RoleBadge } from "@/components/portal/PortalChrome";
import { UserStatusBadge } from "@/components/portal/StatusBadge";
import { SetupNotice } from "@/components/portal/SetupNotice";
import { formatDay } from "@/lib/format-date";
import { expireDueMemberships } from "@/lib/membership-pay";
import { membershipIsLive } from "@/lib/membership-state";
import { UserRowActions } from "@/components/portal/AdminActions";
import { contactLine } from "@/lib/account-contact";
import { DEFAULT_MEMBER_TEMP_PASSWORD, hashAadhaar, normalizeAadhaarDigits } from "@/lib/member-auth";
import { suspensionForAdmin } from "@/lib/suspension";
import { PortalSelect } from "@/components/portal/PortalSelect";
import { CreateMemberDialog } from "@/components/portal/CreateMemberDialog";
import { ExportMembersDialog } from "@/components/portal/ExportMembersDialog";
import { QuickWhatsAppButton } from "@/components/portal/WhatsAppShareControl";
import { VerifyMethodStack } from "@/components/portal/VerifyMethods";

export const metadata: Metadata = { title: "Users" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 8;

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; role?: string; page?: string }>;
}) {
  if (!isClerkConfigured || !isDatabaseConfigured) {
    return (
      <SetupNotice
        feature="The portal"
        keys={["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "CLERK_SECRET_KEY", "DATABASE_URL"]}
      />
    );
  }

  const { role: viewerRole, user: viewer } = await requirePageSuperAdmin();
  await expireDueMemberships();
  const params = await searchParams;

  const query = (params.q ?? "").trim();
  const roleFilter = params.role && params.role in Role ? (params.role as Role) : undefined;
  const page = Math.max(1, Number(params.page ?? "1") || 1);

  const aadhaarDigits = query ? normalizeAadhaarDigits(query) : null;
  const where: Prisma.UserWhereInput = {
    ...(roleFilter ? { role: roleFilter } : {}),
    ...(query
      ? {
          OR: [
            { email: { contains: query, mode: "insensitive" as const } },
            { firstName: { contains: query, mode: "insensitive" as const } },
            { lastName: { contains: query, mode: "insensitive" as const } },
            { phone: { contains: query } },
            { applicationNo: { contains: query, mode: "insensitive" as const } },
            { designation: { contains: query, mode: "insensitive" as const } },
            { aadhaarLast4: { contains: query } },
            { membershipCard: { is: { regNo: { contains: query, mode: "insensitive" as const } } } },
            ...(aadhaarDigits ? [{ aadhaarHash: hashAadhaar(aadhaarDigits) }] : []),
          ],
        }
      : {}),
  };

  const [users, total] = await Promise.all([
    db.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        membershipTier: { select: { badge: true, badgeColor: true, name: true } },
        membershipCard: { select: { regNo: true, token: true } },
        kycVerifications: {
          orderBy: { createdAt: "desc" },
          select: { status: true, createdAt: true },
        },
        panVerifications: {
          orderBy: { createdAt: "desc" },
          select: {
            status: true,
            panLast4: true,
            nameMatch: true,
            dobMatch: true,
            createdAt: true,
          },
        },
      },
    }),
    db.user.count({ where }),
  ]);

  const otpGrouped =
    users.length === 0
      ? []
      : await db.auditLog.groupBy({
          by: ["actorUserId", "action"],
          where: {
            actorUserId: { in: users.map((user) => user.id) },
            action: { in: [AuditAction.OtpSent, AuditAction.OtpVerified, AuditAction.OtpFailed] },
          },
          _count: { _all: true },
        });

  const otpByUser = new Map<string, ReturnType<typeof emptyOtp>>();
  for (const row of otpGrouped) {
    if (!row.actorUserId) continue;
    const current = otpByUser.get(row.actorUserId) ?? emptyOtp();
    const next = otpCountsFromActions([{ action: row.action, count: row._count._all }]);
    otpByUser.set(row.actorUserId, {
      sent: current.sent + next.sent,
      verified: current.verified + next.verified,
      failed: current.failed + next.failed,
    });
  }

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <DashShell role={viewerRole} currentPath="/admin/users">
      <main className="pt-main">
        <div className="pt-page-head">
          <div>
            <h1 className="pt-title">Users</h1>
            <p className="pt-subtitle">
              {total} account{total === 1 ? "" : "s"}. Changing a role updates Postgres and mirrors to
              Clerk immediately; the change is audited with your identity attached.
            </p>
          </div>
          <div className="pt-page-head__actions">
            <ExportMembersDialog initialQuery={query} initialRole={roleFilter ?? ""} />
            <CreateMemberDialog officialWhatsApp={officialWhatsAppDigits} />
          </div>
        </div>

        <form method="get" className="pt-card" style={{ marginBottom: 18 }}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div style={{ flex: "1 1 220px" }}>
              <label className="pt-label" htmlFor="q">
                Search
              </label>
              <input maxLength={100}
                id="q"
                name="q"
                className="pt-input"
                defaultValue={query}
                placeholder="Name, mobile, Aadhaar, Regd. No., or email"
              />
            </div>
            <div style={{ flex: "0 0 180px" }}>
              <label className="pt-label" htmlFor="role">
                Role
              </label>
              <PortalSelect
                id="role"
                name="role"
                defaultValue={roleFilter ?? ""}
                options={[
                  { value: "", label: "All roles" },
                  { value: Role.USER, label: "Member" },
                  { value: Role.VERIFIED_USER, label: "Verified member" },
                  { value: Role.SUPER_ADMIN, label: "Super admin" },
                ]}
              />
            </div>
            <button type="submit" className="pt-btn pt-btn--secondary">
              Apply
            </button>
          </div>
        </form>

        <section className="pt-card pt-card--flush">
          {users.length === 0 ? (
            <p className="pt-empty">No users match these filters.</p>
          ) : (
            <div className="pt-table-wrap pt-users-wrap">
              <table className="pt-table pt-table--users">
                <thead>
                  <tr>
                    <th className="pt-ut-user">User</th>
                    <th className="pt-ut-role">Role</th>
                    <th className="pt-ut-plan">Membership</th>
                    <th className="pt-ut-verify">Verification</th>
                    <th className="pt-ut-status">Status</th>
                    <th className="pt-ut-joined">Joined</th>
                    <th className="pt-ut-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr key={user.id}>
                      <td className="pt-ut-user">
                        <Link href={`/admin/crm/${user.id}`} className="pt-user-link">
                          <div style={{ fontSize: 13.5 }}>
                            {[user.firstName, user.lastName].filter(Boolean).join(" ") || "—"}
                          </div>
                          <div className="pt-users-contact">{contactLine(user)}</div>
                        </Link>
                      </td>
                      <td className="pt-ut-role">
                        <RoleBadge role={user.role} />
                      </td>
                      <td className="pt-ut-plan">
                        {membershipIsLive(user) && user.membershipTier ? (
                          <span
                            className="pt-plan-badge"
                            style={{
                              background: `${user.membershipTier.badgeColor}22`,
                              color: user.membershipTier.badgeColor,
                            }}
                          >
                            {user.membershipTier.badge}
                          </span>
                        ) : (
                          <span className="pt-pill pt-pill--muted">No plan</span>
                        )}
                      </td>
                      <td className="pt-ut-verify">
                        <VerifyMethodStack
                          compact
                          summary={summariseUserVerification({
                            kycStatus: user.kycStatus,
                            phone: user.phone,
                            kyc: user.kycVerifications,
                            pan: user.panVerifications,
                            otp: otpByUser.get(user.id) ?? emptyOtp(),
                          })}
                        />
                      </td>
                      <td className="pt-ut-status">
                        <UserStatusBadge status={user.status} />
                        {user.status === "SUSPENDED" ? (
                          <span className="pt-status-until">
                            {user.suspendedUntil ? `until ${formatDay(user.suspendedUntil)}` : "until reinstated"}
                          </span>
                        ) : null}
                      </td>
                      <td className="pt-ut-joined">{formatDay(user.createdAt)}</td>
                      <td className="pt-ut-actions">
                        <div className="pt-btn-row" style={{ alignItems: "center" }}>
                          {user.role !== Role.SUPER_ADMIN ? (
                            <QuickWhatsAppButton
                              userId={user.id}
                              compact
                              label={user.mustChangePassword ? "WhatsApp pass" : "WhatsApp"}
                              member={{
                                memberName: [user.firstName, user.lastName].filter(Boolean).join(" ") || "Member",
                                designation: user.designation,
                                applicationNo: user.applicationNo,
                                regNo: user.membershipCard?.regNo ?? null,
                                phone: user.phone,
                                aadhaarLast4: user.aadhaarLast4,
                                mustChangePassword: user.mustChangePassword,
                                defaultTempPasswordHint: DEFAULT_MEMBER_TEMP_PASSWORD,
                                cardToken: user.membershipCard?.token ?? null,
                                officialWhatsApp: officialWhatsAppDigits,
                              }}
                            />
                          ) : null}
                          <UserRowActions
                            userId={user.id}
                            role={user.role}
                            status={user.status}
                            isSelf={user.id === viewer.id}
                            contact={{ email: user.email, phone: user.phone }}
                            firstName={user.firstName}
                            suspension={suspensionForAdmin(user)}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <Pagination
          page={page}
          pages={pages}
          total={total}
          pageSize={PAGE_SIZE}
          hrefFor={(next) =>
            `/admin/users?page=${next}${query ? `&q=${encodeURIComponent(query)}` : ""}${roleFilter ? `&role=${roleFilter}` : ""}`
          }
        />
      </main>
    </DashShell>
  );
}
