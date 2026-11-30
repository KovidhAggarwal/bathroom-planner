import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDb, writeSeed } from "@bp/db";
import { buildServer } from "./server";

describe("api", () => {
  it("lists products without prices and serves model files", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "bp-api-"));
    mkdirSync(join(dataDir, "models"));
    mkdirSync(join(dataDir, "photos"));
    writeFileSync(join(dataDir, "models", "cera-a1.glb"), "glTF-test");

    const { db, close } = openDb(":memory:");
    writeSeed(db, [
      {
        product: {
          id: "cera-a1",
          brand: "Cera",
          code: "A1",
          name: "Test WC",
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
          setOf: null,
          photo: null,
          notes: "",
          status: "verified",
        },
        model: {
          productId: "cera-a1",
          file: "cera-a1.glb",
          bboxMm: { min: [0, 0, 0], max: [1, 1, 1] },
          triangles: 1,
          fileBytes: 9,
          madeBy: null,
          checkedAt: null,
          checkedBy: null,
        },
        shop: {
          productId: "cera-a1",
          mrp: 9000,
          sellPrice: 7200,
          stock: null,
          hidden: false,
          shopNotes: "",
        },
      },
    ]);
    const app = await buildServer({ db, dataDir });

    const res = await app.inject("/api/products");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(1);
    expect(res.body).not.toMatch(/9000|7200|price/i);

    const glb = await app.inject("/models/cera-a1.glb");
    expect(glb.statusCode).toBe(200);
    expect(glb.body).toBe("glTF-test");

    await app.close();
    close();
  });
});
