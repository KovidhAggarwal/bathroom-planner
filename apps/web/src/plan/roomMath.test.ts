import { describe, expect, it } from "vitest";
import type { PublicProduct } from "@bp/catalog-schema";
import { samplePlan, type PlacedItem } from "@bp/planner-core";
import { hitFloor, hitWalls, modelPlacement, wallFaces, wallPieces, yRotation } from "./roomMath";

const plan = samplePlan(); // 1800 x 2400 x 2700, door bottom 925..1675 (2100 high), window top 1000..1600 sill 1500

describe("wallPieces", () => {
  it("leaves a door gap with a lintel above it", () => {
    const pieces = wallPieces(plan, "bottom");
    // left of door, lintel over door, right of door
    expect(pieces).toHaveLength(3);
    const lintel = pieces.find((p) => Math.abs(p.c[0] - 1.3) < 1e-9)!;
    expect(lintel.s[0]).toBeCloseTo(0.75);
    expect(lintel.c[1]).toBeCloseTo((2.1 + 2.7) / 2);
  });
  it("leaves a window gap with wall below and above", () => {
    const pieces = wallPieces(plan, "top").filter((p) => Math.abs(p.c[0] - 1.3) < 1e-9);
    expect(pieces.map((p) => +p.s[1].toFixed(3)).sort()).toEqual([0.6, 1.5]);
  });
  it("a wall with no openings is one piece", () => {
    expect(wallPieces(plan, "left")).toHaveLength(1);
  });
});

describe("wallFaces", () => {
  it("fades only the walls the camera is outside of", () => {
    expect(wallFaces(plan, "bottom", 0.9, 4)).toBe(true);
    expect(wallFaces(plan, "top", 0.9, 4)).toBe(false);
    expect(wallFaces(plan, "left", -1, 1)).toBe(true);
  });
});

describe("modelPlacement", () => {
  const product = {
    model: { bboxMm: { min: [-200, 0, 0], max: [200, 400, 600] } },
  } as unknown as PublicProduct; // wall item (GLB standard): back at z=0, front +Z, 600 deep
  const mk = (rot: 0 | 90 | 180 | 270): PlacedItem => ({
    id: "a",
    kind: "product",
    productId: "p",
    code: "C",
    name: "N",
    category: "basin",
    mount: "wall",
    originRule: "wall-back-bottom-centre",
    h: 400,
    elevation: 500,
    x: 1000,
    y: 300,
    w: 400,
    d: 600,
    rot,
  });
  it("puts the footprint centre on the item's centre for every rotation", () => {
    // footprint centre in model space is (0, +0.3); after placement it must land at (1.0, 0.3)
    for (const rot of [0, 90, 180, 270] as const) {
      const { position, rotationY } = modelPlacement(mk(rot), product);
      const c = Math.cos(rotationY);
      const s = Math.sin(rotationY);
      const wx = position[0] + (0 * c + 0.3 * s);
      const wz = position[2] + (-0 * s + 0.3 * c);
      expect(wx).toBeCloseTo(1.0);
      expect(wz).toBeCloseTo(0.3);
      expect(position[1]).toBeCloseTo(0.5);
    }
  });
  it("rot 0 puts the back toward the top wall", () => {
    const { position } = modelPlacement(mk(0), product);
    expect(position[2]).toBeCloseTo(0); // origin = back face, right on the top wall
    expect(yRotation(90)).toBeCloseTo(-Math.PI / 2);
  });
});

describe("pointer hits", () => {
  it("hits the far wall from a camera outside the near wall", () => {
    // camera beyond the bottom wall, looking toward the top wall
    const h = hitWalls(plan, [0.9, 1.5, 5], [0, 0, -1]);
    expect(h).toMatchObject({ wall: "top" });
    expect(h!.along).toBeCloseTo(900);
    expect(h!.height).toBeCloseTo(1500);
  });
  it("hits a side wall", () => {
    const h = hitWalls(plan, [0.9, 1.2, 1.2], [1, 0, 0]);
    expect(h).toMatchObject({ wall: "right" });
    expect(h!.along).toBeCloseTo(1200);
  });
  it("hits the floor plane", () => {
    const p = hitFloor([1, 2, 1], [0, -1, 0.5], 0)!;
    expect(p[0]).toBeCloseTo(1000);
    expect(p[1]).toBeCloseTo(2000);
  });
});
