"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition, type FormEvent } from "react";
import { createPortal } from "react-dom";

const DESIGNATION_OPTIONS = ["MEMBER", "OBSERVER", "HEAD OBSERVER", "SECRETARY"] as const;

export type EditableMemberSnapshot = {
  id: string;
  firstName: string;
  lastName: string | null;
  fatherName: string | null;
  address: string | null;
  designation: string | null;
  phone: string | null;
  aadhaarLast4: string | null;
  email: string;
  applicationNo: string | null;
  regNo: string | null;
  validFrom: string;
  validUpto: string;
  featuredOnTeam: boolean;
};

function phoneInputValue(raw: string | null): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  return digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits || raw;
}

/** Modal editor letting Super Admin fill missing sheet fields or update any member details later. */
export function EditMemberDialog({
  member,
  compact = false,
}: {
  member: EditableMemberSnapshot;
  compact?: boolean;
}) {
  const router = useRouter();
  const titleId = useId();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState(member.firstName);
  const [lastName, setLastName] = useState(member.lastName ?? "");
  const [fatherName, setFatherName] = useState(member.fatherName ?? "");
  const [address, setAddress] = useState(member.address ?? "");
  const [designation, setDesignation] = useState<string>(member.designation || "MEMBER");
  const [phone, setPhone] = useState(phoneInputValue(member.phone));
  const [aadhaar, setAadhaar] = useState("");
  const [clearAadhaar, setClearAadhaar] = useState(false);
  const [email, setEmail] = useState(member.email);
  const [applicationNo, setApplicationNo] = useState(member.applicationNo ?? "");
  const [regNo, setRegNo] = useState(member.regNo ?? "");
  const [validFrom, setValidFrom] = useState(member.validFrom);
  const [validUpto, setValidUpto] = useState(member.validUpto);
  const [featuredOnTeam, setFeaturedOnTeam] = useState(member.featuredOnTeam);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    document.documentElement.classList.add("pt-modal-open");
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.classList.remove("pt-modal-open");
      document.removeEventListener("keydown", onKey);
    };
  }, [open, busy]);

  function openModal() {
    setFirstName(member.firstName);
    setLastName(member.lastName ?? "");
    setFatherName(member.fatherName ?? "");
    setAddress(member.address ?? "");
    setDesignation(member.designation || "MEMBER");
    setPhone(phoneInputValue(member.phone));
    setAadhaar("");
    setClearAadhaar(false);
    setEmail(member.email);
    setApplicationNo(member.applicationNo ?? "");
    setRegNo(member.regNo ?? "");
    setValidFrom(member.validFrom);
    setValidUpto(member.validUpto);
    setFeaturedOnTeam(member.featuredOnTeam);
    setError(null);
    setOpen(true);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!firstName.trim()) {
      setError("Enter the member's full name.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(member.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "updateDetails",
          firstName,
          lastName: lastName || null,
          fatherName: fatherName || null,
          address: address || null,
          designation,
          phone: phone || null,
          aadhaar: clearAadhaar ? null : aadhaar || undefined,
          clearAadhaar,
          email: email || undefined,
          applicationNo: applicationNo || null,
          regNo: regNo || null,
          validFrom: validFrom || null,
          validUpto: validUpto || null,
          featuredOnTeam,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) {
        setError(payload.message || "Could not update member details.");
        return;
      }
      setOpen(false);
      startTransition(() => router.refresh());
    } catch {
      setError("Request failed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={compact ? "pt-btn pt-btn--sm pt-btn--secondary" : "pt-btn pt-btn--secondary"}
        onClick={openModal}
        disabled={pending}
      >
        Edit details
      </button>

      {mounted && open
        ? createPortal(
            <div className="pt-modal is-open" role="presentation">
              <button
                type="button"
                className="pt-modal__backdrop"
                aria-label="Close edit dialog"
                tabIndex={-1}
                onClick={() => {
                  if (!busy) setOpen(false);
                }}
              />
              <div
                className="pt-modal__panel pt-modal__panel--wide"
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 10 }}>
                  <div>
                    <h2 className="pt-modal__title" id={titleId} style={{ marginBottom: 2 }}>
                      Edit member details
                    </h2>
                    <p className="pt-modal__body" style={{ marginBottom: 0, fontSize: 13 }}>
                      Update profile details, fill missing sheet phone/Aadhaar numbers, adjust designation, or change ID dates.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="pt-btn pt-btn--ghost pt-btn--sm"
                    disabled={busy}
                    onClick={() => setOpen(false)}
                  >
                    Close
                  </button>
                </div>

                <form noValidate onSubmit={onSubmit} style={{ display: "grid", gap: 10 }}>
                  <div className="pt-create-group">
                    <div className="pt-create-group__title">1 · Identity &amp; Contact Details</div>
                    <div className="pt-form-grid-3">
                      <label className="pt-label">
                        Full Name *
                        <input
                          required
                          maxLength={80}
                          className="pt-input"
                          value={firstName}
                          onChange={(e) => setFirstName(e.target.value)}
                        />
                      </label>
                      <label className="pt-label">
                        Designation *
                        <select
                          className="pt-select"
                          value={DESIGNATION_OPTIONS.includes(designation as (typeof DESIGNATION_OPTIONS)[number]) ? designation : "MEMBER"}
                          onChange={(e) => setDesignation(e.target.value)}
                        >
                          {DESIGNATION_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="pt-label">
                        Area / State
                        <input
                          maxLength={120}
                          className="pt-input"
                          placeholder="e.g. JHARKHAND"
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                        />
                      </label>
                      <label className="pt-label">
                        Mobile Number (10 digits)
                        <input
                          maxLength={16}
                          className="pt-input"
                          inputMode="tel"
                          placeholder="Add 10-digit mobile"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                        />
                      </label>
                      <label className="pt-label">
                        Aadhaar ID (12 digits)
                        <input
                          maxLength={20}
                          className="pt-input"
                          inputMode="numeric"
                          disabled={clearAadhaar}
                          placeholder={
                            member.aadhaarLast4
                              ? `•••• ${member.aadhaarLast4} saved (enter to update)`
                              : "Add 12-digit Aadhaar ID"
                          }
                          value={aadhaar}
                          onChange={(e) => setAadhaar(e.target.value)}
                        />
                      </label>
                      <label className="pt-label">
                        Father&apos;s / Guardian&apos;s Name
                        <input
                          maxLength={80}
                          className="pt-input"
                          placeholder="Father's name"
                          value={fatherName}
                          onChange={(e) => setFatherName(e.target.value)}
                        />
                      </label>
                    </div>
                  </div>

                  <div className="pt-create-group">
                    <div className="pt-create-group__title">2 · Registry, Card Number &amp; Validity Dates</div>
                    <div className="pt-form-grid-3">
                      <label className="pt-label">
                        Email
                        <input
                          maxLength={160}
                          type="email"
                          className="pt-input"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                        />
                      </label>
                      <label className="pt-label">
                        Application No.
                        <input
                          maxLength={32}
                          className="pt-input"
                          placeholder="e.g. 811538"
                          value={applicationNo}
                          onChange={(e) => setApplicationNo(e.target.value)}
                        />
                      </label>
                      <label className="pt-label">
                        Registration No. (ID Card)
                        <input
                          maxLength={24}
                          className="pt-input"
                          placeholder="e.g. AINF009586"
                          value={regNo}
                          onChange={(e) => setRegNo(e.target.value)}
                        />
                      </label>
                      <label className="pt-label">
                        Last Name (optional)
                        <input
                          maxLength={60}
                          className="pt-input"
                          placeholder="Optional"
                          value={lastName}
                          onChange={(e) => setLastName(e.target.value)}
                        />
                      </label>
                      <div style={{ display: "grid", gap: 6, alignContent: "end" }}>
                        <label className={`pt-check-pill${featuredOnTeam ? " is-checked" : ""}`}>
                          <input
                            type="checkbox"
                            checked={featuredOnTeam}
                            onChange={(e) => setFeaturedOnTeam(e.target.checked)}
                          />
                          <span>Show on &ldquo;Meet the AINF Team&rdquo;</span>
                        </label>
                      </div>
                      <div className="pt-form-grid-2" style={{ gap: 8 }}>
                        <label className="pt-label">
                          Valid from
                          <input
                            type="date"
                            className="pt-input"
                            value={validFrom}
                            onChange={(e) => setValidFrom(e.target.value)}
                          />
                        </label>
                        <label className="pt-label">
                          Valid until
                          <input
                            type="date"
                            className="pt-input"
                            value={validUpto}
                            onChange={(e) => setValidUpto(e.target.value)}
                          />
                        </label>
                      </div>
                    </div>
                  </div>

                  {member.aadhaarLast4 ? (
                    <label className="pt-check-pill" style={{ width: "fit-content" }}>
                      <input
                        type="checkbox"
                        checked={clearAadhaar}
                        onChange={(e) => {
                          setClearAadhaar(e.target.checked);
                          if (e.target.checked) setAadhaar("");
                        }}
                      />
                      <span>Remove existing Aadhaar ID (•••• {member.aadhaarLast4})</span>
                    </label>
                  ) : null}

                  {error ? <p className="pt-alert pt-alert--error" style={{ margin: 0 }}>{error}</p> : null}

                  <div className="pt-modal__actions" style={{ marginTop: 2, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                    <button
                      type="button"
                      className="pt-btn pt-btn--ghost"
                      disabled={busy}
                      onClick={() => setOpen(false)}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="pt-btn pt-btn--primary" disabled={busy}>
                      {busy ? "Saving…" : "Save changes"}
                    </button>
                  </div>
                </form>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
