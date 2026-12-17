import { inflateRawSync } from "node:zlib";
import { Role, KycStatus, UserStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  buildExportSpreadsheetFromRows,
  buildExportWhere,
  formatExportPhone,
  formatIstDateSlash,
  type ExportMemberRow,
} from "@/lib/admin-user-export";
import {
  ALL_EXPORT_COLUMN_KEYS,
  OFFICIAL_SHEET_COLUMN_KEYS,
  resolveExportColumns,
} from "@/lib/export-columns";
import {
  buildCsvBuffer,
  buildXlsxBuffer,
  excelColRef,
  sanitizeCsvCell,
} from "@/lib/spreadsheet-export";

function unzipEntries(zipBuf: Buffer): Record<string, string> {
  const entries: Record<string, string> = {};
  let offset = 0;
  while (offset + 30 <= zipBuf.length) {
    const sig = zipBuf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const method = zipBuf.readUInt16LE(offset + 8);
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const name = zipBuf.subarray(offset + 30, offset + 30 + nameLen).toString("utf8");
    const dataStart = offset + 30 + nameLen + extraLen;
    const compData = zipBuf.subarray(dataStart, dataStart + compSize);
    const raw = method === 8 ? inflateRawSync(compData) : compData;
    entries[name] = raw.toString("utf8");
    offset = dataStart + compSize;
  }
  return entries;
}

describe("spreadsheet export primitives", () => {
  it("generates Excel column letters across A-Z and multi-letter ranges", () => {
    expect(excelColRef(0)).toBe("A");
    expect(excelColRef(25)).toBe("Z");
    expect(excelColRef(26)).toBe("AA");
    expect(excelColRef(27)).toBe("AB");
  });

  it("writes RFC-4180 UTF-8 BOM CSV with formula neutralization", () => {
    expect(sanitizeCsvCell("=CMD()")).toBe("'=CMD()");
    expect(sanitizeCsvCell("+441234")).toBe("'+441234");
    expect(sanitizeCsvCell("-100")).toBe("'-100");
    expect(sanitizeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(sanitizeCsvCell("Normal Name")).toBe("Normal Name");

    const buf = buildCsvBuffer({
      headers: ["Sl. No.", "Name", "Note"],
      rows: [
        [1, 'SOREN, "RAM"', "=1+1"],
        [2, "Manjulika Soren", "Assam"],
      ],
    });
    const text = buf.toString("utf8");
    expect(text.startsWith("\uFEFFSl. No.,Name,Note\r\n")).toBe(true);
    expect(text).toContain('1,"SOREN, ""RAM""",\'=1+1\r\n');
    expect(text).toContain("2,Manjulika Soren,Assam\r\n");
  });

  it("builds a valid deflated OOXML .xlsx workbook with styled frozen green header and escaped XML", () => {
    const buf = buildXlsxBuffer({
      sheetName: "AINF / Members",
      headers: ["Sl. No.", "Name", "Notes"],
      rows: [
        [1, "Sandhyarani & Hansda <Secretary>", 'Quote "Test"'],
        [2, "Balhi Marandi", "Odisha"],
      ],
      numericCols: [true, false, false],
      colWidths: [8, 26, 20],
    });

    const files = unzipEntries(buf);
    expect(Object.keys(files).sort()).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/workbook.xml",
      "xl/worksheets/sheet1.xml",
    ]);

    expect(files["xl/workbook.xml"]).toContain('name="AINF   Members"');
    expect(files["xl/styles.xml"]).toContain('fgColor rgb="FF166534"');
    const sheet = files["xl/worksheets/sheet1.xml"]!;
    expect(sheet).toContain('<dimension ref="A1:C3"/>');
    expect(sheet).toContain('ySplit="1"');
    expect(sheet).toContain('<autoFilter ref="A1:C3"/>');
    expect(sheet).toContain('<c r="A2" s="2"><v>1</v></c>');
    expect(sheet).toContain("Sandhyarani &amp; Hansda &lt;Secretary&gt;");
    expect(sheet).toContain("Quote &quot;Test&quot;");
  });
});

