import { describe, expect, it } from "vitest";
import { ORIGIN_RULES, defaultMountFor, parseCsvOrigin } from "./origin";

describe("parseCsvOrigin", () => {
  it("maps every status.csv spelling", () => {
    expect(parseCsvOrigin("floor centre")).toBe("floor-centre");
    expect(parseCsvOrigin("deck: counter surface at base centre")).toBe("deck-base-centre");
    expect(parseCsvOrigin("spray face centre (face down)")).toBe("spray-face-centre-down");
    expect(parseCsvOrigin("Counter: Y=0 at rim top")).toBe("counter-rim-top");
    expect(parseCsvOrigin("  wall  bottom-centre of back ")).toBe("wall-back-bottom-centre");
  });
  it("refuses unknown text instead of guessing", () => {
    expect(() => parseCsvOrigin("somewhere")).toThrow(/Unknown origin/);
  });
});

describe("defaultMountFor", () => {
  it("gives a mount for every rule", () => {
    for (const r of ORIGIN_RULES) expect(defaultMountFor(r)).toBeTypeOf("string");
    expect(defaultMountFor("counter-top")).toBe("counter");
    expect(defaultMountFor("floor-centre")).toBe("floor");
  });
});
