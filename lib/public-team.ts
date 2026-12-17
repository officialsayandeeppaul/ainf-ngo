import { Role, UserStatus } from "@prisma/client";
import { db } from "./db";
import { isDatabaseConfigured } from "./env";

export type PublicTeamMember = {
  id: string;
  name: string;
  designation: string;
  area: string | null;
  roleLabel: string;
  regNo?: string | null;
};

const DESIGNATION_LABELS: Record<string, string> = {
  SECRETARY: "Secretary",
  "HEAD OBSERVER": "Head Observer",
  OBSERVER: "Observer",
  MEMBER: "Member",
};

const DESIGNATION_RANK: Record<string, number> = {
  SECRETARY: 0,
  "HEAD OBSERVER": 1,
  OBSERVER: 2,
  MEMBER: 3,
};

function toTitleCaseWords(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((word) => {
      if (!word) return "";
      // Preserve explicit acronyms like AINF or abbreviations with dots.
      if (word === "AINF") return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

export function formatTeamPersonName(raw: string): string {
  const clean = raw.trim().replace(/\s+/g, " ");
  if (!clean) return "AINF Member";
  return clean === clean.toUpperCase() ? toTitleCaseWords(clean) : clean;
}

export function formatTeamRoleLabel(designation: string | null, area: string | null): string {
  const key = (designation ?? "").trim().toUpperCase();
  const base = DESIGNATION_LABELS[key] || (designation ? toTitleCaseWords(designation) : "Member");
  const cleanArea = area?.trim() ? (area.trim() === area.trim().toUpperCase() ? toTitleCaseWords(area) : area.trim()) : null;
  return cleanArea ? `${base} · ${cleanArea}` : base;
}

export const DEFAULT_TEAM_MEMBERS: PublicTeamMember[] = [
  {
    id: "default-224419",
    name: "Sandhyarani Hansda",
    designation: "SECRETARY",
    area: "Jharkhand",
    roleLabel: "Secretary · Jharkhand",
  },
  {
    id: "default-102458",
    name: "Manjulika Soren",
    designation: "SECRETARY",
    area: "Assam",
    roleLabel: "Secretary · Assam",
  },
  {
    id: "default-115963",
    name: "Balhi Marandi",
    designation: "SECRETARY",
    area: "Odisha",
    roleLabel: "Secretary · Odisha",
  },
  {
    id: "default-444194",
    name: "Sawandew Hansda",
    designation: "HEAD OBSERVER",
    area: "Jharkhand",
    roleLabel: "Head Observer · Jharkhand",
  },
  {
    id: "default-444195",
    name: "Salkhu Marndi",
    designation: "HEAD OBSERVER",
    area: "Odisha",
    roleLabel: "Head Observer · Odisha",
  },
  {
    id: "default-444196",
    name: "Subhadra Sinku",
    designation: "HEAD OBSERVER",
    area: "Jharkhand",
    roleLabel: "Head Observer · Jharkhand",
  },
];

/**
 * Loads real verified AINF leadership & admin-featured members for the public
 * "Meet the AINF Team" cards on /about-us and /join-as-volunteer.
 */
export async function getPublicTeamMembers(limit = 12): Promise<PublicTeamMember[]> {
  if (!isDatabaseConfigured) {
    return DEFAULT_TEAM_MEMBERS.slice(0, limit);
  }
  try {
    const rows = await db.user.findMany({
      where: {
        status: UserStatus.ACTIVE,
        role: Role.VERIFIED_USER,
        OR: [
          { featuredOnTeam: true },
          { designation: { in: ["SECRETARY", "HEAD OBSERVER"] } },
        ],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        designation: true,
        address: true,
        featuredOnTeam: true,
        createdAt: true,
        membershipCard: { select: { regNo: true } },
      },
      take: 60,
    });

    if (rows.length === 0) {
      return DEFAULT_TEAM_MEMBERS.slice(0, limit);
    }

    rows.sort((a, b) => {
      if (a.featuredOnTeam !== b.featuredOnTeam) return a.featuredOnTeam ? -1 : 1;
      const rankA = DESIGNATION_RANK[(a.designation ?? "").toUpperCase()] ?? 9;
      const rankB = DESIGNATION_RANK[(b.designation ?? "").toUpperCase()] ?? 9;
      if (rankA !== rankB) return rankA - rankB;
      if (a.featuredOnTeam) return b.createdAt.getTime() - a.createdAt.getTime();
      return a.createdAt.getTime() - b.createdAt.getTime();
    });

    return rows.slice(0, limit).map((row) => {
      const fullName = [row.firstName, row.lastName].filter(Boolean).join(" ");
      const designation = (row.designation ?? "MEMBER").trim().toUpperCase();
      const area = row.address?.trim() ? toTitleCaseWords(row.address) : null;
      return {
        id: row.id,
        name: formatTeamPersonName(fullName),
        designation,
        area,
        roleLabel: formatTeamRoleLabel(designation, row.address),
        regNo: row.membershipCard?.regNo ?? null,
      };
    });
  } catch (error) {
    console.error("[public-team] failed loading team members from DB", error);
    return DEFAULT_TEAM_MEMBERS.slice(0, limit);
  }
}
