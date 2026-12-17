"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/portal/ConfirmDialog";
import { PortalDateField } from "@/components/portal/PortalDateField";
import { PortalSelect } from "@/components/portal/PortalSelect";
import { QuickWhatsAppButton, WhatsAppCredentialBox } from "@/components/portal/WhatsAppShareControl";

export type GrantTier = { id: string; name: string; badge: string; active: boolean };

const LENGTHS = [
  { value: "1m", label: "1 month" },
  { value: "3m", label: "3 months" },
  { value: "6m", label: "6 months" },
  { value: "1y", label: "1 year" },
  { value: "2y", label: "2 years" },
  { value: "5y", label: "5 years" },
  { value: "custom", label: "Until a date" },
] as const;

type Length = (typeof LENGTHS)[number]["value"];

async function postJson(url: string, body: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: response.ok, payload };
}

/** Free membership on any plan for a signed-up account. Card issues automatically. */
export function GrantMembershipButton({
  userId,
  tiers,
  current,
  suspended,
  compact = false,
}: {
  userId: string;
  tiers: GrantTier[];
  current: { tierName: string; untilLabel: string; recurring: boolean } | null;
  suspended: boolean;
  compact?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tierId, setTierId] = useState(tiers.find((tier) => tier.active)?.id ?? tiers[0]?.id ?? "");
  const [length, setLength] = useState<Length>("1y");
  const [until, setUntil] = useState("");
  const [note, setNote] = useState("");
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (tiers.length === 0) {
    return <span className="pt-hint">Create a plan first to grant membership.</span>;
  }

  function close() {
    if (busy) return;
    setOpen(false);
    setError(null);
  }

  async function submit() {
    if (!tierId) {
      setError("Choose a plan.");
      return;
    }
    if (length === "custom" && !until) {
      setError("Pick the date the membership ends.");
      return;
    }
    setBusy(true);
    setError(null);
    const { ok, payload } = await postJson(`/api/admin/users/${userId}/membership/grant`, {
      tierId,
      length,
      until: length === "custom" ? until : undefined,
      note: note.trim() || undefined,
      notify,
    });
    setBusy(false);
    if (!ok) {
      setError(String(payload.message ?? "Could not grant membership."));
      return;
    }
    const regNo = payload.cardRegNo ? ` Card ${String(payload.cardRegNo)} issued.` : "";
    setDone(`Membership granted until ${String(payload.expiresLabel ?? "")}.${regNo}`);
    setOpen(false);
    setNote("");
    startTransition(() => router.refresh());
  }

  const chosen = tiers.find((tier) => tier.id === tierId);

  return (
    <>
      <button
        type="button"
        className={compact ? "pt-btn pt-btn--sm pt-btn--primary" : "pt-btn pt-btn--primary"}
        disabled={pending}
        onClick={() => setOpen(true)}
      >
        {current ? "Change or extend for free" : "Make member (free)"}
      </button>
      {done ? (
        <p className="pt-hint" role="status" style={{ margin: "8px 0 0" }}>
          {done}
        </p>
      ) : null}
      <ConfirmDialog
        open={open}
        title={current ? "Grant a new membership term" : "Make this account a member"}
        body="No payment and no identity check. The badge goes live now and the membership card is issued automatically."
        confirmLabel={chosen ? `Grant ${chosen.name}` : "Grant membership"}
        busy={busy}
        onCancel={close}
        onConfirm={() => void submit()}
      >
        <div className="pt-grant">
          <label className="pt-label" htmlFor={`grant-tier-${userId}`}>
            Plan and badge
          </label>
          <PortalSelect
            id={`grant-tier-${userId}`}
            ariaLabel="Plan"
            value={tierId}
            options={tiers.map((tier) => ({
              value: tier.id,
              label: tier.name,
              hint: `${tier.badge}${tier.active ? "" : " · hidden from members"}`,
            }))}
            onChange={setTierId}
          />

          <p className="pt-label" style={{ margin: "14px 0 6px" }}>
            How long
          </p>
          <div className="pt-segment pt-segment--wrap" role="radiogroup" aria-label="Membership length">
            {LENGTHS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={length === option.value}
                className={`pt-segment__btn${length === option.value ? " is-on" : ""}`}
                onClick={() => setLength(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          {length === "custom" ? (
            <div style={{ marginTop: 10 }}>
              <PortalDateField
                id={`grant-until-${userId}`}
                ariaLabel="Membership ends on"
                value={until}
                placeholder="Ends on"
                onChange={setUntil}
              />
            </div>
          ) : null}

          <label className="pt-label" htmlFor={`grant-note-${userId}`} style={{ marginTop: 14 }}>
            Note for the audit log (optional)
          </label>
          <textarea
            id={`grant-note-${userId}`}
            className="pt-textarea"
            rows={2}
            maxLength={500}
            value={note}
            placeholder="Why this account is getting membership"
            onChange={(event) => setNote(event.target.value)}
          />
          <label className="pt-check">
            <input type="checkbox" checked={notify} onChange={(event) => setNotify(event.target.checked)} />
            Email the member that they are now a member
          </label>

          {current ? (
            <p className="pt-alert pt-alert--warning" style={{ marginTop: 12 }}>
              This replaces the current {current.tierName} term (until {current.untilLabel}).
              {current.recurring ? " Their Razorpay auto-renew will be stopped so they are not charged again." : ""}
            </p>
          ) : null}
          {suspended ? (
            <p className="pt-alert pt-alert--warning" style={{ marginTop: 12 }}>
              This account is suspended. The badge is recorded now; the card is issued once they are reinstated.
            </p>
          ) : null}
          {error ? <p className="pt-alert pt-alert--error">{error}</p> : null}
        </div>
      </ConfirmDialog>
    </>
  );
}

/** Skip Didit, PAN, and OTP for one member, or take that back. */
export function IdentityAdminControls({
  userId,
  adminVerified,
  verified,
}: {
  userId: string;
  adminVerified: { atLabel: string; byEmail: string | null; note: string | null } | null;
  verified: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState<null | "verify" | "remove">(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function submit(action: "verify" | "remove") {
    setBusy(true);
    setError(null);
    const { ok, payload } = await postJson(
      `/api/admin/users/${userId}/identity`,
      action === "verify" ? { action, note: note.trim() || undefined, notify } : { action }
    );
    setBusy(false);
    if (!ok) {
      setError(String(payload.message ?? "Could not update verification."));
      return;
    }
    setOpen(null);
    setNote("");
    startTransition(() => router.refresh());
  }

  return (
    <div className="pt-identity-admin">
      {adminVerified ? (
        <div className="pt-identity-admin__state">
          <span className="pt-badge pt-badge--success">
            <span className="pt-badge__dot" aria-hidden="true" />
            Verified by admin
          </span>
          <span className="pt-hint">
            {adminVerified.atLabel}
            {adminVerified.byEmail ? ` · by ${adminVerified.byEmail}` : ""}
            {adminVerified.note ? ` · ${adminVerified.note}` : ""}
          </span>
        </div>
      ) : null}
      <div className="pt-btn-row">
        {adminVerified ? (
          <button type="button" className="pt-btn pt-btn--secondary" disabled={pending} onClick={() => setOpen("remove")}>
            Remove admin verification
          </button>
        ) : (
          <button type="button" className="pt-btn pt-btn--secondary" disabled={pending} onClick={() => setOpen("verify")}>
            {verified ? "Mark verified by admin" : "Verify identity (skip checks)"}
          </button>
        )}
      </div>

      <ConfirmDialog
        open={open === "verify"}
        title="Verify this identity without checks?"
        body="Skips Didit, PAN, and the mobile code. The member becomes a verified member and can take any plan. This is recorded with your name."
        confirmLabel="Yes, verify"
        busy={busy}
        onCancel={() => {
          if (!busy) {
            setOpen(null);
            setError(null);
          }
        }}
        onConfirm={() => void submit("verify")}
      >
        <label className="pt-label" htmlFor={`identity-note-${userId}`}>
          Reason (optional)
        </label>
        <textarea
          id={`identity-note-${userId}`}
          className="pt-textarea"
          rows={2}
          maxLength={500}
          value={note}
          placeholder="e.g. Documents checked in person at the Nala office"
          onChange={(event) => setNote(event.target.value)}
        />
        <label className="pt-check">
          <input type="checkbox" checked={notify} onChange={(event) => setNotify(event.target.checked)} />
          Email the member that they are verified
        </label>
        {error ? <p className="pt-alert pt-alert--error">{error}</p> : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={open === "remove"}
        title="Remove admin verification?"
        body="Their identity status goes back to what their own Didit, PAN, and mobile-code records show. If those are not enough, they lose verified member access. An active membership is not ended."
        confirmLabel="Yes, remove"
        tone="danger"
        busy={busy}
        onCancel={() => {
          if (!busy) {
            setOpen(null);
            setError(null);
          }
        }}
        onConfirm={() => void submit("remove")}
      >
        {error ? <p className="pt-alert pt-alert--error">{error}</p> : null}
      </ConfirmDialog>
    </div>
  );
}


/** Issues or resets a temporary password that forces personal setup at next sign-in. */
export function ResetTempPasswordButton({
  userId,
  mustChangePassword,
  hasPassword,
  memberName,
  designation = null,
  applicationNo = null,
  regNo = null,
  phone = null,
  aadhaarLast4 = null,
  cardToken = null,
  officialWhatsApp = null,
  defaultTempPasswordHint = null,
  compact = false,
}: {
  userId: string;
  mustChangePassword: boolean;
  hasPassword: boolean;
  memberName?: string;
  designation?: string | null;
  applicationNo?: string | null;
  regNo?: string | null;
  phone?: string | null;
  aadhaarLast4?: string | null;
  cardToken?: string | null;
  officialWhatsApp?: string | null;
  defaultTempPasswordHint?: string | null;
  compact?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tempPassword, setTempPassword] = useState("");
  const [issuedPassword, setIssuedPassword] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    const trimmed = tempPassword.trim();
    const { ok, payload } = await postJson(
      `/api/admin/users/${encodeURIComponent(userId)}/password`,
      trimmed ? { tempPassword: trimmed } : {}
    );
    setBusy(false);
    if (!ok) {
      setError(typeof payload.message === "string" ? payload.message : "Could not reset temporary password.");
      return;
    }
    const assigned = typeof payload.tempPassword === "string" ? payload.tempPassword : trimmed || null;
    setOpen(false);
    setTempPassword("");
    setIssuedPassword(assigned);
    setDone(
      assigned
        ? `Temporary password set to ${assigned}. Member must set a new password at next sign-in.`
        : "Temporary password set. Member must set a new password at next sign-in."
    );
    startTransition(() => router.refresh());
  }

  return (
    <div style={{ display: "inline-flex", flexDirection: "column", gap: 6 }}>
      <div className="pt-btn-row">
        <button
          type="button"
          className={compact ? "pt-btn pt-btn--sm pt-btn--secondary" : "pt-btn pt-btn--secondary"}
          disabled={pending}
          onClick={() => {
            setError(null);
            setDone(null);
            setOpen(true);
          }}
        >
          {hasPassword ? (mustChangePassword ? "Re-issue temp password" : "Reset to temp password") : "Set temp password"}
        </button>
        {memberName && (mustChangePassword || issuedPassword) ? (
          <QuickWhatsAppButton
            userId={userId}
            compact={compact}
            label="Send temp password on WhatsApp"
            member={{
              memberName,
              designation,
              applicationNo,
              regNo,
              phone,
              aadhaarLast4,
              tempPassword: issuedPassword,
              mustChangePassword: mustChangePassword || Boolean(issuedPassword),
              defaultTempPasswordHint,
              cardToken,
              officialWhatsApp,
            }}
          />
        ) : null}
      </div>
      {done ? <span className="pt-hint">{done}</span> : null}
      {issuedPassword && memberName ? (
        <WhatsAppCredentialBox
          userId={userId}
          member={{
            memberName,
            designation,
            applicationNo,
            regNo,
            phone,
            aadhaarLast4,
            tempPassword: issuedPassword,
            cardToken,
            officialWhatsApp,
          }}
        />
      ) : null}

      <ConfirmDialog
        open={open}
        title="Set a temporary password?"
        body="Active sessions are signed out and the member will be required to choose their own password as soon as they sign in with this temporary password."
        confirmLabel="Confirm temp password"
        busy={busy}
        onCancel={() => {
          if (!busy) {
            setOpen(false);
            setError(null);
          }
        }}
        onConfirm={() => void submit()}
      >
        <label className="pt-label" htmlFor={`temp-password-${userId}`}>
          Temporary password (optional — leave blank for default)
        </label>
        <input
          id={`temp-password-${userId}`}
          type="text"
          className="pt-input"
          autoComplete="off"
          placeholder="Leave blank for default temp password"
          value={tempPassword}
          onChange={(event) => setTempPassword(event.target.value)}
        />
        {error ? <p className="pt-alert pt-alert--error">{error}</p> : null}
      </ConfirmDialog>
    </div>
  );
}

/** Toggles whether a verified member appears in the public "Meet the AINF Team" cards. */
export function FeatureOnTeamButton({
  userId,
  featured,
  compact = false,
}: {
  userId: string;
  featured: boolean;
  compact?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState(featured);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "setFeaturedOnTeam", featured: !state }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        message?: string;
        featuredOnTeam?: boolean;
      };
      if (!response.ok) {
        setError(payload.message || "Could not update team visibility.");
        return;
      }
      setState(Boolean(payload.featuredOnTeam));
      startTransition(() => router.refresh());
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "inline-flex", flexDirection: "column", gap: 6 }}>
      <button
        type="button"
        className={compact ? "pt-btn pt-btn--sm pt-btn--secondary" : "pt-btn pt-btn--secondary"}
        disabled={busy || pending}
        onClick={() => void toggle()}
      >
        {busy ? "Saving…" : state ? "Featured on About team (Remove)" : "Feature on About team"}
      </button>
      {error ? <p className="pt-alert pt-alert--error">{error}</p> : null}
    </div>
  );
}

