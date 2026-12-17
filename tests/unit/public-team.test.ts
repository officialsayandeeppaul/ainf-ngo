import { beforeEach, describe, expect, it, vi } from "vitest";
import { Role, UserStatus } from "@prisma/client";

const h = vi.hoisted(() => ({
  dbConfigured: true,
  rows: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/env", () => ({
  get isDatabaseConfigured() {
    return h.dbConfigured;
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findMany: vi.fn(async () => h.rows),
    },
  },
}));

import {
  DEFAULT_TEAM_MEMBERS,
  formatTeamPersonName,
  formatTeamRoleLabel,
  getPublicTeamMembers,
} from "@/lib/public-team";

beforeEach(() => {
  h.dbConfigured = true;
  h.rows = [];
});

describe("public team helpers", () => {
  it("normalizes uppercase sheet names and area labels without losing mixed case", () => {
    expect(formatTeamPersonName("SANDHYARANI HANSDA")).toBe("Sandhyarani Hansda");
    expect(formatTeamPersonName("Sawandew  Hansda")).toBe("Sawandew Hansda");
    expect(formatTeamRoleLabel("SECRETARY", "JHARKHAND")).toBe("Secretary · Jharkhand");
    expect(formatTeamRoleLabel("HEAD OBSERVER", "ODISHA")).toBe("Head Observer · Odisha");
    expect(formatTeamRoleLabel("MEMBER", null)).toBe("Member");
  });

  it("returns fallback DEFAULT_TEAM_MEMBERS when database is unconfigured or empty", async () => {
    h.dbConfigured = false;
    const offline = await getPublicTeamMembers(6);
    expect(offline).toEqual(DEFAULT_TEAM_MEMBERS.slice(0, 6));

    h.dbConfigured = true;
    h.rows = [];
    const empty = await getPublicTeamMembers(6);
    expect(empty).toEqual(DEFAULT_TEAM_MEMBERS.slice(0, 6));
  });

  it("orders admin-featured members first, then SECRETARY, then HEAD OBSERVER", async () => {
    h.rows = [
      {
        id: "u_ho",
        firstName: "SAWANDEW",
        lastName: "HANSDA",
        designation: "HEAD OBSERVER",
        address: "JHARKHAND",
        featuredOnTeam: false,
        status: UserStatus.ACTIVE,
        role: Role.VERIFIED_USER,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        membershipCard: { regNo: "AINF0002" },
      },
      {
        id: "u_sec",
        firstName: "SANDHYARANI",
        lastName: "HANSDA",
        designation: "SECRETARY",
        address: "JHARKHAND",
        featuredOnTeam: false,
        status: UserStatus.ACTIVE,
        role: Role.VERIFIED_USER,
        createdAt: new Date("2026-01-02T00:00:00Z"),
        membershipCard: { regNo: "AINF0001" },
      },
      {
        id: "u_feat",
        firstName: "Rani Marandi",
        lastName: null,
        designation: "MEMBER",
        address: "Dumka",
        featuredOnTeam: true,
        status: UserStatus.ACTIVE,
        role: Role.VERIFIED_USER,
        createdAt: new Date("2026-12-17T00:00:00Z"),
        membershipCard: { regNo: "AINF9999" },
      },
    ];

    const list = await getPublicTeamMembers(12);
    expect(list.map((m) => m.id)).toEqual(["u_feat", "u_sec", "u_ho"]);
    expect(list[0]).toMatchObject({
      name: "Rani Marandi",
      roleLabel: "Member · Dumka",
      regNo: "AINF9999",
    });
    expect(list[1]).toMatchObject({
      name: "Sandhyarani Hansda",
      roleLabel: "Secretary · Jharkhand",
    });
  });
});
