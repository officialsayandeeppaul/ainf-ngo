import { normalizeAadhaarDigits } from "./member-auth";
import { isValidCardRegNo } from "./membership-card-art";
import { e164India, indianMobile } from "./mobile-auth";

export const SHEET_SPREADSHEET_ID = "1drx8RBxhq88LcHyyEQVSS6y7S_TbxnsP2kMldX2Y_PU";

export type SheetTabSpec = {
  gid: string;
  name: string;
  localFile: string;
  isMirrorCheck: boolean;
};

export const SHEET_TABS: readonly SheetTabSpec[] = [
  { gid: "1614312137", name: "OBSERVER", localFile: "tab_1614312137_OBSERVER.csv", isMirrorCheck: false },
  { gid: "286604347", name: "SECRATARY", localFile: "tab_286604347_SECRATARY.csv", isMirrorCheck: false },
  { gid: "1404335797", name: "HEAD OBSERVER", localFile: "tab_1404335797_HEAD_OBSERVER.csv", isMirrorCheck: false },
  { gid: "1411255264", name: "MEMBER", localFile: "tab_1411255264_MEMBER.csv", isMirrorCheck: false },
  { gid: "1978771908", name: "Sheet1", localFile: "tab_1978771908_Sheet1.csv", isMirrorCheck: true },
] as const;

export type SheetDesignation = "MEMBER" | "OBSERVER" | "HEAD OBSERVER" | "SECRETARY";

export type DesignationTierSpec = {
  slug: string;
  name: SheetDesignation;
  badge: string;
  badgeColor: string;
  description: string;
  sortOrder: number;
};

export const DESIGNATION_TIER_SPECS: Record<SheetDesignation, DesignationTierSpec> = {
  MEMBER: {
    slug: "member",
    name: "MEMBER",
    badge: "Member",
    badgeColor: "#2563eb",
    description: "Official registered Member of All Indian Nevarlands Foundation.",
    sortOrder: 10,
  },
  OBSERVER: {
    slug: "observer",
    name: "OBSERVER",
    badge: "Observer",
    badgeColor: "#0f766e",
    description: "Field Observer appointed by All Indian Nevarlands Foundation.",
    sortOrder: 11,
  },
  "HEAD OBSERVER": {
    slug: "head-observer",
    name: "HEAD OBSERVER",
    badge: "Head Observer",
    badgeColor: "#7c3aed",
    description: "Head Observer overseeing regional units for All Indian Nevarlands Foundation.",
    sortOrder: 12,
  },
  SECRETARY: {
    slug: "secretary",
    name: "SECRETARY",
    badge: "Secretary",
    badgeColor: "#b45309",
    description: "Unit Secretary at All Indian Nevarlands Foundation.",
    sortOrder: 13,
  },
};

export type ParsedSheetMember = {
  tabName: string;
  rowNumber: number;
  applicationNo: string;
  regNo: string;
  name: string;
  fatherName: string | null;
  designation: SheetDesignation;
  phoneE164: string | null;
  aadhaarDigits: string | null;
  aadhaarLast4: string | null;
  area: string | null;
  validFrom: Date;
  validUpto: Date;
};

/** Parses RFC-4180 CSV text (handling UTF-8 BOM, quotes, and CRLF/LF newlines). */
export function parseCsv(rawText: string): string[][] {
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      // Ignore CR; LF closes the row.
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Parses `D/M/YYYY` sheet dates into India-aligned UTC bounds (00:00Z start, 23:59:59.999 IST end). */
export function parseSheetDate(raw: string, boundary: "start" | "end"): Date {
  const clean = raw.trim();
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(clean);
  if (!match) {
    throw new Error(`Invalid sheet date "${raw}" (expected D/M/YYYY).`);
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  // 18:29:59.999 UTC is 23:59:59.999 IST (UTC+05:30), so formatDay() displays the exact sheet date in India time.
  const hour = boundary === "start" ? 0 : 18;
  const minute = boundary === "start" ? 0 : 29;
  const second = boundary === "start" ? 0 : 59;
  const ms = boundary === "start" ? 0 : 999;

  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`Calendar-invalid sheet date "${raw}".`);
  }
  return date;
}

function normalizeDesignation(raw: string): SheetDesignation {
  const clean = raw.trim().toUpperCase().replace(/\s+/g, " ");
  if (clean === "SECRATARY" || clean === "SECRETARY") return "SECRETARY";
  if (clean === "MEMBER" || clean === "OBSERVER" || clean === "HEAD OBSERVER") {
    return clean;
  }
  throw new Error(`Unsupported sheet designation "${raw}".`);
}

function headerIndexMap(headerRow: string[]) {
  const map = new Map<string, number>();
  headerRow.forEach((col, i) => {
    const key = col.trim().toLowerCase();
    if (key && !map.has(key)) map.set(key, i);
  });

  const col = (name: string) => {
    const idx = map.get(name.toLowerCase());
    if (idx === undefined) {
      throw new Error(`Required column "${name}" missing in sheet headers: ${headerRow.join(", ")}`);
    }
    return idx;
  };

  return {
    applicationNo: col("Application No."),
    regNo: col("Registration No."),
    name: col("Name"),
    fatherName: col("Father's Name"),
    designation: col("Designation"),
    phone: col("Phone No."),
    aadhaar: col("Aadhar ID"),
    area: col("Area"),
    validFrom: col("VALID FROM"),
    validUpto: col("VALID UPTO"),
  };
}

