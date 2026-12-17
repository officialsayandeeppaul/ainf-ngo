import { KycStatus, Prisma, Role, UserStatus } from "@prisma/client";
import { db } from "./db";
import { hashAadhaar, maskAadhaarLast4, normalizeAadhaarDigits } from "./member-auth";
import {
  resolveExportColumns,
  type ExportColumnKey,
  type ExportColumnSpec,
} from "./export-columns";
import {
  buildCsvBuffer,
  buildXlsxBuffer,
  type SpreadsheetCellValue,
} from "./spreadsheet-export";

export type MemberExportFormat = "xlsx" | "csv";

export type MemberExportQuery = {
  format?: MemberExportFormat;
  cols?: string[] | null;
  designation?: string | null;
  role?: Role | "ALL" | null;
  status?: UserStatus | "ALL" | null;
  verified?: "ALL" | "VERIFIED_ONLY" | "UNVERIFIED_ONLY" | null;
  q?: string | null;
};

export type ExportMemberRow = {
  id: string;
  applicationNo: string | null;
  email: string;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  fatherName: string | null;
  address: string | null;
  aadhaarLast4: string | null;
  designation: string | null;
  role: Role;
  status: UserStatus;
  kycStatus: KycStatus;
  panVerified: boolean;
  identityVerifiedByAdminAt: Date | null;
  mustChangePassword: boolean;
  passwordHash: string | null;
  featuredOnTeam: boolean;
  membershipPeriodStartedAt: Date | null;
  membershipExpiresAt: Date | null;
  createdAt: Date;
  membershipCard: {
    regNo: string;
    token: string;
    issuedAt: Date;
    expiresAt: Date;
  } | null;
};

const DESIGNATION_ORDER: Record<string, number> = {
  SECRETARY: 0,
  "HEAD OBSERVER": 1,
  OBSERVER: 2,
  MEMBER: 3,
};

const IST_OFFSET_MS = 5.5 * 3600 * 1000;

/** Formats a UTC timestamp into `DD/MM/YYYY` in India Standard Time. */
export function formatIstDateSlash(date: Date | null | undefined): string {
  if (!date) return "";
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const dd = String(ist.getUTCDate()).padStart(2, "0");
  const mm = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = ist.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatExportPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  return digits || phone.trim();
}

export function formatExportCell(
  columnKey: ExportColumnKey,
  row: ExportMemberRow,
  index0: number,
  appOrigin: string
): SpreadsheetCellValue {
  const fullName = [row.firstName, row.lastName].filter(Boolean).join(" ").trim();
  const origin = appOrigin.replace(/\/$/, "");
  switch (columnKey) {
    case "slNo":
      return index0 + 1;
    case "applicationNo":
      return row.applicationNo ?? "";
    case "regNo":
      return row.membershipCard?.regNo ?? "";
    case "name":
      return fullName;
    case "fatherName":
      return row.fatherName ?? "";
    case "designation":
      return row.designation ?? (row.role === Role.SUPER_ADMIN ? "SUPER ADMIN" : "MEMBER");
    case "phone":
      return formatExportPhone(row.phone);
    case "aadhaar":
      return row.aadhaarLast4 ? maskAadhaarLast4(row.aadhaarLast4) : "";
    case "area":
      return row.address ?? "";
    case "validFrom":
      return formatIstDateSlash(row.membershipPeriodStartedAt ?? row.membershipCard?.issuedAt);
    case "validUpto":
      return formatIstDateSlash(row.membershipExpiresAt ?? row.membershipCard?.expiresAt);
    case "email":
      return row.email;
    case "role":
      return row.role;
    case "status":
      return row.status;
    case "verification": {
      if (row.role === Role.VERIFIED_USER || row.kycStatus === KycStatus.APPROVED || row.panVerified || row.identityVerifiedByAdminAt) {
        return "Verified";
      }
      if (row.kycStatus === KycStatus.IN_REVIEW) return "In review";
      if (row.kycStatus === KycStatus.DECLINED) return "Declined";
      return "Pending";
    }
    case "passwordStatus":
      if (row.mustChangePassword) return "Pending temp password setup";
      if (row.passwordHash) return "Personal password set";
      return "Clerk / OTP";
    case "featuredOnTeam":
      return row.featuredOnTeam ? "Yes" : "No";
    case "verifyUrl":
      return row.membershipCard?.token
        ? `${origin}/card/verify?c=${encodeURIComponent(row.membershipCard.token)}`
        : "";
    case "createdAt":
      return formatIstDateSlash(row.createdAt);
  }
}

