import { describe, expect, it } from "vitest";
import {
  addMonths,
  endOfDayIST,
  extendPaidUntil,
  licenceExpiry,
  shopProblem,
  todayIST,
} from "./logic";

describe("licence rules", () => {
  it("uses the Indian date", () => {
    // 20:00 UTC on 31 Dec is already 1 Jan in India
    expect(todayIST(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01");
    expect(endOfDayIST("2027-01-31").toISOString()).toBe("2027-01-31T18:29:59.999Z");
  });

  it("adds months, keeping month ends sensible", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-12-15", 12)).toBe("2027-12-15");
  });

  it("extends from today if the shop had run out, else from its paid date", () => {
    const now = new Date("2027-03-10T06:00:00Z");
    expect(extendPaidUntil("2027-01-31", 1, now)).toBe("2027-04-10");
    expect(extendPaidUntil("2027-05-31", 1, now)).toBe("2027-06-30");
  });

  it("says why a shop can't sign in", () => {
    const now = new Date("2027-03-10T06:00:00Z");
    expect(shopProblem({ active: 1, paid_until: "2027-03-10" }, now)).toBeNull();
    expect(shopProblem({ active: 1, paid_until: "2027-03-09" }, now)).toBe("expired");
    expect(shopProblem({ active: 0, paid_until: "2028-01-01" }, now)).toBe("suspended");
  });

  it("licence lasts 7 days offline but never past the paid day", () => {
    const now = new Date("2027-03-10T06:00:00Z");
    expect(licenceExpiry("2028-01-01", now).toISOString()).toBe("2027-03-17T06:00:00.000Z");
    expect(licenceExpiry("2027-03-12", now).toISOString()).toBe("2027-03-12T18:29:59.999Z");
  });
});
