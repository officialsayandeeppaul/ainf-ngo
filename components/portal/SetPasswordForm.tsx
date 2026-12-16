"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function SetPasswordForm({
  mustChangePassword,
  hasLocalPassword,
  next,
}: {
  mustChangePassword: boolean;
  hasLocalPassword: boolean;
  next: string;
}) {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);

  if (!hasLocalPassword) {
    return (
      <section className="pt-card">
        <h2 className="pt-section-title">Password management</h2>
        <p className="pt-hint" style={{ marginTop: 0 }}>
          Password settings for email accounts are managed from your account menu in the top-right header.
        </p>
      </section>
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setDone("");

    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setError("Use at least 8 characters, with a letter and a number.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirm password do not match.");
      return;
    }
    if (!mustChangePassword && !currentPassword) {
      setError("Enter your current password.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/auth/member/complete-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(mustChangePassword ? {} : { currentPassword }),
          newPassword,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { message?: string; suspended?: boolean };
      if (!response.ok) {
        setError(payload.message || "Could not update your password.");
        return;
      }
      if (mustChangePassword) {
        window.location.assign(payload.suspended ? "/account/suspended" : next);
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setDone("Your personal password has been updated.");
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="pt-card">
      <h2 className="pt-section-title">
        {mustChangePassword ? "Create your personal password" : "Change your password"}
      </h2>
      <p className="pt-hint" style={{ marginTop: 0 }}>
        {mustChangePassword
          ? "You signed in with a temporary password. Choose your own personal password (at least 8 characters, with a letter and a number) before continuing."
          : "Enter your current password, then choose a new password with at least 8 characters, a letter, and a number."}
      </p>
      <form noValidate onSubmit={onSubmit} style={{ display: "grid", gap: 12, marginTop: 14 }}>
        {!mustChangePassword ? (
          <label className="pt-label">
            Current password
            <input
              maxLength={72}
              className="pt-input"
              type={show ? "text" : "password"}
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
            />
          </label>
        ) : null}
        <label className="pt-label">
          New password
          <input
            maxLength={72}
            className="pt-input"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            required
          />
        </label>
        <label className="pt-label">
          Confirm new password
          <input
            maxLength={72}
            className="pt-input"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            required
          />
        </label>
        <label className="pt-check" style={{ margin: 0 }}>
          <input type="checkbox" checked={show} onChange={(event) => setShow(event.target.checked)} />
          Show passwords
        </label>
        {done ? <p className="pt-alert pt-alert--success">{done}</p> : null}
        {error ? <p className="pt-alert pt-alert--error">{error}</p> : null}
        <div>
          <button type="submit" className="pt-btn pt-btn--primary" disabled={busy}>
            {busy ? "Saving…" : mustChangePassword ? "Save password & continue" : "Update password"}
          </button>
        </div>
      </form>
    </section>
  );
}
