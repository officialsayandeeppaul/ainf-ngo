import { describe, expect, it } from "vitest";
import { accountDetails, withAccountDetails } from "@/lib/account-details";

const member = { firstName: "Mina", lastName: "Das", email: "Mina@Example.com", phone: "+919876543210" };
const typed = { name: "Someone Else", email: "other@x.com", phone: "9123456789" };

describe("accountDetails", () => {
  it("gives the account's name, lowercased email and 10-digit mobile", () => {
    expect(accountDetails(member)).toEqual({ name: "Mina Das", email: "mina@example.com", phone: "9876543210" });
  });

  it("leaves out a placeholder email that receives nothing", () => {
    expect(accountDetails({ ...member, email: "9876543210@mobile.theainf.in" }).email).toBe("");
    expect(accountDetails({ ...member, email: "a1b2@member.theainf.in" }).email).toBe("");
  });

  it("reads stored mobiles in every shape and drops what is not an Indian mobile", () => {
    expect(accountDetails({ ...member, phone: "919876543210" }).phone).toBe("9876543210");
    expect(accountDetails({ ...member, phone: "09876543210" }).phone).toBe("9876543210");
    expect(accountDetails({ ...member, phone: "+1 415 555 0100" }).phone).toBe("");
    expect(accountDetails({ ...member, phone: null }).phone).toBe("");
  });

  it("needs a name of at least two letters and caps it at 80", () => {
    expect(accountDetails({ ...member, firstName: "M", lastName: null }).name).toBe("");
    expect(accountDetails({ ...member, firstName: "  ", lastName: "  " }).name).toBe("");
    expect(accountDetails({ ...member, firstName: "A".repeat(100), lastName: null }).name).toHaveLength(80);
  });
});

describe("withAccountDetails", () => {
  it("leaves a signed-out visitor's values alone", () => {
    expect(withAccountDetails(typed, null)).toEqual(typed);
    expect(withAccountDetails(typed, undefined)).toEqual(typed);
  });

  it("puts the account's details over whatever a signed-in member sent", () => {
    expect(withAccountDetails({ ...typed, amountPaise: 50000 }, member)).toEqual({
      name: "Mina Das",
      email: "mina@example.com",
      phone: "9876543210",
      amountPaise: 50000,
    });
  });

  it("keeps the typed value for any detail the account lacks", () => {
    const mobileSignUp = { firstName: null, lastName: null, email: "9876543210@mobile.theainf.in", phone: null };
    expect(withAccountDetails(typed, mobileSignUp)).toEqual(typed);
    expect(withAccountDetails({ ...typed, phone: null }, { ...member, phone: null }).phone).toBeNull();
  });
});