/** Parses one worksheet CSV into normalized member records plus empty-template count. */
export function parseSheetTabCsv(input: {
  tabName: string;
  csvText: string;
}): { records: ParsedSheetMember[]; skippedEmptyRows: number } {
  const rows = parseCsv(input.csvText);
  if (rows.length < 2) {
    return { records: [], skippedEmptyRows: 0 };
  }

  const cols = headerIndexMap(rows[0]!);
  const records: ParsedSheetMember[] = [];
  let skippedEmptyRows = 0;

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i]!;
    const cell = (idx: number) => (row[idx] ?? "").trim().replace(/\s+/g, " ");

    const applicationNo = cell(cols.applicationNo);
    const regNo = cell(cols.regNo).toUpperCase();
    const name = cell(cols.name);
    const fatherName = cell(cols.fatherName) || null;
    const rawDesignation = cell(cols.designation);
    const rawPhone = cell(cols.phone);
    const rawAadhaar = cell(cols.aadhaar);
    const area = cell(cols.area) || null;
    const rawFrom = cell(cols.validFrom);
    const rawUpto = cell(cols.validUpto);

    // Pre-numbered template rows in MEMBER (Sl. No. 1721..2120) have no person data.
    if (!name && !fatherName && !rawPhone && !rawAadhaar && !area && !rawFrom && !rawUpto) {
      skippedEmptyRows += 1;
      continue;
    }

    const rowNumber = i + 1;
    const label = `${input.tabName} row ${rowNumber} (App ${applicationNo || "?"})`;
    if (!applicationNo) throw new Error(`${label}: missing Application No.`);
    if (!isValidCardRegNo(regNo)) throw new Error(`${label}: invalid Registration No. "${regNo}".`);
    if (!name) throw new Error(`${label}: missing Name.`);
    if (!rawDesignation) throw new Error(`${label}: missing Designation.`);
    if (!rawFrom || !rawUpto) throw new Error(`${label}: missing VALID FROM / VALID UPTO.`);

    let phoneE164: string | null = null;
    if (rawPhone) {
      const mobile10 = indianMobile(rawPhone);
      if (!mobile10) throw new Error(`${label}: invalid Indian phone "${rawPhone}".`);
      phoneE164 = e164India(mobile10);
    }

    let aadhaarDigits: string | null = null;
    let aadhaarLast4: string | null = null;
    if (rawAadhaar) {
      aadhaarDigits = normalizeAadhaarDigits(rawAadhaar);
      if (!aadhaarDigits) throw new Error(`${label}: invalid Aadhaar "${rawAadhaar}".`);
      aadhaarLast4 = aadhaarDigits.slice(-4);
    }

    const validFrom = parseSheetDate(rawFrom, "start");
    const validUpto = parseSheetDate(rawUpto, "end");
    if (validUpto <= validFrom) {
      throw new Error(`${label}: VALID UPTO must be after VALID FROM.`);
    }

    records.push({
      tabName: input.tabName,
      rowNumber,
      applicationNo,
      regNo,
      name,
      fatherName,
      designation: normalizeDesignation(rawDesignation),
      phoneE164,
      aadhaarDigits,
      aadhaarLast4,
      area,
      validFrom,
      validUpto,
    });
  }

  return { records, skippedEmptyRows };
}

function sameMemberData(a: ParsedSheetMember, b: ParsedSheetMember): boolean {
  return (
    a.regNo === b.regNo &&
    a.name === b.name &&
    a.fatherName === b.fatherName &&
    a.designation === b.designation &&
    a.phoneE164 === b.phoneE164 &&
    a.aadhaarDigits === b.aadhaarDigits &&
    a.area === b.area &&
    a.validFrom.getTime() === b.validFrom.getTime() &&
    a.validUpto.getTime() === b.validUpto.getTime()
  );
}

/** Merges parsed tabs, deduplicating exact mirrors (e.g. Sheet1 vs MEMBER). */
export function mergeParsedSheetTabs(
  parsedTabs: Array<{
    tabName: string;
    isMirrorCheck: boolean;
    records: ParsedSheetMember[];
    skippedEmptyRows: number;
  }>
) {
  const byApp = new Map<string, ParsedSheetMember>();
  let skippedEmptyRows = 0;
  let deduplicatedMirrors = 0;
  const perTabCounts: Record<string, number> = {};
  const perDesignationCounts: Record<SheetDesignation, number> = {
    MEMBER: 0,
    OBSERVER: 0,
    "HEAD OBSERVER": 0,
    SECRETARY: 0,
  };

  const ordered = [
    ...parsedTabs.filter((tab) => !tab.isMirrorCheck),
    ...parsedTabs.filter((tab) => tab.isMirrorCheck),
  ];

  for (const tab of ordered) {
    skippedEmptyRows += tab.skippedEmptyRows;
    perTabCounts[tab.tabName] = tab.records.length;

    for (const record of tab.records) {
      const existing = byApp.get(record.applicationNo);
      if (existing) {
        if (tab.isMirrorCheck && sameMemberData(existing, record)) {
          deduplicatedMirrors += 1;
          continue;
        }
        throw new Error(
          `Conflicting duplicate Application No. ${record.applicationNo} between ${existing.tabName} row ${existing.rowNumber} and ${record.tabName} row ${record.rowNumber}.`
        );
      }
      byApp.set(record.applicationNo, record);
      perDesignationCounts[record.designation] += 1;
    }
  }

  return {
    records: [...byApp.values()],
    skippedEmptyRows,
    deduplicatedMirrors,
    perTabCounts,
    perDesignationCounts,
  };
}

export function sheetCsvExportUrl(gid: string, spreadsheetId = SHEET_SPREADSHEET_ID): string {
  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}`;
}
