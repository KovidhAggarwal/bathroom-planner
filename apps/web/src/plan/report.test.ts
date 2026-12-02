import { describe, expect, it } from "vitest";
import type { PublicProduct } from "@bp/catalog-schema";
import type { Plan, ProductItem } from "@bp/planner-core";
import { useUnits } from "../units";
import { reportFileName, reportRows } from "./report";

const wc = {
  id: "cera-s1",
  brand: "Cera",
  code: "S1",
  name: "Test WC",
  category: "wc",
  sizeMm: { w: 360, h: 750, d: 690 },
} as PublicProduct;
const towel = {
  id: "cera-f1",
  brand: "Cera",
  code: "F1",
  name: "Towel rail",
  category: "accessory",
  sizeMm: { w: 600, h: 100, d: 200 },
} as PublicProduct;

const item = (id: string, p: PublicProduct, over: Partial<ProductItem> = {}): ProductItem => ({
  id,
  kind: "product",
  productId: p.id,
  code: p.code,
  name: p.name,
  category: p.category,
  mount: p.category === "wc" ? "floor" : "wall",
  originRule: p.category === "wc" ? "floor-centre" : "wall-back-bottom-centre",
  x: 500,
  y: 500,
  rot: 0,
  w: p.sizeMm.w,
  d: p.sizeMm.d,
  h: p.sizeMm.h,
  elevation: null,
  ...over,
});

const plan = (items: ProductItem[]): Plan => ({
  room: { width: 2000, length: 2500, height: 2700, wallThickness: 115 },
  openings: [],
  soil: null,
  drain: null,
  items,
  partitions: [],
  groups: [],
});

describe("PDF report rows", () => {
  const products = new Map([wc, towel].map((p) => [p.id, p]));

  it("counts the same product at the same height once, WC first", () => {
    const p = plan([
      item("a", towel, { elevation: 800 }),
      item("b", towel, { elevation: 800 }),
      item("c", wc),
    ]);
    const rows = reportRows(p, products);
    expect(rows.map((r) => [r.code, r.qty])).toEqual([
      ["S1", 1],
      ["F1", 2],
    ]);
    expect(rows[0]!.height).toBe("On the floor");
    expect(rows[1]!.height).toBe("2' 7½\" from floor");
    expect(rows[0]!.size).toBe('14" × 27" × 29½"');
    useUnits.setState({ units: "mm" });
    const mm = reportRows(p, products);
    useUnits.setState({ units: "ftin" });
    expect(mm[1]!.height).toBe("800 mm from floor");
    expect(mm[0]!.size).toBe("360 × 690 × 750 mm");
  });

  it("lists a stand-in from a photo as still to be chosen", () => {
    const rows = reportRows(plan([item("a", wc, { placeholder: true })]), products);
    expect(rows[0]).toMatchObject({ toChoose: true, code: "", name: "WC: still to be chosen" });
  });

  it("makes a safe file name", () => {
    expect(reportFileName('Sharma / "new" flat')).toBe("Sharma new flat - bathroom design.pdf");
  });
});
