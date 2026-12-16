import type { Metadata } from "next";
import { requirePageAuth } from "@/lib/auth/guard";
import { safeSignInReturn } from "@/lib/donation-rules";
import { isDatabaseConfigured } from "@/lib/env";
import { DashShell } from "@/components/portal/DashShell";
import { SetPasswordForm } from "@/components/portal/SetPasswordForm";
import { SetupNotice } from "@/components/portal/SetupNotice";

export const metadata: Metadata = { title: "Set password" };
export const dynamic = "force-dynamic";

export default async function SetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect_url?: string }>;
}) {
  if (!isDatabaseConfigured) {
    return <SetupNotice feature="The account database" keys={["DATABASE_URL", "DIRECT_URL"]} />;
  }

  const { user, role } = await requirePageAuth("/account/set-password", { allowPasswordSetup: true });
  const params = await searchParams;
  const next = safeSignInReturn(params.redirect_url);

  return (
    <DashShell role={role} currentPath="/account/set-password" verifiedByAdmin={Boolean(user.identityVerifiedByAdminAt)}>
      <main className="pt-main pt-main--narrow">
        <h1 className="pt-title">
          {user.mustChangePassword ? "Set your own password" : "Password settings"}
        </h1>
        <p className="pt-subtitle">
          {user.mustChangePassword
            ? "Your account was created with a temporary password. Create a personal password to unlock your portal and membership card."
            : "Update the password you use with your Aadhaar ID or mobile number."}
        </p>
        <SetPasswordForm
          mustChangePassword={user.mustChangePassword}
          hasLocalPassword={Boolean(user.passwordHash)}
          next={next}
        />
      </main>
    </DashShell>
  );
}
