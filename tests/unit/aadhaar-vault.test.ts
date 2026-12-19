import { describe, expect, it } from "vitest";
import { formatAadhaar, openAadhaar, sealAadhaar } from "@/lib/aadhaar-vault";

const SALT = "test-pan-salt-0123456789";

describe("aadhaar vault", () => {
  it("round-trips 11, 12 and 13 digit numbers", () => {
    for (const digits of ["12345678901", "123456789012", "1234567890123"]) {
      const sealed = sealAadhaar(digits, SALT);
      expect(sealed).toMatch(/^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
      expect(sealed).not.toContain(digits);
      expect(openAadhaar(sealed, SALT)).toBe(digits);
    }
  });

  it("uses a fresh IV, so the same number never seals the same way twice", () => {
    expect(sealAadhaar("123456789012", SALT)).not.toBe(sealAadhaar("123456789012", SALT));
  });

  it("refuses another key, tampering and junk", () => {
    const sealed = sealAadhaar("123456789012", SALT)!;
    expect(openAadhaar(sealed, "another-salt")).toBeNull();
    const [v, iv, tag, body] = sealed.split(".");
    const flipped = body!.slice(0, -2) + (body!.endsWith("A") ? "B" : "A") + body!.slice(-1);
    expect(openAadhaar([v, iv, tag, flipped].join("."), SALT)).toBeNull();
    expect(openAadhaar("v2.a.b.c", SALT)).toBeNull();
    expect(openAadhaar("", SALT)).toBeNull();
    expect(openAadhaar(null, SALT)).toBeNull();
  });

  it("seals only digit strings and needs a key", () => {
    expect(sealAadhaar("1234 5678 9012", SALT)).toBeNull();
    expect(sealAadhaar("12345", SALT)).toBeNull();
    expect(sealAadhaar("123456789012", "")).toBeNull();
  });

  it("groups digits in fours", () => {
    expect(formatAadhaar("123456789012")).toBe("1234 5678 9012");
    expect(formatAadhaar("1234567890123")).toBe("1234 5678 9012 3");
  });
});