describe("admin member export builder", () => {
  const sampleRows: ExportMemberRow[] = [
    {
      id: "u_mem",
      applicationNo: "811509",
      email: "app-811509@member.theainf.in",
      phone: null,
      firstName: "SUSHMA",
      lastName: "SOREN",
      fatherName: "NANDLAL SOREN",
      address: "BIHAR",
      aadhaarLast4: "2387",
      designation: "MEMBER",
      role: Role.VERIFIED_USER,
      status: UserStatus.ACTIVE,
      kycStatus: KycStatus.APPROVED,
      panVerified: true,
      identityVerifiedByAdminAt: new Date("2026-12-16T10:00:00.000Z"),
      mustChangePassword: true,
      passwordHash: "scrypt$abc",
      featuredOnTeam: false,
      membershipPeriodStartedAt: new Date("2026-11-24T00:00:00.000Z"),
      membershipExpiresAt: new Date("2031-11-24T18:29:59.999Z"),
      createdAt: new Date("2026-12-16T10:00:00.000Z"),
      membershipCard: {
        regNo: "AINF009557",
        token: "tok_mem_1",
        issuedAt: new Date("2026-11-24T00:00:00.000Z"),
        expiresAt: new Date("2031-11-24T18:29:59.999Z"),
      },
    },
    {
      id: "u_sec",
      applicationNo: "224419",
      email: "9304368307@mobile.theainf.in",
      phone: "+919304368307",
      firstName: "SANDHYARANI",
      lastName: "HANSDA",
      fatherName: "LATE NAYAN HANSDA",
      address: "JHARKHAND",
      aadhaarLast4: "6057",
      designation: "SECRETARY",
      role: Role.VERIFIED_USER,
      status: UserStatus.ACTIVE,
      kycStatus: KycStatus.APPROVED,
      panVerified: true,
      identityVerifiedByAdminAt: new Date("2026-12-16T10:00:00.000Z"),
      mustChangePassword: false,
      passwordHash: "scrypt$def",
      featuredOnTeam: true,
      membershipPeriodStartedAt: new Date("2026-07-12T00:00:00.000Z"),
      membershipExpiresAt: new Date("2031-07-12T18:29:59.999Z"),
      createdAt: new Date("2026-12-16T10:00:00.000Z"),
      membershipCard: {
        regNo: "AINF970625",
        token: "tok_sec_1",
        issuedAt: new Date("2026-07-12T00:00:00.000Z"),
        expiresAt: new Date("2031-07-12T18:29:59.999Z"),
      },
    },
  ];

  it("formats IST dates, strips +91 prefix cleanly for sheet phone column, and validates column order", () => {
    expect(formatIstDateSlash(new Date("2031-07-12T18:29:59.999Z"))).toBe("12/07/2031");
    expect(formatExportPhone("+919304368307")).toBe("9304368307");

    const customCols = resolveExportColumns(["regNo", "name", "phone", "regNo", "nonexistent"]);
    expect(customCols.map((c) => c.key)).toEqual(["regNo", "name", "phone"]);
    expect(resolveExportColumns(undefined).map((c) => c.key)).toEqual(OFFICIAL_SHEET_COLUMN_KEYS);
  });

  it("sorts SECRETARY before MEMBER and exports customized CSV and XLSX with QR URLs", () => {
    const cols = resolveExportColumns(ALL_EXPORT_COLUMN_KEYS);
    const csv = buildExportSpreadsheetFromRows({
      rows: sampleRows,
      columns: cols,
      format: "csv",
      appOrigin: "https://theainf.in",
      now: new Date("2026-12-17T04:00:00.000Z"),
    });

    expect(csv.filename).toBe("ainf-members-17-12-2026.csv");
    expect(csv.rowCount).toBe(2);
    const lines = csv.buffer.toString("utf8").trim().split(/\r?\n/);
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("AINF970625,SANDHYARANI HANSDA");
    expect(lines[1]).toContain("https://theainf.in/card/verify?c=tok_sec_1");
    expect(lines[1]).toContain("Personal password set");
    expect(lines[2]).toContain("AINF009557,SUSHMA SOREN");
    expect(lines[2]).toContain("Pending temp password setup");
    expect(lines[2]).toContain("•••• •••• 2387");

    const xlsx = buildExportSpreadsheetFromRows({
      rows: sampleRows,
      columns: resolveExportColumns(["slNo", "name", "designation", "validUpto"]),
      format: "xlsx",
      appOrigin: "https://theainf.in",
      now: new Date("2026-12-17T04:00:00.000Z"),
    });
    expect(xlsx.filename).toBe("ainf-members-17-12-2026.xlsx");
    const files = unzipEntries(xlsx.buffer);
    const xml = files["xl/worksheets/sheet1.xml"]!;
    expect(xml).toContain("SANDHYARANI HANSDA");
    expect(xml).toContain("12/07/2031");
  });

  it("constructs search + designation + verification where filters", () => {
    const where = buildExportWhere({
      designation: "OBSERVER",
      verified: "VERIFIED_ONLY",
      status: UserStatus.ACTIVE,
      q: "9876543210",
    });
    expect(where.AND).toHaveLength(4);
  });
});
