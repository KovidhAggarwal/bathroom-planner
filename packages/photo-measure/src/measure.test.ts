import { describe, expect, it } from "vitest";
import { bbox, runChecks, wallBehind, type PhotoMeasure } from "@bp/planner-core";
import { applyH, inv3, solveH, type Mat3, type Pt } from "./homography";
import { measurePhoto, planFromPhoto, solveFloor } from "./measure";

/**
 * A fake camera: a perspective homography from floor mm (room frame: far-left corner = 0,0,
 * x to the right, y towards the camera) to photo pixels. Taps are made by projecting known points.
 */
const W = 1800;
const L = 2400;
// floor corners -> where they appear in a 3000x4000 photo taken from the door, looking at the far wall
const CAM: Mat3 = solveH(
  [
    [0, 0],
    [W, 0],
    [W, L],
    [0, L],
  ],
  [
    [900, 1500], // far-left (small, high up)
    [2100, 1500], // far-right
    [3200, 3900], // near-right (big, low)
    [-200, 3900], // near-left
  ],
)!;
const px = (x: number, y: number): [number, number] => {
  const r = applyH(CAM, [x, y]);
  return [r[0], r[1]];
};
const IMG = { width: 3000, height: 4000 };

function measure(over: Partial<PhotoMeasure> = {}): PhotoMeasure {
  return {
    mode: "floor",
    wallEnds: [],
    tile: { w: 600, h: 600 },
    nx: 2,
    ny: 2,
    // a 2x2 block of 600 tiles starting 300 mm from the left, 600 from the far wall
    calib: [px(300, 600), px(1500, 600), px(1500, 1800), px(300, 1800)],
    corners: [px(0, 0), px(W, 0), px(W, L), px(0, L)],
    nearVisible: true,
    lengthMm: 2400,
    marks: {
      wc: [px(1600, 1500)], // near the right wall
      basin: [px(900, 150)], // on the far wall
      shower: [px(20, 20), px(880, 900)], // far-left corner
      door: [px(950, L - 5), px(1700, L - 5)], // on the near wall
      drain: [px(450, 450)],
    },
    ...over,
  };
}

describe("homography", () => {
  it("solve + apply + inverse round-trips", () => {
    const Hi = inv3(CAM)!;
    const p: Pt = [1234, 567];
    const q = applyH(CAM, p);
    const back = applyH(Hi, [q[0], q[1]]);
    expect(back[0]).toBeCloseTo(1234, 6);
    expect(back[1]).toBeCloseTo(567, 6);
  });
  it("gives null for a degenerate (collinear) set of taps", () => {
    expect(
      solveH(
        [
          [0, 0],
          [1, 1],
          [2, 2],
          [3, 3],
        ],
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
      ),
    ).toBeNull();
  });
});

describe("measurePhoto", () => {
  it("recovers the room size from tiles + 4 corners", () => {
    const r = measurePhoto(measure(), IMG)!;
    expect(r.room.width).toBeCloseTo(W, 0);
    expect(r.room.length).toBeCloseTo(L, 0);
  });
  it("places the marks in plan mm", () => {
    const r = measurePhoto(measure(), IMG)!;
    expect(r.marks.wc![0]![0]).toBeCloseTo(1600, 0);
    expect(r.marks.wc![0]![1]).toBeCloseTo(1500, 0);
    expect(r.marks.drain![0]![0]).toBeCloseTo(450, 0);
  });
  it("works when the taps go round the other way", () => {
    const m = measure();
    const r = measurePhoto({ ...m, calib: [...m.calib].reverse() }, IMG)!;
    expect(r.room.width).toBeCloseTo(W, 0);
    expect(r.marks.wc![0]![0]).toBeCloseTo(1600, 0);
  });
  it("works with only the 2 far corners + a typed length", () => {
    const m = measure();
    const r = measurePhoto(
      { ...m, corners: m.corners.slice(0, 2), nearVisible: false, lengthMm: 2500 },
      IMG,
    )!;
    expect(r.room.width).toBeCloseTo(W, 0);
    expect(r.room.length).toBe(2500);
    expect(r.marks.wc![0]![1]).toBeCloseTo(1500, 0); // still measured from the far wall
  });
  it("a different tile size scales the room", () => {
    // same taps, but the user says the tiles are 300 mm: everything is half size
    const r = measurePhoto(measure({ tile: { w: 300, h: 300 } }), IMG)!;
    expect(r.room.width).toBeCloseTo(W / 2, 0);
  });
  it("waits until tiles and corners are marked", () => {
    expect(measurePhoto(measure({ calib: [] }), IMG)).toBeNull();
    expect(measurePhoto(measure({ corners: [px(0, 0)] }), IMG)).toBeNull();
    expect(solveFloor({ calib: [px(0, 0)], tile: { w: 600, h: 600 }, nx: 1, ny: 1 })).toBeNull();
  });
});

describe("planFromPhoto", () => {
  let n = 0;
  const id = (k: string) => `${k}-${++n}`;
  const plan = planFromPhoto(measurePhoto(measure(), IMG)!, id);
  const wc = plan.items.find((i) => i.kind === "product" && i.category === "wc")!;
  const basin = plan.items.find((i) => i.kind === "product" && i.category === "basin")!;

  it("makes a room of the measured size", () => {
    expect(plan.room).toMatchObject({ width: 1800, length: 2400 });
  });
  it("puts WC and basin stand-ins against their walls", () => {
    expect(wc).toMatchObject({ placeholder: true, productId: "" });
    expect(wallBehind(plan.room, wc)).toBe("right");
    expect(wallBehind(plan.room, basin)).toBe("top");
    expect(Math.round(basin.x)).toBe(900);
  });
  it("finds the door on the near wall and the shower in the corner", () => {
    expect(plan.openings[0]).toMatchObject({ type: "door", wall: "bottom" });
    expect(Math.round(plan.openings[0]!.width)).toBe(750);
    const sh = plan.items.find((i) => i.kind === "shower-area")!;
    expect(bbox(sh).x0).toBeCloseTo(0); // snapped into the corner
    expect(bbox(sh).y0).toBeCloseTo(0);
  });
  it("puts the soil pipe behind the WC (it sits on it) and keeps the drain", () => {
    expect(plan.soil).toMatchObject({ wall: "right" });
    expect(Math.round(plan.soil!.pos)).toBe(Math.round(wc.y));
    expect(Math.round(plan.drain!.x)).toBe(450);
    expect(
      runChecks(plan).checks.some((c) => c.text === "WC sits on the existing soil pipe."),
    ).toBe(true);
  });
});
