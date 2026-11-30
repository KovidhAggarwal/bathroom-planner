import { describe, expect, it } from "vitest";
import type { PublicProduct } from "@bp/catalog-schema";
import { NO_FILTERS, applyFilters, toggle } from "./filters";
import { boxM, layoutSideBySide } from "./layout";

function p(code: string, over: Partial<PublicProduct> = {}): PublicProduct {
  return {
    id: `cera-${code.toLowerCase()}`,
    brand: "Cera",
    code,
    name: `Item ${code}`,
    series: "Calibre",
    category: "wc",
    style: null,
    finish: "Snow White",
    sizeMm: { w: 400, h: 700, d: 600 },
    sizeSource: "drawing",
    webSize: null,
    originRule: "floor-centre",
    mount: "floor",
    installHeightMm: null,
    part: "main",
    pedestal: "none",
    setOf: null,
    photo: null,
    notes: "",
    status: "verified",
    model: {
      file: "x.glb",
      bboxMm: { min: [-200, 0, -300], max: [200, 700, 300] },
      triangles: 1,
      fileBytes: 1,
      madeBy: null,
      checkedAt: null,
      checkedBy: null,
    },
    ...over,
  };
}

const list = [
  p("A1"),
  p("B2", { brand: "Parryware", category: "basin", mount: "wall", name: "Luco basin" }),
  p("C3", { category: "faucet", mount: "deck", finish: "Chrome" }),
];

describe("applyFilters", () => {
  it("returns everything with no filters", () => {
    expect(applyFilters(list, NO_FILTERS)).toHaveLength(3);
  });
  it("filters by brand, category and mount together", () => {
    expect(applyFilters(list, { ...NO_FILTERS, brands: ["Cera"] }).map((x) => x.code)).toEqual([
      "A1",
      "C3",
    ]);
    expect(
      applyFilters(list, { ...NO_FILTERS, categories: ["basin", "faucet"], mount: "deck" }).map(
        (x) => x.code,
      ),
    ).toEqual(["C3"]);
  });
  it("matches every search word against name, code, series and finish", () => {
    expect(applyFilters(list, { ...NO_FILTERS, text: "luco" }).map((x) => x.code)).toEqual(["B2"]);
    expect(
      applyFilters(list, { ...NO_FILTERS, text: "calibre chrome" }).map((x) => x.code),
    ).toEqual(["C3"]);
    expect(applyFilters(list, { ...NO_FILTERS, text: "c3" })).toHaveLength(1);
  });
  it("toggle adds and removes", () => {
    expect(toggle(["a"], "b")).toEqual(["a", "b"]);
    expect(toggle(["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("layoutSideBySide", () => {
  it("stands everything on the floor without overlaps and centres the group", () => {
    const items = Array.from({ length: 10 }, (_, i) => p(`W${i}`));
    const placed = layoutSideBySide(items);
    expect(placed).toHaveLength(10);
    for (const a of placed) expect(a.y + boxM(a.product).min[1]).toBeCloseTo(0);
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++) {
        const A = placed[i]!,
          B = placed[j]!;
        const sepX = Math.abs(A.x - B.x) >= 0.4 - 1e-9;
        const sepZ = Math.abs(A.z - B.z) >= 0.6 - 1e-9;
        expect(sepX || sepZ).toBe(true);
      }
    const xs = placed.map((a) => a.x);
    expect(Math.min(...xs) - 0.2 + (Math.max(...xs) + 0.2)).toBeCloseTo(0);
  });
  it("handles an empty list", () => {
    expect(layoutSideBySide([])).toEqual([]);
  });
});
