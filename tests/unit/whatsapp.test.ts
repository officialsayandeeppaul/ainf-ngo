import { describe, expect, it } from "vitest";
import {
  buildMemberWhatsAppMessage,
  buildWhatsAppShareUrl,
  formatWhatsAppDigits,
  formatWhatsAppDisplay,
} from "@/lib/whatsapp";

describe("WhatsApp helper utilities", () => {
  it("normalizes Indian mobile numbers and international numbers cleanly", () => {
    expect(formatWhatsAppDigits("9876543210")).toBe("919876543210");
    expect(formatWhatsAppDigits("098765 43210")).toBe("919876543210");
    expect(formatWhatsAppDigits("+91-93043-68307")).toBe("919304368307");
    expect(formatWhatsAppDigits("abc")).toBeNull();
    expect(formatWhatsAppDisplay("9304368307")).toBe("+91 93043 68307");
  });

  it("includes temporary password, login IDs, QR link, and official WhatsApp desk when temp password is present", () => {
    const msg = buildMemberWhatsAppMessage({
      memberName: "Rani Marandi",
      designation: "SECRETARY",
      applicationNo: "224499",
      regNo: "AINF970999",
      phone: "9876543210",
      aadhaarLast4: "6057",
      tempPassword: "TempPass#99",
      cardToken: "card_tok_1",
      appOrigin: "https://theainf.in",
      officialWhatsApp: "919574468870",
    });

    expect(msg).toContain("Namaskar Rani Marandi");
    expect(msg).toContain("• *Designation:* SECRETARY");
    expect(msg).toContain("• *Application No.:* 224499");
    expect(msg).toContain("• *Registration No.:* AINF970999");
    expect(msg).toContain("https://theainf.in/sign-in");
    expect(msg).toContain("Mobile (+91 98765 43210) / Aadhaar (XXXX XXXX 6057) / Regd. No. (AINF970999)");
    expect(msg).toContain("• *Temporary Password:* TempPass#99");
    expect(msg).toContain("https://theainf.in/card/verify?c=card_tok_1");
    expect(msg).toContain("Official AINF WhatsApp Desk: +91 95744 68870");
  });

  it("omits temporary password for personal-password members while falling back gracefully for pending members", () => {
    const pendingMsg = buildMemberWhatsAppMessage({
      memberName: "Sushma Soren",
      mustChangePassword: true,
      defaultTempPasswordHint: "Ainf@2026",
      appOrigin: "https://theainf.in",
    });
    expect(pendingMsg).toContain("• *Temporary Password:* Ainf@2026");

    const settledMsg = buildMemberWhatsAppMessage({
      memberName: "Sushma Soren",
      mustChangePassword: false,
      defaultTempPasswordHint: "Ainf@2026",
      appOrigin: "https://theainf.in",
    });
    expect(settledMsg).not.toContain("Temporary Password");
  });

  it("builds direct member wa.me links and falls back cleanly when member phone is missing", () => {
    const memberLink = buildWhatsAppShareUrl({
      memberPhone: "9876543210",
      message: "Hello AINF",
      officialWhatsApp: "919574468870",
    });
    expect(memberLink).toEqual({
      href: "https://wa.me/919876543210?text=Hello%20AINF",
      targetKind: "member",
      recipientDisplay: "+91 98765 43210",
      deskDisplay: "+91 95744 68870",
    });

    const deskFallback = buildWhatsAppShareUrl({
      memberPhone: null,
      message: "Hello AINF",
      officialWhatsApp: "919574468870",
    });
    expect(deskFallback.targetKind).toBe("desk");
    expect(deskFallback.href).toBe("https://wa.me/919574468870?text=Hello%20AINF");

    const pickerFallback = buildWhatsAppShareUrl({
      memberPhone: null,
      message: "Hello AINF",
      officialWhatsApp: null,
    });
    expect(pickerFallback.targetKind).toBe("picker");
    expect(pickerFallback.href).toBe("https://api.whatsapp.com/send?text=Hello%20AINF");
  });
});
