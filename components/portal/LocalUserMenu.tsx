"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export function LocalUserMenu({
  name,
  subtitle,
  initials,
}: {
  name: string;
  subtitle: string;
  initials: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function signOut() {
    setBusy(true);
    try {
      await fetch("/api/auth/sign-out", { method: "POST" });
    } finally {
      // Mobile / Aadhaar members land back on their own tab.
      window.location.href = "/sign-in?method=mobile";
    }
  }

  return (
    <div ref={rootRef} className="pt-local-user">
      <button
        type="button"
        className="pt-local-user__btn"
        aria-label={`Account menu for ${name}`}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((value) => !value)}
      >
        <span>{initials}</span>
      </button>
      {open ? (
        <div className="pt-local-user__menu" role="menu">
          <div className="pt-local-user__head">
            <div className="pt-local-user__name">{name}</div>
            {subtitle ? <div className="pt-local-user__sub">{subtitle}</div> : null}
          </div>
          <Link href="/account" className="pt-local-user__item" role="menuitem" onClick={() => setOpen(false)}>
            My account
          </Link>
          <Link
            href="/account/membership"
            className="pt-local-user__item"
            role="menuitem"
            onClick={() => setOpen(false)}
          >
            ID card &amp; plan
          </Link>
          <Link
            href="/account/set-password"
            className="pt-local-user__item"
            role="menuitem"
            onClick={() => setOpen(false)}
          >
            Change password
          </Link>
          <button
            type="button"
            className="pt-local-user__item pt-local-user__item--danger"
            role="menuitem"
            disabled={busy}
            onClick={() => void signOut()}
          >
            {busy ? "Signing out…" : "Sign out"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
