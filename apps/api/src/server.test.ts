import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDb, writeSeed } from "@bp/db";
import { newProject } from "@bp/planner-core";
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

  it("saves, lists, reads and deletes designs, and refuses bad ones", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "bp-api-"));
    mkdirSync(join(dataDir, "models"));
    mkdirSync(join(dataDir, "photos"));
    const { db, close } = openDb(":memory:");
    const app = await buildServer({ db, dataDir });

    const p = newProject("p1", "Sharma bathroom");
    const put = await app.inject({ method: "PUT", url: "/api/projects/p1", payload: p });
    expect(put.statusCode).toBe(200);
    const saved = put.json();
    expect((await app.inject("/api/projects")).json()).toEqual([
      { id: "p1", name: "Sharma bathroom", customer: "", updatedAt: saved.updatedAt },
    ]);
    expect((await app.inject("/api/projects/p1")).json()).toEqual(saved);

    // two windows: A saves on top of `saved`, then B (also based on `saved`) gets 409 + A's version
    const a = await app.inject({
      method: "PUT",
      url: "/api/projects/p1",
      headers: { "if-match": saved.updatedAt },
      payload: { ...saved, customer: "A" },
    });
    expect(a.statusCode).toBe(200);
    const b = await app.inject({
      method: "PUT",
      url: "/api/projects/p1",
      headers: { "if-match": saved.updatedAt },
      payload: { ...saved, customer: "B" },
    });
    expect(b.statusCode).toBe(409);
    expect(b.json().current.customer).toBe("A");

    const bad = await app.inject({
      method: "PUT",
      url: "/api/projects/p1",
      payload: { ...p, plan: { ...p.plan, room: { ...p.plan.room, width: 5 } } },
    });
    expect(bad.statusCode).toBe(400);
    const mismatch = await app.inject({ method: "PUT", url: "/api/projects/zz", payload: p });
    expect(mismatch.statusCode).toBe(400);

    expect((await app.inject({ method: "DELETE", url: "/api/projects/p1" })).statusCode).toBe(200);
    expect((await app.inject("/api/projects/p1")).statusCode).toBe(404);
    await app.close();
    close();
  });

  it("stores a design's photos on this PC, serves them, and refuses bad names", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "bp-api-"));
    mkdirSync(join(dataDir, "models"));
    mkdirSync(join(dataDir, "photos"));
    const { db, close } = openDb(":memory:");
    const app = await buildServer({ db, dataDir });
    await app.inject({ method: "PUT", url: "/api/projects/p1", payload: newProject("p1", "x") });

    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const up = await app.inject({
      method: "POST",
      url: "/api/projects/p1/photos",
      headers: { "content-type": "image/jpeg" },
      payload: jpg,
    });
    expect(up.statusCode).toBe(200);
    const { file } = up.json();
    expect(file).toMatch(/^[a-f0-9-]+\.jpg$/);
    const got = await app.inject(`/project-photos/p1/${file}`);
    expect(got.statusCode).toBe(200);
    expect(got.rawPayload.equals(jpg)).toBe(true);

    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/projects/nope/photos",
          headers: { "content-type": "image/jpeg" },
          payload: jpg,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/projects/p1/photos",
          headers: { "content-type": "text/plain" },
          payload: "hi",
        })
      ).statusCode,
    ).not.toBe(200);
    expect(
      (await app.inject({ method: "DELETE", url: "/api/projects/p1/photos/..%2F..%2Fx.jpg" }))
        .statusCode,
    ).toBe(400);

    expect(
      (await app.inject({ method: "DELETE", url: `/api/projects/p1/photos/${file}` })).statusCode,
    ).toBe(200);
    expect((await app.inject(`/project-photos/p1/${file}`)).statusCode).toBe(404);
    await app.close();
    close();
  });
});
