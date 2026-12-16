import type { Role } from "@prisma/client";
import { contactLine } from "@/lib/account-contact";
import { getAuthContext } from "@/lib/auth/session";
import { getVerificationPolicy } from "@/lib/verification-policy";
import { getPublicSupportBanner } from "@/lib/support-banner";
import { LocalUserMenu } from "./LocalUserMenu";
import { PortalShell } from "./PortalNav";
import { PortalUserButton } from "./PortalUserButton";
import { SupportBannerStrip } from "./SupportBannerStrip";

function userInitials(firstName: string | null, lastName: string | null, fallback: string): string {
  const parts = [firstName, lastName]
    .filter(Boolean)
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  if (parts.length === 1 && parts[0]!.length >= 2) return parts[0]!.slice(0, 2).toUpperCase();
  if (parts.length === 1) return parts[0]![0]!.toUpperCase();
  return fallback.slice(0, 2).toUpperCase();
}

/** Dashboard chrome with env-aware sidebar links. */
export async function DashShell({
  role,
  currentPath,
  userSlot,
  verifiedByAdmin,
  children,
}: {
  role: Role | null;
  currentPath?: string;
  userSlot?: React.ReactNode;
  /** The AINF team verified this member: no verification steps to offer. */
  verifiedByAdmin?: boolean;
  children: React.ReactNode;
}) {
  const policy = getVerificationPolicy();
  const [supportBanner, ctx] = await Promise.all([
    getPublicSupportBanner(),
    role !== null && !userSlot ? getAuthContext() : Promise.resolve(null),
  ]);

  let resolvedSlot = userSlot;
  if (!resolvedSlot) {
    if (ctx && !ctx.clerkId.startsWith("user_")) {
      const displayName =
        [ctx.user.firstName, ctx.user.lastName].filter(Boolean).join(" ").trim() || "AINF Member";
      const subParts = [
        ctx.user.designation,
        contactLine({
          email: ctx.user.email,
          phone: ctx.user.phone,
          aadhaarLast4: ctx.user.aadhaarLast4,
          applicationNo: ctx.user.applicationNo,
        }),
      ].filter(Boolean);
      resolvedSlot = (
        <LocalUserMenu
          name={displayName}
          subtitle={subParts.join(" · ")}
          initials={userInitials(ctx.user.firstName, ctx.user.lastName, displayName)}
        />
      );
    } else {
      resolvedSlot = <PortalUserButton />;
    }
  }

  return (
    <PortalShell
      role={role}
      currentPath={currentPath}
      userSlot={resolvedSlot}
      variant="dash"
      methods={{ didit: policy.didit, pan: policy.pan, otp: policy.otp, verifiedByAdmin }}
      supportBanner={
        supportBanner ? <SupportBannerStrip banner={supportBanner} /> : null
      }
    >
      {children}
    </PortalShell>
  );
}
