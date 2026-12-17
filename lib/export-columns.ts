/**
 * Isomorphic column definitions and presets for AINF member spreadsheet exports.
 * Safe to import in both server route handlers and client export dialogs.
 */

export type ExportColumnKey =
  | "slNo"
  | "applicationNo"
  | "regNo"
  | "name"
  | "fatherName"
  | "designation"
  | "phone"
  | "aadhaar"
  | "area"
  | "validFrom"
  | "validUpto"
  | "email"
  | "role"
  | "status"
  | "verification"
  | "passwordStatus"
  | "featuredOnTeam"
  | "verifyUrl"
  | "createdAt";

export type ExportColumnSpec = {
  key: ExportColumnKey;
  label: string;
  header: string;
  description: string;
  minWidth: number;
  numeric?: boolean;
};

export const EXPORT_COLUMNS: readonly ExportColumnSpec[] = [
  { key: "slNo", label: "Sl. No.", header: "Sl. No.", description: "Row index", minWidth: 8, numeric: true },
  {
    key: "applicationNo",
    label: "Application No.",
    header: "Application No.",
    description: "Sheet or manual application ID",
    minWidth: 16,
  },
  {
    key: "regNo",
    label: "Registration No.",
    header: "Registration No.",
    description: "Official ID card Regd. No. (AINF...)",
    minWidth: 18,
  },
  { key: "name", label: "Full Name", header: "Name", description: "Member full name", minWidth: 24 },
  {
    key: "fatherName",
    label: "Father's / Guardian's Name",
    header: "Father's Name",
    description: "Recorded guardian name",
    minWidth: 22,
  },
  {
    key: "designation",
    label: "Designation",
    header: "Designation",
    description: "MEMBER, OBSERVER, HEAD OBSERVER, SECRETARY",
    minWidth: 16,
  },
  { key: "phone", label: "Phone No.", header: "Phone No.", description: "10-digit Indian mobile", minWidth: 15 },
  {
    key: "aadhaar",
    label: "Aadhaar (Masked)",
    header: "Aadhar ID",
    description: "Masked last 4 digits (XXXX XXXX 1234)",
    minWidth: 18,
  },
  { key: "area", label: "Area / State", header: "Area", description: "State or district", minWidth: 16 },
  { key: "validFrom", label: "Valid From", header: "VALID FROM", description: "Card validity start (DD/MM/YYYY)", minWidth: 14 },
  { key: "validUpto", label: "Valid Upto", header: "VALID UPTO", description: "Card validity end (DD/MM/YYYY)", minWidth: 14 },
  { key: "email", label: "Email", header: "Email", description: "Account email address", minWidth: 26 },
  { key: "role", label: "Account Role", header: "Role", description: "USER, VERIFIED_USER, SUPER_ADMIN", minWidth: 15 },
  { key: "status", label: "Account Status", header: "Status", description: "ACTIVE, SUSPENDED, BANNED", minWidth: 13 },
  {
    key: "verification",
    label: "Identity Verification",
    header: "Verification",
    description: "Verified / Pending KYC state",
    minWidth: 18,
  },
  {
    key: "passwordStatus",
    label: "Password Setup",
    header: "Password Setup",
    description: "Pending temp setup vs Personal set",
    minWidth: 22,
  },
  {
    key: "featuredOnTeam",
    label: "Featured on Team",
    header: "Featured on Team",
    description: "Shown in public Meet the AINF Team",
    minWidth: 16,
  },
  {
    key: "verifyUrl",
    label: "QR Verify Link",
    header: "QR Verify URL",
    description: "Direct ID verification URL",
    minWidth: 38,
  },
  { key: "createdAt", label: "Joined Date", header: "Joined Date", description: "Account creation date", minWidth: 14 },
] as const;

export const OFFICIAL_SHEET_COLUMN_KEYS: ExportColumnKey[] = [
  "slNo",
  "applicationNo",
  "regNo",
  "name",
  "fatherName",
  "designation",
  "phone",
  "aadhaar",
  "area",
  "validFrom",
  "validUpto",
];

export const ALL_EXPORT_COLUMN_KEYS: ExportColumnKey[] = EXPORT_COLUMNS.map((c) => c.key);

export const VERIFY_AND_QR_COLUMN_KEYS: ExportColumnKey[] = [
  "slNo",
  "applicationNo",
  "regNo",
  "name",
  "designation",
  "phone",
  "aadhaar",
  "area",
  "verification",
  "passwordStatus",
  "validUpto",
  "verifyUrl",
];

export const DEFAULT_EXPORT_COLUMN_KEYS: ExportColumnKey[] = [...OFFICIAL_SHEET_COLUMN_KEYS];

export const EXPORT_PRESETS: Array<{ id: string; label: string; keys: ExportColumnKey[] }> = [
  { id: "official", label: "Official AINF Sheet (11)", keys: OFFICIAL_SHEET_COLUMN_KEYS },
  { id: "qr", label: "Verification & QR Links (12)", keys: VERIFY_AND_QR_COLUMN_KEYS },
  { id: "all", label: "All Fields (19)", keys: ALL_EXPORT_COLUMN_KEYS },
];

export function resolveExportColumns(requested?: readonly string[] | null): ExportColumnSpec[] {
  const byKey = new Map(EXPORT_COLUMNS.map((c) => [c.key, c]));
  if (!requested || requested.length === 0) {
    return DEFAULT_EXPORT_COLUMN_KEYS.map((k) => byKey.get(k)!);
  }
  const seen = new Set<ExportColumnKey>();
  const resolved: ExportColumnSpec[] = [];
  for (const raw of requested) {
    const key = raw.trim() as ExportColumnKey;
    const spec = byKey.get(key);
    if (spec && !seen.has(key)) {
      seen.add(key);
      resolved.push(spec);
    }
  }
  return resolved.length > 0 ? resolved : DEFAULT_EXPORT_COLUMN_KEYS.map((k) => byKey.get(k)!);
}
