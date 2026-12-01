import { describe, expect, it } from "vitest";
import {
  Plan,
  addSink,
  applyGroups,
  groupOf,
  itemElevation,
  joinItems,
  moveItem,
  removeGroup,
  removeItem,
  rotateItem,
  samplePlan,
  setElevation,
  unjoin,
  wallBehind,
  type ProductItem,
} from "./index";

const PEDESTAL = {
  id: "parryware-wpc887346",
  code: "WPC887346",
  name: "Sepia Full Pedestal",
  category: "basin" as const,
  mount: "floor" as const,
  originRule: "floor-centre" as const,
  part: "pedestal" as const,
  sizeMm: { w: 200, h: 545, d: 200 },
};
const BASIN = {
  id: "cera-s2040106",
  code: "S2040106",
  name: "Calvin",
  category: "basin" as const,
  mount: "wall" as const,
  originRule: "wall-back-bottom-centre" as const,
  part: "main" as const,
  sizeMm: { w: 405, h: 160, d: 360 },
};
const TAP = {
  id: "cera-f2008461",
  code: "F2008461",
  name: "Crayon basin mixer",
  category: "faucet" as const,
  mount: "deck" as const,
  originRule: "deck-base-centre" as const,
  sizeMm: { w: 185, h: 166, d: 146 },
};

const get = (plan: Plan, id: string) => plan.items.find((i) => i.id === id) as ProductItem;
const room = (): Plan => ({ ...samplePlan(), items: [], partitions: [], groups: [] });
const sink = () =>
  addSink(room(), { stand: PEDESTAL, basin: BASIN, tap: TAP }, (r) => r, "g1").plan;

/** Like the store does: run an edit, then keep units together. */
const edit = (plan: Plan, fn: (p: Plan) => Plan) => applyGroups(plan, fn(plan));

function fitted(plan: Plan) {
  const s = get(plan, "stand");
  const b = get(plan, "basin");
  const t = get(plan, "tap");
  const wall = wallBehind(plan.room, s);
  return {
    wall,
    sameWall: wallBehind(plan.room, b) === wall,
    centred:
      wall === "top" || wall === "bottom" ? s.x === b.x && b.x === t.x : s.y === b.y && b.y === t.y,
    basinOnPedestal: itemElevation(b) === itemElevation(s) + 545,
    tapOnBasin: itemElevation(t) === itemElevation(b) + 160,
  };
}

describe("sink builder", () => {
  it("adds a ready-fitted, joined sink", () => {
    const plan = sink();
    expect(plan.groups).toEqual([{ id: "g1", kind: "sink", ids: ["stand", "basin", "tap"] }]);
    expect(fitted(plan)).toMatchObject({
      sameWall: true,
      centred: true,
      basinOnPedestal: true,
      tapOnBasin: true,
    });
  });
  it("works without a stand (wall basin + tap)", () => {
    const plan = addSink(room(), { basin: BASIN, tap: TAP }, (r) => r, "g").plan;
    expect(itemElevation(get(plan, "tap"))).toBe(itemElevation(get(plan, "basin")) + 160);
  });
});

describe("a joined sink moves as one", () => {
  it("dragging the tap moves the whole sink to the other wall", () => {
    const plan = edit(sink(), (p) => moveItem(p, "tap", 1750, 1500));
    const f = fitted(plan);
    expect(f.wall).toBe("right");
    expect(f).toMatchObject({
      sameWall: true,
      centred: true,
      basinOnPedestal: true,
      tapOnBasin: true,
    });
    expect(get(plan, "stand").y).toBe(get(plan, "tap").y);
  });
  it("dragging the pedestal along the wall takes the basin and tap", () => {
    const start = sink();
    const plan = edit(start, (p) => moveItem(p, "stand", 400, get(start, "stand").y));
    expect(get(plan, "basin").x).toBe(get(plan, "stand").x);
    expect(get(plan, "tap").x).toBe(400);
    expect(fitted(plan).tapOnBasin).toBe(true);
  });
  it("turning any part moves the sink to the next wall", () => {
    const plan = edit(sink(), (p) => rotateItem(p, "basin", 90));
    expect(fitted(plan)).toMatchObject({ wall: "right", sameWall: true, centred: true });
  });
  it("a wall basin + tap unit goes up and down together", () => {
    const start = addSink(room(), { basin: BASIN, tap: TAP }, (r) => r, "g").plan;
    const plan = edit(start, (p) => setElevation(p, "tap", itemElevation(get(p, "tap")) + 100));
    expect(itemElevation(get(plan, "basin"))).toBe(itemElevation(get(start, "basin")) + 100);
    expect(itemElevation(get(plan, "tap"))).toBe(itemElevation(get(plan, "basin")) + 160);
  });
  it("other items are not touched", () => {
    const start = sink();
    const plan = edit(start, (p) => moveItem(p, "tap", 1750, 1500));
    expect(plan.openings).toEqual(start.openings);
  });
});

describe("join / unjoin / remove", () => {
  it("unjoined parts move on their own again", () => {
    const start = unjoin(sink(), "g1");
    const plan = edit(start, (p) => moveItem(p, "tap", 1500, 1500));
    expect(get(plan, "stand")).toEqual(get(start, "stand"));
    expect(groupOf(plan, "tap")).toBeUndefined();
  });
  it("removing the whole sink removes all three", () => {
    expect(removeGroup(sink(), "g1").items).toEqual([]);
  });
  it("removing one part leaves the other two joined", () => {
    const plan = edit(sink(), (p) => removeItem(p, "tap"));
    expect(plan.groups[0]!.ids).toEqual(["stand", "basin"]);
  });
  it("an item joins only one unit", () => {
    let plan = sink();
    plan = joinItems(plan, ["basin", "tap"], "g2");
    expect(plan.groups.map((g) => g.id)).toEqual(["g2"]); // g1 left with 1 item -> gone
  });
  it("old saved designs without units still load", () => {
    const { groups: _g, ...old } = samplePlan();
    void _g;
    expect(Plan.parse(old).groups).toEqual([]);
  });
});
