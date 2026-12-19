"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

/**
 * One behaviour for every portal window and drawer: it fades and rises in,
 * fades out before it unmounts, locks page scroll while open (counted, so a
 * confirm closing inside an open window keeps the page locked), closes on
 * Escape and on the backdrop, and puts focus back where it was.
 *
 * Matches the CSS transitions on .pt-modal / .pt-sheet (0.2s–0.26s).
 */
export const MODAL_EXIT_MS = 260;

let scrollLocks = 0;
/** Open windows, oldest first: Escape closes only the newest (a confirm over a form). */
const openStack: symbol[] = [];

function lockScroll() {
  scrollLocks += 1;
  if (scrollLocks === 1) document.documentElement.classList.add("pt-modal-open");
}

function unlockScroll() {
  scrollLocks = Math.max(0, scrollLocks - 1);
  if (scrollLocks === 0) document.documentElement.classList.remove("pt-modal-open");
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * `present`: keep the window in the DOM. `visible`: give it the `is-open` class.
 * Opening mounts it closed and adds `is-open` two frames later, so the enter
 * transition actually runs; closing removes `is-open` and unmounts after the
 * exit transition.
 */
export function useModalPresence(open: boolean): { mounted: boolean; present: boolean; visible: boolean } {
  const [mounted, setMounted] = useState(false);
  const [present, setPresent] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (open) {
      setPresent(true);
      if (prefersReducedMotion()) {
        setVisible(true);
        return;
      }
      let second = 0;
      const first = window.requestAnimationFrame(() => {
        second = window.requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        window.cancelAnimationFrame(first);
        window.cancelAnimationFrame(second);
      };
    }
    setVisible(false);
    if (prefersReducedMotion()) {
      setPresent(false);
      return;
    }
    const hide = window.setTimeout(() => setPresent(false), MODAL_EXIT_MS);
    return () => window.clearTimeout(hide);
  }, [open]);

  return { mounted, present, visible };
}

/** Scroll lock, Escape to close, and focus return, for a window that is `present`. */
export function useModalBehaviour(input: {
  open: boolean;
  present: boolean;
  onClose: () => void;
  closeDisabled?: boolean;
}) {
  const { open, present } = input;
  const previousFocus = useRef<HTMLElement | null>(null);
  // Parents pass a new onClose on every render; a ref keeps the listeners stable.
  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
  });

  useEffect(() => {
    if (!open) return;
    if (document.activeElement instanceof HTMLElement) previousFocus.current = document.activeElement;
    const token = Symbol("modal");
    openStack.push(token);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || openStack[openStack.length - 1] !== token) return;
      if (!latest.current.closeDisabled) latest.current.onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const at = openStack.indexOf(token);
      if (at !== -1) openStack.splice(at, 1);
    };
  }, [open]);

  useEffect(() => {
    if (!present) return;
    lockScroll();
    return () => unlockScroll();
  }, [present]);

  useEffect(() => {
    if (present) return;
    const target = previousFocus.current;
    previousFocus.current = null;
    if (target && target.isConnected) target.focus({ preventScroll: true });
  }, [present]);
}

const FIRST_FIELD =
  "textarea:not([disabled]), input:not([disabled]):not([type=hidden]):not([type=checkbox]):not([type=radio]), select:not([disabled])";

export function ModalFrame({
  open,
  onClose,
  closeDisabled = false,
  labelledBy,
  role = "dialog",
  wide = false,
  closeLabel = "Close dialog",
  initialFocus,
  autoFocusField = true,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** While true (a save is running) Escape and the backdrop do nothing. */
  closeDisabled?: boolean;
  labelledBy?: string;
  role?: "dialog" | "alertdialog";
  wide?: boolean;
  closeLabel?: string;
  /** Focused when the window opens and has no field to focus first. */
  initialFocus?: RefObject<HTMLElement | null>;
  autoFocusField?: boolean;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const { mounted, present, visible } = useModalPresence(open);
  useModalBehaviour({ open, present, onClose, closeDisabled });

  // Focus once per opening: the first field when there is one, else initialFocus, else the panel.
  const focusRef = useRef({ initialFocus, autoFocusField });
  useEffect(() => {
    focusRef.current = { initialFocus, autoFocusField };
  });
  useEffect(() => {
    if (!visible) return;
    const panel = panelRef.current;
    if (!panel || panel.contains(document.activeElement)) return;
    const field = focusRef.current.autoFocusField ? panel.querySelector<HTMLElement>(FIRST_FIELD) : null;
    (field ?? focusRef.current.initialFocus?.current ?? panel).focus({ preventScroll: true });
  }, [visible]);

  if (!mounted || !present) return null;

  return createPortal(
    <div className={`pt-modal${visible ? " is-open" : ""}`} role="presentation">
      <button
        type="button"
        className="pt-modal__backdrop"
        aria-label={closeLabel}
        tabIndex={-1}
        onClick={closeDisabled ? undefined : onClose}
      />
      <div
        ref={panelRef}
        className={`pt-modal__panel${wide ? " pt-modal__panel--wide" : ""}`}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}
