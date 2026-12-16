import { describe, expect, it } from "vitest";
import { formatDay } from "@/lib/format-date";
import {
  DESIGNATION_TIER_SPECS,
  mergeParsedSheetTabs,
  parseCsv,
  parseSheetDate,
  parseSheetTabCsv,
  sheetCsvExportUrl,
} from "@/lib/sheet-import";

describe("Google Sheet CSV parser and merger", () => {
  it("parses RFC-4180 CSV with BOM, quotes, and newlines", () => {
    const rows = parseCsv('\uFEFFApplication No.,Name,Area\r\n1001,"SOREN, RAM",BIHAR\n1002,"O""BRIEN",JHARKHAND\n');
    expect(rows).toEqual([
      ["Application No.", "Name", "Area"],
      ["1001", "SOREN, RAM", "BIHAR"],
      ["1002", 'O"BRIEN', "JHARKHAND"],
    ]);
  });

  it("parses D/M/YYYY dates into exact India-aligned boundaries and rejects bad dates", () => {
    const start = parseSheetDate("12/7/2026", "start");
    const end = parseSheetDate("12/7/2031", "end");
    expect(start.toISOString()).toBe("2026-07-12T00:00:00.000Z");
    expect(end.toISOString()).toBe("2031-07-12T18:29:59.999Z");
    expect(formatDay(start)).toBe("12 Jul 2026");
    expect(formatDay(end)).toBe("12 Jul 2031");
    expect(() => parseSheetDate("31/02/2026", "start")).toThrow(/Calendar-invalid/);
    expect(() => parseSheetDate("2026-07-12", "start")).toThrow(/Invalid sheet date/);
  });

  it("parses MEMBER/OBSERVER/SECRETARY rows, skips blank pre-numbered template rows, and deduplicates exact mirrors", () => {
    const memberCsv = [
      "Sl. No.,Application No.,Registration No.,Name,Father's Name,Designation,Phone No.,Aadhar ID,Area,VALID FROM,VALID UPTO",
      "1,811509,AINF009557,SUSHMA SOREN,NANDLAL SOREN ,MEMBER,,965540292387,BIHAR,24/11/2026,24/11/2031",
      "2,811544,AINF009592,,,MEMBER,,,,,",
    ].join("\n");

    const sheet1Csv = [
      "Application No.,Registration No.,Name,Father's Name,Designation,Phone No.,Aadhar ID,Area,VALID FROM,VALID UPTO",
      "811509,AINF009557,SUSHMA SOREN,NANDLAL SOREN ,MEMBER,,965540292387,BIHAR,24/11/2026,24/11/2031",
    ].join("\n");

    const secretaryCsv = [
      "Application No.,Registration No.,Name,Father's Name,Designation,Phone No.,Aadhar ID,Area,VALID FROM,VALID UPTO",
      "224419,AINF970625,SANDHYARANI HANSDA,LATE NAYAN HANSDA,SECRATARY,9304368307,505288096057,JHARKHAND,12/7/2026,12/7/2031",
    ].join("\n");

    const parsedMember = parseSheetTabCsv({ tabName: "MEMBER", csvText: memberCsv });
    const parsedSheet1 = parseSheetTabCsv({ tabName: "Sheet1", csvText: sheet1Csv });
    const parsedSec = parseSheetTabCsv({ tabName: "SECRATARY", csvText: secretaryCsv });

    expect(parsedMember.skippedEmptyRows).toBe(1);
    expect(parsedSec.records[0]?.designation).toBe("SECRETARY");

    const merged = mergeParsedSheetTabs([
      { tabName: "MEMBER", isMirrorCheck: false, ...parsedMember },
      { tabName: "SECRATARY", isMirrorCheck: false, ...parsedSec },
      { tabName: "Sheet1", isMirrorCheck: true, ...parsedSheet1 },
    ]);

    expect(merged.deduplicatedMirrors).toBe(1);
    expect(merged.skippedEmptyRows).toBe(1);
    expect(merged.records).toHaveLength(2);
    expect(merged.perDesignationCounts).toEqual({
      MEMBER: 1,
      OBSERVER: 0,
      "HEAD OBSERVER": 0,
      SECRETARY: 1,
    });
    expect(DESIGNATION_TIER_SPECS[merged.records[1]!.designation].slug).toBe("secretary");
    expect(sheetCsvExportUrl("1978771908")).toContain("gid=1978771908");
  });
});
