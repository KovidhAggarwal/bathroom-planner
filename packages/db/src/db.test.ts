import { describe, expect, it } from "vitest";
import type { Model3D, Product, ShopProduct } from "@bp/catalog-schema";
import { listPublicProducts, openDb, schema, writeSeed } from "./index";

function row(id: string, code: string, hidden = false) {
  const product: Product = {
    id,
    brand: "Cera",
    code,
    name: `Test ${code}`,
    series: null,
    category: "wc",
    style: null,
    finish: null,
    sizeMm: { w: 365, h: 760, d: 645 },
    sizeSource: "drawing",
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
  const model: Model3D = {
    productId: id,
    file: `${id}.glb`,
    bboxMm: { min: [-182.5, 0, -322.5], max: [182.5, 760, 322.5] },
    triangles: 1000,
    fileBytes: 12345,
    madeBy: null,
    checkedAt: null,
    checkedBy: null,
  };
  const shop: ShopProduct = {
    productId: id,
    mrp: 9000,
    sellPrice: 7200,
    stock: null,
    hidden,
    shopNotes: "",
  };
  return { product, model, shop };
}

describe("db", () => {
  it("writes a seed and reads it back without prices or hidden items", () => {
    const { db, close } = openDb(":memory:");
    writeSeed(db, [row("cera-a1", "A1"), row("cera-b2", "B2", true)]);
    const list = listPublicProducts(db);
    expect(list).toHaveLength(1);
    expect(list[0]!.sizeMm).toEqual({ w: 365, h: 760, d: 645 });
    expect(list[0]!.setOf).toEqual(["S1020102"]);
    expect(list[0]!.model.bboxMm.max[1]).toBe(760);
    expect(JSON.stringify(list)).not.toMatch(/9000|7200|price/i);
    expect(db.select().from(schema.shopProducts).all()).toHaveLength(2);
    close();
  });
  it("replaces the old seed on re-import", () => {
    const { db, close } = openDb(":memory:");
    writeSeed(db, [row("cera-a1", "A1")]);
    writeSeed(db, [row("cera-c3", "C3")]);
    expect(listPublicProducts(db).map((p) => p.code)).toEqual(["C3"]);
    close();
  });
});

describe("refreshCatalogFrom", () => {
  it("updates products from the shipped seed, keeps designs and shop rows", async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { refreshCatalogFrom, saveProject } = await import("./index");
    const { newProject } = await import("@bp/planner-core");
    const seedFile = join(mkdtempSync(join(tmpdir(), "bp-seed-")), "seed.sqlite");
    const seed = openDb(seedFile);
    writeSeed(seed.db, [row("cera-a", "A"), row("cera-b", "B")]);
    seed.close();

    const { db, close } = openDb(":memory:");
    writeSeed(db, [row("cera-a", "A"), row("cera-old", "OLD")]);
    db.update(schema.shopProducts).set({ sellPrice: 1234 }).run();
    saveProject(db, newProject("p1", "Design"));

    expect(refreshCatalogFrom(db, seedFile)).toBe(2);
    expect(
      listPublicProducts(db)
        .map((p) => p.id)
        .sort(),
    ).toEqual(["cera-a", "cera-b"]);
    const prices = db.select().from(schema.shopProducts).all();
    expect(prices.find((s) => s.productId === "cera-a")!.sellPrice).toBe(1234); // kept
    expect(prices.find((s) => s.productId === "cera-old")).toBeUndefined();
    expect(db.select().from(schema.projects).all()).toHaveLength(1);
    close();
  });
});
