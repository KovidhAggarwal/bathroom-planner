import { describe, expect, it } from "vitest";
import { itemElevation, wallBehind, type PhotoMeasure, type WallSide } from "@bp/planner-core";
import { applyH, solveH, type Mat3 } from "./homography";
import { measureWall, planAlong, planFromPhotos } from "./wall";

/**
 * A fake close-up photo of one wall: wall coords (u = mm from the wall's left end, height mm
 * above the floor) → photo pixels, seen at an angle (perspective).
 */
function camera(width: number): Mat3 {
  return solveH(
    [
      [0, 0],
      [width, 0],
      [width, 2700],
      [0, 2700],
    ],
    [
      [80, 1150], // bottom-left of the wall (floor level)
      [1520, 1080], // bottom-right
      [1480, 60], // top-right
      [130, 20], // top-left
    ],
  )!;
}

function wallPhoto(wall: WallSide, width: number, marks: PhotoMeasure["marks"] = {}): PhotoMeasure {
  const G = camera(width);
  const px = (u: number, h: number): [number, number] => {
    const r = applyH(G, [u, h]);
    return [r[0], r[1]];
  };
  const P = (pts: [number, number][]) => pts.map(([u, h]) => px(u, h));
  return {
    mode: "wall",
    wall,
    // a 2 x 1 block of 300 x 600 wall tiles: u 300..900, height 600..1200
    tile: { w: 300, h: 600 },
    nx: 2,
    ny: 1,
    calib: P([
      [300, 1200],
      [900, 1200],
      [900, 600],
      [300, 600],
    ]),
    wallEnds: P([
      [0, 0],
      [width, 0],
    ]),
    corners: [],
    nearVisible: false,
    lengthMm: 2400,
    marks: Object.fromEntries(
      Object.entries(marks).map(([k, v]) => [k, P(v as [number, number][])]),
    ) as PhotoMeasure["marks"],
  };
}

describe("measureWall", () => {
  const m = wallPhoto("top", 1800, {
    basin: [[900, 830]],
    window: [
      [1100, 1500],
      [1600, 2100],
    ],
    wc: [[400, 0]],
  });
  const r = measureWall(m)!;
  it("measures the wall width from the wall tiles", () => {
    expect(r.width).toBeCloseTo(1800, 0);
  });
  it("measures positions along the wall and heights above the floor", () => {
    expect(r.basin!.along).toBeCloseTo(900, 0);
    expect(r.basin!.rim).toBeCloseTo(830, 0);
    expect(r.window!.sill).toBeCloseTo(1500, 0);
    expect(r.window!.top).toBeCloseTo(2100, 0);
    expect(r.wc!.along).toBeCloseTo(400, 0);
  });
  it("waits for the tiles, the wall ends and the wall choice", () => {
    expect(measureWall({ ...m, wallEnds: [] })).toBeNull();
    expect(measureWall({ ...m, calib: m.calib.slice(0, 3) })).toBeNull();
    expect(measureWall({ ...m, wall: undefined })).toBeNull();
    expect(measureWall({ ...m, mode: "floor" })).toBeNull();
  });
});

describe("planAlong", () => {
  it("mirrors the walls you face from the other side", () => {
    expect(planAlong("top", 400, 1800)).toBe(400);
    expect(planAlong("right", 400, 2400)).toBe(400);
    expect(planAlong("bottom", 400, 1800)).toBe(1400);
    expect(planAlong("left", 400, 2400)).toBe(2000);
  });
});

describe("planFromPhotos", () => {
  let n = 0;
  const id = (k: string) => `${k}-${++n}`;

  it("one wall photo + a typed length makes a plan", () => {
    const plan = planFromPhotos(
      {
        measures: [
          wallPhoto("top", 1800, {
            basin: [[900, 830]],
            wc: [[400, 0]],
            window: [
              [1100, 1500],
              [1600, 2100],
            ],
          }),
        ],
        fallback: { width: 2000, length: 2400 },
      },
      id,
    )!;
    expect(plan.room).toMatchObject({ width: 1800, length: 2400 });
    const basin = plan.items.find((i) => i.kind === "product" && i.category === "basin")!;
    const wc = plan.items.find((i) => i.kind === "product" && i.category === "wc")!;
    expect(wallBehind(plan.room, basin)).toBe("top");
    expect(Math.round(basin.x)).toBe(900);
    expect(itemElevation(basin)).toBe(650); // rim 830 - stand-in height 180
    expect(Math.round(wc.x)).toBe(400);
    const win = plan.openings.find((o) => o.type === "window")!;
    expect(win).toMatchObject({ wall: "top" });
    expect(Math.round(win.pos)).toBe(1350);
    expect(Math.round(win.sill)).toBe(1500);
    expect(Math.round(win.height)).toBe(600);
    expect(plan.soil).toMatchObject({ wall: "top" });
    expect(Math.round(plan.soil!.pos)).toBe(400); // behind the WC
  });

  it("two wall photos give both room sizes, and the near wall is mirrored", () => {
    const plan = planFromPhotos(
      {
        measures: [
          wallPhoto("top", 1800),
          wallPhoto("right", 2400, {
            door: [
              [1500, 0],
              [2250, 2100],
            ],
          }),
          wallPhoto("bottom", 1800, { wc: [[400, 0]] }),
        ],
        fallback: { width: 3000, length: 3000 },
      },
      id,
    )!;
    expect(plan.room).toMatchObject({ width: 1800, length: 2400 });
    const door = plan.openings.find((o) => o.type === "door")!;
    expect(door).toMatchObject({ wall: "right" });
    expect(Math.abs(door.pos - 1875)).toBeLessThanOrEqual(5); // doors snap to a 10 mm grid
    expect(Math.round(door.width)).toBe(750);
    expect(Math.round(door.height)).toBe(2100);
    const wc = plan.items.find((i) => i.kind === "product" && i.category === "wc")!;
    expect(wallBehind(plan.room, wc)).toBe("bottom");
    expect(Math.round(wc.x)).toBe(1400); // seen from inside, the near wall's left is the plan's right
  });

  it("nothing measured yet = no plan", () => {
    expect(
      planFromPhotos({ measures: [], fallback: { width: 1800, length: 2400 } }, id),
    ).toBeNull();
  });
});
