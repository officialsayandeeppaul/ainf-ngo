/**
 * Isomorphic helpers for building official AINF WhatsApp credential messages
 * and one-click wa.me share links for Super Admins.
 */

export function formatWhatsAppDigits(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^0[6-9]\d{9}$/.test(digits)) return `91${digits.slice(1)}`;
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

export function formatWhatsAppDisplay(raw: string | null | undefined): string | null {
  const digits = formatWhatsAppDigits(raw);
  if (!digits) return null;
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return `+${digits}`;
}

export type MemberWhatsAppInput = {
  memberName: string;
  designation?: string | null;
  applicationNo?: string | null;
  regNo?: string | null;
  phone?: string | null;
  aadhaarLast4?: string | null;
  /** Exact temporary password just issued or known for pending setup. */
  tempPassword?: string | null;
  /** True when the member still has mustChangePassword=true on record. */
  mustChangePassword?: boolean;
  /** Default temp password hint shown only when mustChangePassword=true & explicit tempPassword omitted. */
  defaultTempPasswordHint?: string | null;
  cardToken?: string | null;
  appOrigin?: string;
  officialWhatsApp?: string | null;
};

export function buildMemberWhatsAppMessage(input: MemberWhatsAppInput): string {
  const origin = (input.appOrigin || "https://theainf.in").replace(/\/$/, "");
  const name = input.memberName.trim() || "Member";
  const signInIdentifiers: string[] = [];

  const phoneDisplay = formatWhatsAppDisplay(input.phone);
  if (phoneDisplay) signInIdentifiers.push(`Mobile (${phoneDisplay})`);
  if (input.aadhaarLast4) signInIdentifiers.push(`Aadhaar (XXXX XXXX ${input.aadhaarLast4})`);
  if (input.regNo) signInIdentifiers.push(`Regd. No. (${input.regNo})`);

  const lines: string[] = [
    `Namaskar ${name},`,
    "",
    "Welcome to *All India National Foundation (AINF)*. Your verified portal account details:",
    "",
  ];

  if (input.designation) lines.push(`• *Designation:* ${input.designation}`);
  if (input.applicationNo) lines.push(`• *Application No.:* ${input.applicationNo}`);
  if (input.regNo) lines.push(`• *Registration No.:* ${input.regNo}`);

  lines.push(`• *Portal Sign-In:* ${origin}/sign-in?method=mobile`);
  if (signInIdentifiers.length > 0) {
    lines.push(`• *Login Using:* ${signInIdentifiers.join(" / ")}`);
  }

  const effectiveTempPassword =
    input.tempPassword?.trim() ||
    (input.mustChangePassword ? input.defaultTempPasswordHint?.trim() || null : null);

  if (effectiveTempPassword) {
    lines.push(`• *Temporary Password:* ${effectiveTempPassword}`);
    lines.push("  _(Please set your own personal password right after signing in.)_");
  }

  if (input.cardToken) {
    lines.push(`• *Digital QR ID Card:* ${origin}/card/verify?c=${encodeURIComponent(input.cardToken)}`);
  }

  const deskDisplay = formatWhatsAppDisplay(input.officialWhatsApp);
  if (deskDisplay) {
    lines.push("", `Official AINF WhatsApp Desk: ${deskDisplay}`);
  }
  lines.push(`Website: ${origin}`);

  return lines.join("\n");
}

export type WhatsAppShareLink = {
  href: string;
  targetKind: "member" | "desk" | "picker";
  recipientDisplay: string | null;
  deskDisplay: string | null;
};

export function buildWhatsAppShareUrl(params: {
  memberPhone?: string | null;
  message: string;
  officialWhatsApp?: string | null;
}): WhatsAppShareLink {
  const encoded = encodeURIComponent(params.message);
  const memberDigits = formatWhatsAppDigits(params.memberPhone);
  const deskDigits = formatWhatsAppDigits(params.officialWhatsApp);
  const deskDisplay = formatWhatsAppDisplay(params.officialWhatsApp);

  if (memberDigits) {
    return {
      href: `https://wa.me/${memberDigits}?text=${encoded}`,
      targetKind: "member",
      recipientDisplay: formatWhatsAppDisplay(memberDigits),
      deskDisplay,
    };
  }
  if (deskDigits) {
    return {
      href: `https://wa.me/${deskDigits}?text=${encoded}`,
      targetKind: "desk",
      recipientDisplay: null,
      deskDisplay,
    };
  }
  return {
    href: `https://api.whatsapp.com/send?text=${encoded}`,
    targetKind: "picker",
    recipientDisplay: null,
    deskDisplay,
  };
}
