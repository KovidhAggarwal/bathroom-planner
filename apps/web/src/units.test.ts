import { describe, expect, it } from "vitest";
import {
  formatInches,
  formatLength,
  formatSize,
  fromFeetInches,
  lengthsInText,
  toFeetInches,
} from "./units";

describe("feet and inches", () => {
  it("shows lengths the way shops say them", () => {
    expect(formatLength(1700, "ftin")).toBe("5′ 7″");
    expect(formatLength(1715, "ftin")).toBe("5′ 7½″");
    expect(formatLength(2438.4, "ftin")).toBe("8′");
    expect(formatLength(240, "ftin")).toBe("9½″");
    expect(formatLength(10, "ftin")).toBe("½″");
    expect(formatLength(1700, "mm")).toBe("1700 mm");
  });

  it("product sizes in inches", () => {
    expect(formatInches(450, "ftin")).toBe("17½″");
    expect(formatSize([450, 800, 550], "ftin")).toBe("17½″ × 31½″ × 21½″");
    expect(formatSize([450, 800], "mm")).toBe("450 × 800 mm");
  });

  it("goes both ways", () => {
    expect(toFeetInches(1715)).toEqual({ ft: 5, inch: 7.5 });
    expect(toFeetInches(fromFeetInches(7, 11.5))).toEqual({ ft: 7, inch: 11.5 });
    expect(Math.round(fromFeetInches(5, 7))).toBe(1702);
  });

  it("changes mm inside the planner's messages", () => {
    expect(lengthsInText("Less than 600 mm of free floor.", "ftin")).toBe(
      "Less than 1′ 11½″ of free floor.",
    );
    expect(lengthsInText("Less than 600 mm of free floor.", "mm")).toBe(
      "Less than 600 mm of free floor.",
    );
  });
});
