"use client";

import { useClerk, useSignIn } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { PhoneField } from "./PhoneField";

function formatWait(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const parts: string[] = [];
  if (hours) parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
  if (minutes) parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  if (!hours || seconds) parts.push(`${seconds} second${seconds === 1 ? "" : "s"}`);
  return parts.join(" ");
}

type AccountChoice = {
  id: string;
  name: string;
  designation: string;
  regNo: string | null;
  area: string | null;
};

export function MobileAuth({
  mode,
  next,
  onSwitch,
}: {
  mode: "sign-in" | "sign-up";
  next: string;
  onSwitch: () => void;
}) {
  const router = useRouter();
  const clerk = useClerk();
  const { signIn } = useSignIn();
  const [identifier, setIdentifier] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code" | "password">("phone");
  const [signInStage, setSignInStage] = useState<"credentials" | "choose" | "set-password">("credentials");
  const [choices, setChoices] = useState<AccountChoice[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [setupMember, setSetupMember] = useState<{ name: string; regNo: string | null } | null>(null);
  const [setupToken, setSetupToken] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      if (current >= retryAt) {
        setRetryAt(null);
        setError("");
        return;
      }
      setNow(current);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);

  async function signOutClerkIfActive() {
    if (clerk.loaded && clerk.session) {
      await clerk.signOut().catch(() => undefined);
    }
  }

  async function acceptTicket(ticket: string) {
    const started = Date.now();
    while (!clerk.loaded && Date.now() - started < 8000) {
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    }
    if (!clerk.loaded || typeof signIn.ticket !== "function") {
      setError("The account is ready. Sign in with this mobile number and password.");
      return;
    }
    const startedTicket = await signIn.ticket({ ticket });
    if (startedTicket.error) {
      setError(
        startedTicket.error.longMessage ||
          startedTicket.error.message ||
          "The account is ready. Sign in with this mobile number and password."
      );
      return;
    }
    if (signIn.status === "complete") {
      const done = await signIn.finalize();
      if (done.error) {
        setError(
          done.error.longMessage ||
            done.error.message ||
            "The account is ready. Sign in with this mobile number and password."
        );
        return;
      }
    }
    router.push(next);
    router.refresh();
  }

  async function runMemberSignIn(accountId?: string) {
    const response = await fetch("/api/auth/mobile/sign-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        identifier: identifier.trim(),
        password,
        ...(accountId ? { accountId } : {}),
      }),
    });
    const body = (await response.json()) as {
      ok?: boolean;
      message?: string;
      ticket?: string;
      localSession?: boolean;
      requiresPasswordSetup?: boolean;
      setupToken?: string;
      memberName?: string;
      regNo?: string | null;
      chooseAccount?: boolean;
      accounts?: AccountChoice[];
    };

    if (body.chooseAccount && body.accounts?.length) {
      setChoices(body.accounts);
      setSelectedAccountId(body.accounts[0]!.id);
      setSignInStage("choose");
      setMessage("Multiple records matched. Choose your account to continue.");
      return;
    }

    if (!response.ok) {
      setError(body.message || "Mobile number, Aadhaar ID, or password is wrong.");
      return;
    }

    if (body.requiresPasswordSetup && body.setupToken) {
      setSetupToken(body.setupToken);
      setSetupMember({ name: body.memberName || "Member", regNo: body.regNo ?? null });
      setSignInStage("set-password");
      setMessage("Temporary password accepted. Please set your own personal password to continue.");
      return;
    }

    if (body.localSession) {
      await signOutClerkIfActive();
      window.location.assign(next);
      return;
    }

    if (body.ticket) {
      await acceptTicket(body.ticket);
      return;
    }

    setError("Sign-in did not complete. Please try again.");
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    setRetryAt(null);
    setBusy(true);
    try {
      if (mode === "sign-in") {
        if (signInStage === "set-password") {
          if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
            setError("Use at least 8 characters, with a letter and a number.");
            return;
          }
          if (newPassword !== confirmPassword) {
            setError("New password and confirm password do not match.");
            return;
          }
          const response = await fetch("/api/auth/member/complete-password", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ setupToken, newPassword }),
          });
          const body = (await response.json()) as { message?: string; suspended?: boolean };
          if (!response.ok) {
            setError(body.message || "Could not save your new password.");
            return;
          }
          await signOutClerkIfActive();
          window.location.assign(body.suspended ? "/account/suspended" : next);
          return;
        }

        if (signInStage === "choose") {
          await runMemberSignIn(selectedAccountId);
          return;
        }

        const clean = identifier.trim();
        const digits = clean.replace(/\D/g, "");
        const validAinf = /^AINF\d{5,10}$/i.test(clean);
        const validDigits =
          (digits.length >= 10 && digits.length <= 13) ||
          (clean.startsWith("+") && digits.length === 12);
        if (!validAinf && !validDigits) {
          setError("Enter your 10-digit mobile number or 12-digit Aadhaar ID.");
          return;
        }
        if (!password) {
          setError("Enter your password or temporary password.");
          return;
        }
        await runMemberSignIn();
        return;
      }

      if (step === "phone") {
        const response = await fetch("/api/auth/mobile/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ phone, firstName }),
        });
        const body = (await response.json()) as { message?: string; retryAfter?: number };
        if (!response.ok) {
          if (response.status === 429 && body.retryAfter) {
            setNow(Date.now());
            setRetryAt(Date.now() + body.retryAfter * 1000);
          }
          setError(body.message || "The code could not be sent.");
          return;
        }
        setStep("code");
        setMessage("Enter the 6-digit code sent to your mobile.");
        return;
      }

      if (step === "code") {
        const response = await fetch("/api/auth/mobile/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ phone, code }),
        });
        const body = (await response.json()) as { message?: string; setupToken?: string; retryAfter?: number };
        if (!response.ok || !body.setupToken) {
          if (response.status === 429 && body.retryAfter) {
            setNow(Date.now());
            setRetryAt(Date.now() + body.retryAfter * 1000);
          }
          setError(body.message || "That code does not match.");
          return;
        }
        setSetupToken(body.setupToken);
        setStep("password");
        setMessage("Code accepted. Use at least 8 characters, with a letter and a number.");
        return;
      }

      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setError("Use at least 8 characters, with a letter and a number.");
        return;
      }

      const response = await fetch("/api/auth/mobile/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone, setupToken, password }),
      });
      const body = (await response.json()) as { message?: string; ticket?: string };
      if (!response.ok || !body.ticket) {
        setError(body.message || "The password could not be saved.");
        return;
      }
      await acceptTicket(body.ticket);
    } catch {
      setError("Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="pt-card" style={{ width: "100%", margin: 0 }}>
      <h2 className="pt-section-title" style={{ marginTop: 0 }}>
        {mode === "sign-in"
          ? signInStage === "set-password"
            ? "Set your personal password"
            : signInStage === "choose"
              ? "Select your account"
              : "Sign in with mobile or Aadhaar"
          : "Register with mobile"}
      </h2>
      {mode === "sign-up" ? (
        <p className="pt-hint" style={{ marginBottom: 0 }}>
          {step === "phone"
            ? "Step 1 of 3. Mobile number."
            : step === "code"
              ? "Step 2 of 3. Text code."
              : "Step 3 of 3. Password."}
        </p>
      ) : null}
      <p className="pt-hint">
        {mode === "sign-in"
          ? signInStage === "set-password"
            ? `Welcome, ${setupMember?.name ?? "Member"}${setupMember?.regNo ? ` (${setupMember.regNo})` : ""}. Replace your temporary password with your own password (at least 8 characters, with a letter and a number).`
            : signInStage === "choose"
              ? "Select the member profile you want to open."
              : "Enter your mobile number or 12-digit Aadhaar ID and your password (or temporary password)."
          : "Mobile number, then the text code, then a password. The password step opens only after the code is accepted."}
      </p>
      <form noValidate onSubmit={onSubmit} className="pt-stack" style={{ display: "grid", gap: 12, marginTop: 14 }}>
        {mode === "sign-in" && signInStage === "credentials" ? (
          <>
            <label className="pt-label">
              Mobile number or Aadhaar ID
              <input
                maxLength={24}
                className="pt-input"
                type="text"
                inputMode="numeric"
                autoComplete="username"
                placeholder="10-digit mobile or 12-digit Aadhaar"
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                required
              />
            </label>
            <label className="pt-label">
              Password
              <input
                maxLength={72}
                className="pt-input"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Password or temporary password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            <label className="pt-check" style={{ margin: 0 }}>
              <input
                type="checkbox"
                checked={showPassword}
                onChange={(event) => setShowPassword(event.target.checked)}
              />
              Show password
            </label>
          </>
        ) : null}

        {mode === "sign-in" && signInStage === "choose" ? (
          <div className="pt-choice-list" role="radiogroup" aria-label="Matching member records">
            {choices.map((item) => (
              <label key={item.id} className="pt-choice-card">
                <input
                  type="radio"
                  name="accountId"
                  value={item.id}
                  checked={selectedAccountId === item.id}
                  onChange={() => setSelectedAccountId(item.id)}
                />
                <div>
                  <div style={{ fontWeight: 500, fontSize: 14 }}>{item.name}</div>
                  <div className="pt-hint" style={{ margin: "2px 0 0" }}>
                    {[item.designation, item.regNo, item.area].filter(Boolean).join(" · ")}
                  </div>
                </div>
              </label>
            ))}
          </div>
        ) : null}

        {mode === "sign-in" && signInStage === "set-password" ? (
          <>
            <label className="pt-label">
              New personal password
              <input
                maxLength={72}
                className="pt-input"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="At least 8 characters (letter + number)"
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
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Re-enter your new password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
            </label>
            <label className="pt-check" style={{ margin: 0 }}>
              <input
                type="checkbox"
                checked={showPassword}
                onChange={(event) => setShowPassword(event.target.checked)}
              />
              Show passwords
            </label>
          </>
        ) : null}

        {mode === "sign-up" && step === "phone" ? (
          <label className="pt-label">
            Name
            <input
              maxLength={40}
              className="pt-input"
              value={firstName}
              onChange={(event) => setFirstName(event.target.value)}
              autoComplete="name"
            />
          </label>
        ) : null}
        {mode === "sign-up" && step === "phone" ? (
          <label className="pt-label">
            Mobile number
            <PhoneField value={phone} onChange={setPhone} required />
          </label>
        ) : null}
        {mode === "sign-up" && step === "code" ? (
          <label className="pt-label">
            Text code
            <input
              maxLength={6}
              className="pt-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6-digit code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              required
            />
          </label>
        ) : null}
        {mode === "sign-up" && step === "password" ? (
          <label className="pt-label">
            Password
            <input
              maxLength={72}
              className="pt-input"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
        ) : null}
        {message ? <p className="pt-hint">{message}</p> : null}
        {retryAt && retryAt > now ? (
          <p className="pt-alert pt-alert--error">You can send another code in {formatWait(retryAt - now)}.</p>
        ) : error ? (
          <p className="pt-alert pt-alert--error">{error}</p>
        ) : null}
        <button className="pt-btn pt-btn--primary" type="submit" disabled={busy || (retryAt !== null && retryAt > now)}>
          {busy
            ? "Please wait…"
            : mode === "sign-in"
              ? signInStage === "set-password"
                ? "Save password & sign in"
                : signInStage === "choose"
                  ? "Continue"
                  : "Sign in"
              : step === "phone"
                ? "Send code"
                : step === "code"
                  ? "Confirm code"
                  : "Set password"}
        </button>
        {mode === "sign-in" && signInStage !== "credentials" ? (
          <p className="pt-hint" style={{ margin: 0 }}>
            <button
              type="button"
              className="pt-auth-switch"
              onClick={() => {
                setSignInStage("credentials");
                setError("");
                setMessage("");
                setNewPassword("");
                setConfirmPassword("");
              }}
            >
              Use a different mobile number or Aadhaar ID
            </button>
          </p>
        ) : (
          <p className="pt-hint" style={{ margin: 0 }}>
            <button type="button" className="pt-auth-switch" onClick={onSwitch}>
              {mode === "sign-in" ? "New number? Create account" : "Already registered? Sign in"}
            </button>
          </p>
        )}
      </form>
    </section>
  );
}
