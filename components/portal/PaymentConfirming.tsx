"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";

/**
 * While `active`, closing, refreshing or leaving the page asks first. Used from
 * Razorpay opening until our server has confirmed the payment, and while an
 * identity check (PAN, text code) is in flight.
 */
export function useLeaveGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
      return "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}

/** Full-screen "Confirming your payment" notice, from Razorpay's success until confirmed. */
export function PaymentConfirming({ open }: { open: boolean }) {
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.classList.add("pt-modal-open");
    return () => root.classList.remove("pt-modal-open");
  }, [open]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div
      className="pt-paywait"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="pt-paywait-title"
      aria-describedby="pt-paywait-text"
    >
      <div className="pt-paywait__card">
        <span className="pt-paywait__spin" aria-hidden="true" />
        <strong id="pt-paywait-title">Confirming your payment</strong>
        <p id="pt-paywait-text">Please do not close or refresh this page. This takes a few seconds.</p>
      </div>
    </div>,
    document.body
  );
}

/**
 * POSTs the Razorpay result to a confirm endpoint, retrying network errors and
 * 5xx (the endpoints recognise a repeat). Resolves the final response.
 */
export async function confirmPaymentWithRetry(path: string, payload: unknown, attempts = 4): Promise<Response> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (response.status < 500 || attempt === attempts) return response;
    } catch (error) {
      lastError = error;
      if (attempt === attempts) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 1200 * attempt));
  }
  throw lastError ?? new Error("Could not confirm payment.");
}
