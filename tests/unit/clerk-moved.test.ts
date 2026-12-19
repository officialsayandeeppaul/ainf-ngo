import { describe, expect, it } from "vitest";
import { isClerkNotFound, isMovedClerkAccount } from "@/lib/clerk-moved";

const notFound = Object.assign(new Error("Not Found"), {
  status: 404,
  clerkError: true,
  errors: [{ code: "resource_not_found", message: "not found" }],
});

const usersThat = (outcome: "found" | "missing" | "down") => ({
  calls: 0,
  async getUser(_id: string) {
    this.calls += 1;
    if (outcome === "found") return { id: _id };
    if (outcome === "missing") throw notFound;
    throw Object.assign(new Error("Service unavailable"), { status: 503 });
  },
});

describe("isClerkNotFound", () => {
  it("recognises Clerk's not-found answer by status or code", () => {
    expect(isClerkNotFound(notFound)).toBe(true);
    expect(isClerkNotFound({ errors: [{ code: "resource_not_found" }] })).toBe(true);
    expect(isClerkNotFound({ status: 422, errors: [{ code: "form_password_incorrect" }] })).toBe(false);
    expect(isClerkNotFound(new Error("network"))).toBe(false);
    expect(isClerkNotFound(null)).toBe(false);
  });
});

describe("isMovedClerkAccount", () => {
  it("is true only when this Clerk instance has never had the user", async () => {
    expect(await isMovedClerkAccount(usersThat("missing"), { clerkId: "user_dev123" })).toBe(true);
    expect(await isMovedClerkAccount(usersThat("found"), { clerkId: "user_dev123" })).toBe(false);
  });

  it("does not treat an outage as a move", async () => {
    expect(await isMovedClerkAccount(usersThat("down"), { clerkId: "user_dev123" })).toBe(false);
  });

  it("never touches members with their own password or placeholder ids", async () => {
    const users = usersThat("missing");
    expect(await isMovedClerkAccount(users, { clerkId: "user_dev123", passwordHash: "scrypt$..." })).toBe(false);
    expect(await isMovedClerkAccount(users, { clerkId: "pending:contact@theainf.in" })).toBe(false);
    expect(await isMovedClerkAccount(users, { clerkId: "member:AINF009557" })).toBe(false);
    expect(users.calls).toBe(0);
  });
});
