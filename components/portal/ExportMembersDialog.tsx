"use client";

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import {
  DEFAULT_EXPORT_COLUMN_KEYS,
  EXPORT_COLUMNS,
  EXPORT_PRESETS,
  type ExportColumnKey,
} from "@/lib/export-columns";

export function ExportMembersDialog({
  initialQuery = "",
  initialRole = "",
  initialStatus = "",
}: {
  initialQuery?: string;
  initialRole?: string;
  initialStatus?: string;
}) {
  const titleId = useId();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<"xlsx" | "csv">("xlsx");
  const [designation, setDesignation] = useState("ALL");
  const [role, setRole] = useState(initialRole || "ALL");
  const [status, setStatus] = useState(initialStatus || "ALL");
  const [verified, setVerified] = useState<"ALL" | "VERIFIED_ONLY" | "UNVERIFIED_ONLY">("ALL");
  const [q, setQ] = useState(initialQuery);
  const [selectedCols, setSelectedCols] = useState<ExportColumnKey[]>([...DEFAULT_EXPORT_COLUMN_KEYS]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
    setQ(initialQuery);
    setRole(initialRole || "ALL");
    setStatus(initialStatus || "ALL");
    setError(null);
    setNotice(null);
    setOpen(true);
  }

  function toggleCol(key: ExportColumnKey) {
    setSelectedCols((prev) =>
      prev.includes(key)
        ? prev.filter((item) => item !== key)
        : EXPORT_COLUMNS.map((c) => c.key).filter((k) => k === key || prev.includes(k))
    );
  }

  async function downloadExport() {
    if (selectedCols.length === 0) {
      setError("Select at least one column to export.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const params = new URLSearchParams();
      params.set("format", format);
      params.set("cols", selectedCols.join(","));
      if (designation && designation !== "ALL") params.set("designation", designation);
      if (role && role !== "ALL") params.set("role", role);
      if (status && status !== "ALL") params.set("status", status);
      if (verified && verified !== "ALL") params.set("verified", verified);
      if (q.trim()) params.set("q", q.trim());

      const response = await fetch(`/api/admin/users/export?${params.toString()}`, {
        method: "GET",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { message?: string };
        setError(body.message || "Could not export sheet. Try again.");
        return;
      }

      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") || "";
      const filenameMatch = /filename="([^"]+)"/.exec(disposition);
      const filename = filenameMatch?.[1] || `ainf-members.${format}`;
      const rowCount = response.headers.get("X-Export-Row-Count") || "";

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      setNotice(
        rowCount
          ? `Downloaded ${rowCount} record${rowCount === "1" ? "" : "s"} to ${filename}.`
          : `Downloaded ${filename}.`
      );
    } catch {
      setError("Network error while exporting sheet. Check your connection and retry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="pt-btn pt-btn--secondary" onClick={openModal}>
        Export sheet
      </button>

      {mounted && open
        ? createPortal(
            <div className="pt-modal is-open" role="presentation">
              <button
                type="button"
                className="pt-modal__backdrop"
                aria-label="Close export dialog"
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
                      Export member sheet
                    </h2>
                    <p className="pt-modal__body" style={{ marginBottom: 0, fontSize: 13 }}>
                      Download a formatted Excel workbook (.xlsx) or CSV with custom filters and selected fields.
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

                <div style={{ display: "grid", gap: 10 }}>
                  <div className="pt-create-group">
                    <div className="pt-create-group__title">1 · File Format &amp; Filters</div>
                    <div className="pt-form-grid-3">
                      <label className="pt-label">
                        Export Format
                        <select
                          className="pt-select"
                          value={format}
                          onChange={(e) => setFormat(e.target.value === "csv" ? "csv" : "xlsx")}
                        >
                          <option value="xlsx">Formatted Excel (.xlsx)</option>
                          <option value="csv">CSV / Google Sheets (.csv)</option>
                        </select>
                      </label>
                      <label className="pt-label">
                        Designation
                        <select
                          className="pt-select"
                          value={designation}
                          onChange={(e) => setDesignation(e.target.value)}
                        >
                          <option value="ALL">All designations</option>
                          <option value="MEMBER">MEMBER</option>
                          <option value="OBSERVER">OBSERVER</option>
                          <option value="HEAD OBSERVER">HEAD OBSERVER</option>
                          <option value="SECRETARY">SECRETARY</option>
                        </select>
                      </label>
                      <label className="pt-label">
                        Verification
                        <select
                          className="pt-select"
                          value={verified}
                          onChange={(e) =>
                            setVerified(e.target.value as "ALL" | "VERIFIED_ONLY" | "UNVERIFIED_ONLY")
                          }
                        >
                          <option value="ALL">All verification states</option>
                          <option value="VERIFIED_ONLY">Verified only</option>
                          <option value="UNVERIFIED_ONLY">Unverified only</option>
                        </select>
                      </label>
                      <label className="pt-label">
                        Status
                        <select className="pt-select" value={status} onChange={(e) => setStatus(e.target.value)}>
                          <option value="ALL">All statuses</option>
                          <option value="ACTIVE">Active only</option>
                          <option value="SUSPENDED">Suspended only</option>
                          <option value="BANNED">Banned only</option>
                        </select>
                      </label>
                      <label className="pt-label">
                        Role
                        <select className="pt-select" value={role} onChange={(e) => setRole(e.target.value)}>
                          <option value="ALL">All roles</option>
                          <option value="VERIFIED_USER">Verified member</option>
                          <option value="USER">Standard member</option>
                          <option value="SUPER_ADMIN">Super admin</option>
                        </select>
                      </label>
                      <label className="pt-label">
                        Search filter (optional)
                        <input
                          maxLength={120}
                          className="pt-input"
                          placeholder="Name, state, Regd. No., phone..."
                          value={q}
                          onChange={(e) => setQ(e.target.value)}
                        />
                      </label>
                    </div>
                  </div>

                  <div className="pt-create-group">
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 8,
                      }}
                    >
                      <div className="pt-create-group__title" style={{ margin: 0 }}>
                        2 · Choose Columns ({selectedCols.length} of {EXPORT_COLUMNS.length} selected)
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {EXPORT_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            className="pt-btn pt-btn--ghost pt-btn--sm"
                            onClick={() => setSelectedCols([...preset.keys])}
                          >
                            {preset.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          className="pt-btn pt-btn--ghost pt-btn--sm"
                          onClick={() => setSelectedCols([])}
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                    <div className="pt-export-cols-grid">
                      {EXPORT_COLUMNS.map((col) => {
                        const checked = selectedCols.includes(col.key);
                        return (
                          <label
                            key={col.key}
                            className={`pt-check-pill${checked ? " is-checked" : ""}`}
                            title={col.description}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCol(col.key)}
                            />
                            <span>{col.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {error ? <p className="pt-alert pt-alert--error" style={{ margin: 0 }}>{error}</p> : null}
                  {notice ? <p className="pt-alert pt-alert--success" style={{ margin: 0 }}>{notice}</p> : null}

                  <div className="pt-modal__actions" style={{ marginTop: 2, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                    <button
                      type="button"
                      className="pt-btn pt-btn--ghost"
                      disabled={busy}
                      onClick={() => setOpen(false)}
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      className="pt-btn pt-btn--primary"
                      disabled={busy}
                      onClick={() => void downloadExport()}
                    >
                      {busy ? "Preparing export…" : `Download ${format.toUpperCase()}`}
                    </button>
                  </div>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
