"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { WhatsAppCredentialBox } from "@/components/portal/WhatsAppShareControl";

const DESIGNATION_OPTIONS = [
  { value: "MEMBER", label: "MEMBER" },
  { value: "OBSERVER", label: "OBSERVER" },
  { value: "HEAD OBSERVER", label: "HEAD OBSERVER" },
  { value: "SECRETARY", label: "SECRETARY" },
] as const;

type CreatedSummary = {
  id: string;
  applicationNo: string;
  phone: string | null;
  aadhaarLast4: string | null;
  firstName: string;
  lastName: string | null;
  designation: string | null;
  featuredOnTeam: boolean;
  regNo: string | null;
  cardToken: string | null;
  tempPassword: string;
};

/** Modal form allowing a super admin to manually create and verify any member with temp password and ID card. */
export function CreateMemberDialog({ officialWhatsApp = null }: { officialWhatsApp?: string | null }) {
  const router = useRouter();
  const titleId = useId();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedSummary | null>(null);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [fatherName, setFatherName] = useState("");
  const [designation, setDesignation] = useState<(typeof DESIGNATION_OPTIONS)[number]["value"]>("MEMBER");
  const [phone, setPhone] = useState("");
  const [aadhaar, setAadhaar] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [applicationNo, setApplicationNo] = useState("");
  const [regNo, setRegNo] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validUpto, setValidUpto] = useState("");
  const [tempPassword, setTempPassword] = useState("");
  const [verified, setVerified] = useState(true);
  const [issueCard, setIssueCard] = useState(true);
  const [featuredOnTeam, setFeaturedOnTeam] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.documentElement.classList.add("pt-modal-open");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("pt-modal-open");
    };
  }, [open, busy]);

  function resetForm() {
    setFirstName("");
    setLastName("");
    setFatherName("");
    setDesignation("MEMBER");
    setPhone("");
    setAadhaar("");
    setEmail("");
    setAddress("");
    setApplicationNo("");
    setRegNo("");
    setValidFrom("");
    setValidUpto("");
    setTempPassword("");
    setVerified(true);
    setIssueCard(true);
    setFeaturedOnTeam(false);
    setError(null);
  }

  function openModal() {
    resetForm();
    setCreated(null);
    setOpen(true);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (!firstName.trim()) {
      setError("Enter the member's full name.");
      return;
    }
    if (!phone.trim() && !aadhaar.trim() && !email.trim() && !regNo.trim()) {
      setError("Provide at least one sign-in identifier: Mobile, Aadhaar ID, Email, or Regd. No.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          firstName,
          lastName: lastName || undefined,
          fatherName: fatherName || undefined,
          address: address || undefined,
          email: email || undefined,
          phone: phone || undefined,
          aadhaar: aadhaar || undefined,
          applicationNo: applicationNo || undefined,
          regNo: regNo || undefined,
          designation,
          verified,
          issueCard: verified && issueCard,
          validFrom: validFrom || undefined,
          validUpto: validUpto || undefined,
          tempPassword: tempPassword || undefined,
          featuredOnTeam: verified && featuredOnTeam,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        user?: CreatedSummary;
      };
      if (!response.ok || !payload.user) {
        setError(payload.message || "Could not create this member.");
        return;
      }
      setCreated(payload.user);
      resetForm();
      startTransition(() => router.refresh());
    } catch {
      setError("Request failed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="pt-btn pt-btn--primary" onClick={openModal} disabled={pending}>
        + Create member
      </button>

      {mounted && open
        ? createPortal(
            <div className="pt-modal is-open" role="presentation">
              <button
                type="button"
                className="pt-modal__backdrop"
                aria-label="Close dialog"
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
                      Add member manually
                    </h2>
                    <p className="pt-modal__body" style={{ marginBottom: 0, fontSize: 13 }}>
                      Creates a portal account immediately with a temporary password (forced change at first sign-in).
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

                {created ? (
                  <div className="pt-alert pt-alert--success" style={{ marginBottom: 12 }}>
                    <div style={{ fontWeight: 600, marginBottom: 6 }}>
                      Created {[created.firstName, created.lastName].filter(Boolean).join(" ")} ({created.designation})
                    </div>
                    <div style={{ fontSize: 13.5, display: "grid", gap: 4 }}>
                      <div>Application No.: <code>{created.applicationNo}</code></div>
                      {created.regNo ? <div>Regd. No.: <code>{created.regNo}</code></div> : null}
                      <div>Temporary password: <code>{created.tempPassword}</code> (must change on first sign-in)</div>
                    </div>
                    <WhatsAppCredentialBox
                      userId={created.id}
                      member={{
                        memberName: [created.firstName, created.lastName].filter(Boolean).join(" "),
                        designation: created.designation,
                        applicationNo: created.applicationNo,
                        regNo: created.regNo,
                        phone: created.phone,
                        aadhaarLast4: created.aadhaarLast4,
                        tempPassword: created.tempPassword,
                        cardToken: created.cardToken,
                        officialWhatsApp,
                      }}
                    />
                    <div className="pt-btn-row" style={{ marginTop: 10 }}>
                      <Link href={`/admin/crm/${created.id}`} className="pt-btn pt-btn--sm pt-btn--secondary">
                        Open CRM dossier
                      </Link>
                      {created.cardToken ? (
                        <Link
                          href={`/card/verify?c=${encodeURIComponent(created.cardToken)}`}
                          className="pt-btn pt-btn--sm pt-btn--ghost"
                        >
                          Verify ID card QR
                        </Link>
                      ) : null}
                      <button
                        type="button"
                        className="pt-btn pt-btn--sm pt-btn--ghost"
                        onClick={() => setCreated(null)}
                      >
                        Add another
                      </button>
                    </div>
                  </div>
                ) : null}

                {created ? null : (
                  <form noValidate onSubmit={onSubmit} style={{ display: "grid", gap: 10 }}>
                    <div className="pt-create-group">
                      <div className="pt-create-group__title">1 · Identity &amp; Designation</div>
                      <div className="pt-form-grid-3">
                        <label className="pt-label">
                          Full Name *
                          <input
                            required
                            maxLength={80}
                            className="pt-input"
                            placeholder="e.g. Ratan Hansda"
                            value={firstName}
                            onChange={(e) => setFirstName(e.target.value)}
                          />
                        </label>
                        <label className="pt-label">
                          Designation *
                          <select
                            className="pt-select"
                            value={designation}
                            onChange={(e) => {
                              const next = e.target.value as (typeof DESIGNATION_OPTIONS)[number]["value"];
                              setDesignation(next);
                              if (next === "SECRETARY" || next === "HEAD OBSERVER") {
                                setFeaturedOnTeam(true);
                              }
                            }}
                          >
                            {DESIGNATION_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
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
                            placeholder="e.g. 9876543210"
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
                            placeholder="12-digit Aadhaar ID"
                            value={aadhaar}
                            onChange={(e) => setAadhaar(e.target.value)}
                          />
                        </label>
                        <label className="pt-label">
                          Father&apos;s / Guardian&apos;s Name
                          <input
                            maxLength={80}
                            className="pt-input"
                            placeholder="Optional"
                            value={fatherName}
                            onChange={(e) => setFatherName(e.target.value)}
                          />
                        </label>
                      </div>
                    </div>

                    <div className="pt-create-group">
                      <div className="pt-create-group__title">2 · Registry, Credentials &amp; Card Validity</div>
                      <div className="pt-form-grid-3">
                        <label className="pt-label">
                          Email (optional)
                          <input
                            maxLength={160}
                            type="email"
                            className="pt-input"
                            placeholder="Auto-generated if empty"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                          />
                        </label>
                        <label className="pt-label">
                          Application No. (optional)
                          <input
                            maxLength={32}
                            className="pt-input"
                            placeholder="Auto if blank"
                            value={applicationNo}
                            onChange={(e) => setApplicationNo(e.target.value)}
                          />
                        </label>
                        <label className="pt-label">
                          Registration No. (optional)
                          <input
                            maxLength={24}
                            className="pt-input"
                            placeholder="e.g. AINF009999 (auto)"
                            value={regNo}
                            onChange={(e) => setRegNo(e.target.value)}
                          />
                        </label>
                        <label className="pt-label">
                          Temporary password (optional)
                          <input
                            maxLength={72}
                            className="pt-input"
                            autoComplete="off"
                            placeholder="Default: Ainf@2026"
                            value={tempPassword}
                            onChange={(e) => setTempPassword(e.target.value)}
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

                    <div className="pt-create-toggles">
                      <label className={`pt-check-pill${verified ? " is-checked" : ""}`}>
                        <input
                          type="checkbox"
                          checked={verified}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setVerified(next);
                            if (!next) {
                              setIssueCard(false);
                              setFeaturedOnTeam(false);
                            }
                          }}
                        />
                        <span>Mark identity verified immediately</span>
                      </label>
                      {verified ? (
                        <>
                          <label className={`pt-check-pill${issueCard ? " is-checked" : ""}`}>
                            <input
                              type="checkbox"
                              checked={issueCard}
                              onChange={(e) => setIssueCard(e.target.checked)}
                            />
                            <span>Grant tier &amp; issue QR ID Card</span>
                          </label>
                          <label className={`pt-check-pill${featuredOnTeam ? " is-checked" : ""}`}>
                            <input
                              type="checkbox"
                              checked={featuredOnTeam}
                              onChange={(e) => setFeaturedOnTeam(e.target.checked)}
                            />
                            <span>Show on &ldquo;Meet the AINF Team&rdquo;</span>
                          </label>
                        </>
                      ) : null}
                    </div>

                    {error ? <p className="pt-alert pt-alert--error" style={{ margin: 0 }}>{error}</p> : null}

                    <div className="pt-modal__actions" style={{ marginTop: 4, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                      <button
                        type="button"
                        className="pt-btn pt-btn--ghost"
                        disabled={busy}
                        onClick={() => setOpen(false)}
                      >
                        Cancel
                      </button>
                      <button type="submit" className="pt-btn pt-btn--primary" disabled={busy}>
                        {busy ? "Creating…" : "Create member"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
