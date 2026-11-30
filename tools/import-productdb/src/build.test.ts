import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildAll, buildProduct, type StatusRow } from "./build";
import { parseCsv } from "./csv";
import { FIXES } from "./fixes";

const HEAD =
  "brand,code,name,category,width_mm,height_mm,depth_mm,size_source,web_size_mm,model_file,origin,made_by,test,checked_by_claude,status,notes";
const CSV = `${HEAD}
Cera,S1060101,Calibre P Trap (two-piece WC),wc,365,760,645,drawing S1020102.pdf,"365x770x660 (W x H x D)",models/cera-s1060101.glb,floor centre,ChatGPT,test-01,2026-11-30,verified,"Rim 400, outlet ""centre"" 180."
Cera,F2013251,Fountain sink cock,faucet,60,225,168,drawing F2013251.pdf,,models/cera-f2013251.glb,wall bottom-centre of back,ChatGPT,b2,2026-11-30,verified,Wall-mounted
Cera,F2008461,Crayon basin mixer,faucet,185,166,146,drawing F2008461.pdf,,models/cera-f2008461.glb,deck: counter surface at base centre,ChatGPT,t2,2026-11-30,verified,
Parryware,WPC887346,Pedestal,basin,200,545,200,drawing (parryware 2D PDF),,models/parryware-wpc887346.glb,floor centre,ChatGPT,p1,2026-12-01,verified,PEDESTAL ONLY
Parryware,WPX1,On hold thing,basin,1,1,1,drawing,,models/parryware-wpx1.glb,floor centre,ChatGPT,p1,2026-12-01,hold,
`;

const catalogue = [
  {
    code: "S1060101",
    series: "Calibre",
    style: "twopiece",
    finish: "Snow White",
    mount: "floor",
    photo: "photos/cera-s1060101.jpg",
    price: 9000,
    sellPrice: 7200,
  },
  {
    code: "F2013251",
    series: "Fountain",
    style: "deck",
    finish: "Chrome",
    mount: "deck",
    photo: "photos/cera-f2013251.jpg",
    price: 1500,
  },
];

describe("parseCsv", () => {
  it("reads quoted fields with commas and escaped quotes", () => {
    const rows = parseCsv(CSV);
    expect(rows).toHaveLength(5);
    expect(rows[0]!.notes).toBe('Rim 400, outlet "centre" 180.');
    expect(rows[0]!.web_size_mm).toBe("365x770x660 (W x H x D)");
  });
});

describe("buildProduct", () => {
  const rows = parseCsv(CSV);
  it("takes size and category from status.csv, series and photo from the catalogue", () => {
    const b = buildProduct(rows[0]!, catalogue[0]);
    expect(b.product.id).toBe("cera-s1060101");
    expect(b.product.sizeMm).toEqual({ w: 365, h: 760, d: 645 });
    expect(b.product.series).toBe("Calibre");
    expect(b.product.photo).toBe("cera-s1060101.jpg");
    expect(b.product.originRule).toBe("floor-centre");
    expect(b.product.setOf).toEqual(["S1020102"]);
    expect(b.modelFile).toBe("cera-s1060101.glb");
  });
  it("keeps prices only in the shop record", () => {
    const b = buildProduct(rows[0]!, catalogue[0]);
    expect(b.shop).toMatchObject({ mrp: 9000, sellPrice: 7200, hidden: false });
    expect(JSON.stringify(b.product)).not.toMatch(/9000|7200|price/i);
  });
  it("fixes a wall tap the catalogue called deck", () => {
    const b = buildProduct(rows[1]!, catalogue[1]);
    expect(b.product.mount).toBe("wall");
    expect(b.product.style).toBe("wallmount");
    expect(b.fixApplied).toMatch(/Wall-mounted/);
  });
  it("normalises the odd origin spelling", () => {
    expect(buildProduct(rows[2]!, undefined).product.originRule).toBe("deck-base-centre");
  });
  it("marks pedestal-only products", () => {
    const b = buildProduct(rows[3]!, undefined);
    expect(b.product.part).toBe("pedestal");
    expect(b.product.category).toBe("basin");
    expect(b.shop.mrp).toBeNull();
  });
  it("refuses a row with a missing size", () => {
    const bad: StatusRow = { ...rows[0]!, width_mm: "" };
    expect(() => buildProduct(bad, undefined)).toThrow(/width_mm/);
  });
});

describe("buildAll", () => {
  it("keeps only verified rows and lists fixes it could not use", () => {
    const r = buildAll(parseCsv(CSV), catalogue);
    expect(r.built.map((b) => b.product.code)).toEqual([
      "S1060101",
      "F2013251",
      "F2008461",
      "WPC887346",
    ]);
    expect(r.noCatalogue).toEqual(["F2008461", "WPC887346"]);
    expect(r.unusedFixes).toContain("S1062133");
    expect(r.unusedFixes).not.toContain("F2013251");
  });
});

// Runs against the real product database when it is on this PC (skipped in CI).
const SOURCE = resolve(process.env.BP_SOURCE ?? join(__dirname, "../../../../BathroomShop"));
const STATUS = join(SOURCE, "product-db", "status.csv");
describe.skipIf(!existsSync(STATUS))("real product-db", () => {
  const rows = parseCsv(readFileSync(STATUS, "utf8"));
  const catalogue = JSON.parse(
    readFileSync(join(SOURCE, "catalogue", "catalogue.json"), "utf8"),
  ).products;
  const { built, unusedFixes } = buildAll(rows, catalogue);
  const byCode = new Map(built.map((b) => [b.product.code, b.product]));

  it("imports exactly the 187 verified products", () => {
    expect(built).toHaveLength(187);
    expect(built.filter((b) => b.product.brand === "Cera")).toHaveLength(87);
    expect(built.filter((b) => b.product.brand === "Parryware")).toHaveLength(100);
  });
  it("uses every fix", () => expect(unusedFixes).toEqual([]));
  it("applies the handoff 1.4 fixes", () => {
    for (const c of ["F2013251", "F1099501", "WPT5035A1", "WPT2335A1", "WPG2721A1", "WPG2735A1"])
      expect(byCode.get(c)?.mount, c).toBe("wall");
    for (const c of ["WPC887346", "WPC899146", "WPC03711C"])
      expect(byCode.get(c)?.part, c).toBe("pedestal");
    expect(byCode.get("WPC03231C")?.part).toBe("half-pedestal");
    expect(byCode.get("WPC898F46")?.pedestal).toBe("full");
    expect(byCode.get("WPC894346")?.pedestal).toBe("full");
    expect(byCode.get("S2010104")).toMatchObject({ pedestal: "half", mount: "wall" });
    expect(byCode.get("S1062133")?.mount).toBe("wall");
    expect(byCode.get("S1013223MB")?.finish).toMatch(/matt black/i);
    expect(byCode.get("S2020180FG")?.finish).toMatch(/gold/i);
  });
  it("every fix code is a real verified product", () => {
    for (const c of Object.keys(FIXES)) expect(byCode.has(c), c).toBe(true);
  });
});