export function buildExportWhere(input: MemberExportQuery): Prisma.UserWhereInput {
  const and: Prisma.UserWhereInput[] = [];
  if (input.designation && input.designation !== "ALL") {
    and.push({ designation: { equals: input.designation.trim(), mode: "insensitive" } });
  }
  if (input.role && input.role !== "ALL") {
    and.push({ role: input.role });
  }
  if (input.status && input.status !== "ALL") {
    and.push({ status: input.status });
  }
  if (input.verified === "VERIFIED_ONLY") {
    and.push({ role: Role.VERIFIED_USER });
  } else if (input.verified === "UNVERIFIED_ONLY") {
    and.push({ role: Role.USER });
  }
  const q = input.q?.trim() ?? "";
  if (q) {
    const aadhaarDigits = normalizeAadhaarDigits(q);
    and.push({
      OR: [
        { email: { contains: q, mode: "insensitive" } },
        { firstName: { contains: q, mode: "insensitive" } },
        { lastName: { contains: q, mode: "insensitive" } },
        { address: { contains: q, mode: "insensitive" } },
        { phone: { contains: q } },
        { applicationNo: { contains: q, mode: "insensitive" } },
        { designation: { contains: q, mode: "insensitive" } },
        { aadhaarLast4: { contains: q } },
        { membershipCard: { is: { regNo: { contains: q, mode: "insensitive" } } } },
        ...(aadhaarDigits ? [{ aadhaarHash: hashAadhaar(aadhaarDigits) }] : []),
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

export function buildExportSpreadsheetFromRows(params: {
  rows: ExportMemberRow[];
  columns: ExportColumnSpec[];
  format: MemberExportFormat;
  appOrigin: string;
  now?: Date;
}): { filename: string; contentType: string; buffer: Buffer; rowCount: number } {
  const sorted = [...params.rows].sort((a, b) => {
    const rankA = DESIGNATION_ORDER[(a.designation ?? "").toUpperCase()] ?? 9;
    const rankB = DESIGNATION_ORDER[(b.designation ?? "").toUpperCase()] ?? 9;
    if (rankA !== rankB) return rankA - rankB;
    const appA = a.applicationNo ?? "";
    const appB = b.applicationNo ?? "";
    if (appA !== appB) return appA.localeCompare(appB, "en", { numeric: true });
    return b.createdAt.getTime() - a.createdAt.getTime();
  });

  const headers = params.columns.map((c) => c.header);
  const matrix = sorted.map((row, index) =>
    params.columns.map((col) => formatExportCell(col.key, row, index, params.appOrigin))
  );

  const dateStamp = formatIstDateSlash(params.now ?? new Date()).replace(/\//g, "-");
  if (params.format === "csv") {
    return {
      filename: `ainf-members-${dateStamp}.csv`,
      contentType: "text/csv; charset=utf-8",
      buffer: buildCsvBuffer({ headers, rows: matrix }),
      rowCount: sorted.length,
    };
  }

  return {
    filename: `ainf-members-${dateStamp}.xlsx`,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: buildXlsxBuffer({
      sheetName: "AINF Members",
      headers,
      rows: matrix,
      colWidths: params.columns.map((c) => c.minWidth),
      numericCols: params.columns.map((c) => Boolean(c.numeric)),
    }),
    rowCount: sorted.length,
  };
}

export async function exportMembersSpreadsheet(params: {
  query: MemberExportQuery;
  appOrigin: string;
}): Promise<{
  filename: string;
  contentType: string;
  buffer: Buffer;
  rowCount: number;
  columnKeys: ExportColumnKey[];
  format: MemberExportFormat;
}> {
  const format: MemberExportFormat = params.query.format === "csv" ? "csv" : "xlsx";
  const columns = resolveExportColumns(params.query.cols);
  const where = buildExportWhere(params.query);

  const rows = await db.user.findMany({
    where,
    take: 25_000,
    select: {
      id: true,
      applicationNo: true,
      email: true,
      phone: true,
      firstName: true,
      lastName: true,
      fatherName: true,
      address: true,
      aadhaarLast4: true,
      designation: true,
      role: true,
      status: true,
      kycStatus: true,
      panVerified: true,
      identityVerifiedByAdminAt: true,
      mustChangePassword: true,
      passwordHash: true,
      featuredOnTeam: true,
      membershipPeriodStartedAt: true,
      membershipExpiresAt: true,
      createdAt: true,
      membershipCard: {
        select: { regNo: true, token: true, issuedAt: true, expiresAt: true },
      },
    },
  });

  const built = buildExportSpreadsheetFromRows({
    rows,
    columns,
    format,
    appOrigin: params.appOrigin,
  });

  return {
    ...built,
    columnKeys: columns.map((c) => c.key),
    format,
  };
}
