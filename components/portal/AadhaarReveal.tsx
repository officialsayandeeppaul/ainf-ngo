"use client";

import { useCallback, useEffect, useState } from "react";
import { writeClipboard } from "./CopyId";

const SHOW_FOR_MS = 30_000;

/**
 * Masked Aadhaar ID with Show / Copy / Hide for super admins. The full number
 * is fetched on request (each look-up is audited), kept only in memory and
 * hidden again after 30 seconds.
 */
export function AadhaarReveal({ userId, masked, stored }: { userId: string; masked: string; stored: boolean }) {
  const [full, setFull] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(
    stored ? null : "Only the last 4 digits are on file. Enter the full Aadhaar ID once in Edit details to store it."
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!full) return;
    const timer = window.setTimeout(() => setFull(null), SHOW_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [full]);

  const show = useCallback(async () => {
    setBusy(true);
    setNote(null);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/aadhaar`, {
        method: "POST",
        cache: "no-store",
      });
      const body = (await response.json().catch(() => ({}))) as { aadhaar?: string; message?: string };
      if (response.ok && body.aadhaar) setFull(body.aadhaar);
      else setNote(body.message ?? "Could not load the Aadhaar ID. Try again.");
    } catch {
      setNote("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }, [userId]);

  const copy = useCallback(async () => {
    if (!full) return;
    const ok = await writeClipboard(full.replace(/\s/g, ""));
    setCopied(ok);
    window.setTimeout(() => setCopied(false), 1600);
  }, [full]);

  return (
    <div className="pt-aadhaar">
      <div className="pt-aadhaar__row">
        <span className="pt-aadhaar__value" aria-live="polite">
          {full ?? masked}
        </span>
        {stored ? (
          full ? (
            <>
              <button type="button" className="pt-btn pt-btn--secondary pt-btn--sm" onClick={() => void copy()}>
                {copied ? "Copied" : "Copy"}
              </button>
              <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={() => setFull(null)}>
                Hide
              </button>
            </>
          ) : (
            <button
              type="button"
              className="pt-btn pt-btn--secondary pt-btn--sm"
              onClick={() => void show()}
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? "Loading…" : "Show full ID"}
            </button>
          )
        ) : null}
      </div>
      {note ? <p className="pt-aadhaar__note">{note}</p> : null}
    </div>
  );
}
