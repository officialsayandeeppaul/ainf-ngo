"use client";

import { useEffect, useState } from "react";
import {
  buildMemberWhatsAppMessage,
  buildWhatsAppShareUrl,
  formatWhatsAppDisplay,
  type MemberWhatsAppInput,
} from "@/lib/whatsapp";

function auditShare(userId: string, hasTempPassword: boolean, targetKind: string) {
  void fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      action: "recordWhatsAppShare",
      hasTempPassword,
      targetKind,
    }),
    keepalive: true,
  }).catch(() => undefined);
}

/**
 * Direct one-click WhatsApp link button for member rows and CRM dossiers.
 * Opens https://wa.me/<digits>?text=... synchronously so browsers never block it.
 */
export function QuickWhatsAppButton({
  userId,
  member,
  label = "WhatsApp",
  compact = false,
}: {
  userId: string;
  member: MemberWhatsAppInput;
  label?: string;
  compact?: boolean;
}) {
  const [origin, setOrigin] = useState(member.appOrigin || "https://theainf.in");

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  const message = buildMemberWhatsAppMessage({ ...member, appOrigin: origin });
  const link = buildWhatsAppShareUrl({
    memberPhone: member.phone,
    message,
    officialWhatsApp: member.officialWhatsApp,
  });

  const titleHint =
    link.targetKind === "member"
      ? `Send portal credentials to ${link.recipientDisplay} via WhatsApp`
      : link.targetKind === "desk"
        ? `No member mobile on file — open official AINF desk (${link.deskDisplay}) to forward message`
        : "No mobile on file — choose WhatsApp recipient";

  return (
    <a
      href={link.href}
      target="_blank"
      rel="noopener noreferrer"
      title={titleHint}
      className={compact ? "pt-btn pt-btn--sm pt-btn--whatsapp" : "pt-btn pt-btn--whatsapp"}
      onClick={() => auditShare(userId, Boolean(member.tempPassword || member.mustChangePassword), link.targetKind)}
    >
      {label}
    </a>
  );
}

/**
 * Full credential share card shown inside CreateMemberDialog and ResetTempPasswordButton
 * when a temporary password is available to send immediately via WhatsApp.
 */
export function WhatsAppCredentialBox({
  userId,
  member,
}: {
  userId: string;
  member: MemberWhatsAppInput;
}) {
  const [origin, setOrigin] = useState(member.appOrigin || "https://theainf.in");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  const message = buildMemberWhatsAppMessage({ ...member, appOrigin: origin });
  const link = buildWhatsAppShareUrl({
    memberPhone: member.phone,
    message,
    officialWhatsApp: member.officialWhatsApp,
  });
  const officialDisplay = formatWhatsAppDisplay(member.officialWhatsApp);

  async function copyText() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="pt-wa-share-box">
      <div className="pt-wa-share-box__head">
        <div>
          <strong>Send login details on WhatsApp</strong>
          <div className="pt-hint" style={{ marginTop: 2 }}>
            {link.targetKind === "member"
              ? `Ready to message ${link.recipientDisplay} directly`
              : link.targetKind === "desk"
                ? `Member has no phone on file — opens ${link.deskDisplay} so you can forward`
                : "Member has no phone on file — pick recipient in WhatsApp"}
            {officialDisplay ? ` · Official desk: ${officialDisplay}` : " · Tip: set OFFICIAL_WHATSAPP_NUMBER in Vercel env"}
          </div>
        </div>
        <div className="pt-btn-row">
          <a
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            className="pt-btn pt-btn--sm pt-btn--whatsapp"
            onClick={() => auditShare(userId, Boolean(member.tempPassword || member.mustChangePassword), link.targetKind)}
          >
            Send via WhatsApp
          </a>
          <button type="button" className="pt-btn pt-btn--sm pt-btn--ghost" onClick={() => void copyText()}>
            {copied ? "Copied!" : "Copy text"}
          </button>
        </div>
      </div>
    </div>
  );
}
