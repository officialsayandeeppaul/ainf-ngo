"use client";

import { useId, useRef, type ReactNode } from "react";
import { ModalFrame } from "./ModalFrame";

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "primary",
  busy = false,
  confirmDisabled = false,
  hideCancel = false,
  children,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "primary" | "danger" | "secondary";
  busy?: boolean;
  confirmDisabled?: boolean;
  /** Acknowledge-only windows: a single button that closes. */
  hideCancel?: boolean;
  children?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);

  return (
    <ModalFrame
      open={open}
      onClose={onCancel}
      closeDisabled={busy}
      labelledBy={titleId}
      role="alertdialog"
      initialFocus={confirmRef}
    >
      <h2 className={`pt-modal__title${tone === "danger" ? " pt-modal__title--danger" : ""}`} id={titleId}>
        {title}
      </h2>
      {body ? <p className="pt-modal__body">{body}</p> : null}
      {children}
      <div className="pt-modal__actions">
        {hideCancel ? null : (
          <button type="button" className="pt-btn pt-btn--ghost" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </button>
        )}
        <button
          ref={confirmRef}
          type="button"
          className={`pt-btn ${tone === "danger" ? "pt-btn--danger" : tone === "secondary" ? "pt-btn--secondary" : "pt-btn--primary"}`}
          disabled={busy || confirmDisabled}
          onClick={onConfirm}
        >
          {busy ? "Working…" : confirmLabel}
        </button>
      </div>
    </ModalFrame>
  );
}
