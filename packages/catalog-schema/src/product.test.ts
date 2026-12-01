import { describe, expect, it } from "vitest";
import { Product, PublicProduct, ShopProduct } from "./product";

const good = {
  id: "cera-s1060101",
  brand: "Cera",
  code: "S1060101",
  name: "Calibre P Trap",
  series: "Calibre",
  category: "wc",
  style: "twopiece",
  finish: "Snow White",
  sizeMm: { w: 365, h: 760, d: 645 },
  sizeSource: "drawing S1020102.pdf",
  webSize: null,
  originRule: "floor-centre",
  mount: "floor",
  installHeightMm: null,
  part: "main",
  pedestal: "none",
  setOf: ["S1020102"],
  photo: null,
  notes: "",
  status: "verified",
};

describe("Product", () => {
  it("accepts a good product", () => {
    expect(Product.parse(good).code).toBe("S1060101");
  });
  it("accepts Jaquar ids, whose codes contain dashes, and refuses bad ids", () => {
    const j = { ...good, id: "jaquar-ars-wht-39751p180ufsmz", brand: "Jaquar" };
    expect(Product.parse(j).id).toBe("jaquar-ars-wht-39751p180ufsmz");
    for (const id of ["jaquar-", "jaquar--ars", "Jaquar-ars", "jaquar-ars-", "cera s1"])
      expect(Product.safeParse({ ...good, id }).success).toBe(false);
  });
  it("rejects zero sizes", () => {
    expect(Product.safeParse({ ...good, sizeMm: { w: 0, h: 1, d: 1 } }).success).toBe(false);
  });
  it("rejects an origin rule that is not in the enum", () => {
    expect(Product.safeParse({ ...good, originRule: "floor centre" }).success).toBe(false);
  });
  it("has no price fields, and strips any that sneak in", () => {
    const parsed = Product.parse({ ...good, sellPrice: 999 });
    expect("sellPrice" in parsed).toBe(false);
    expect(Object.keys(PublicProduct.shape)).not.toContain("sellPrice");
  });
});

describe("ShopProduct", () => {
  it("allows unknown prices", () => {
    const s = ShopProduct.parse({
      productId: "x",
      mrp: null,
      sellPrice: null,
      stock: null,
      hidden: false,
      shopNotes: "",
    });
    expect(s.sellPrice).toBeNull();
  });
});
