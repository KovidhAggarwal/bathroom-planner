import { describe, expect, it } from "vitest";
import {
  Plan,
  SUGGESTED,
  addPartition,
  addProduct,
  bbox,
  canChangeHeight,
  itemElevation,
  movePartitionTo,
  partitionRect,
  placeOnWall,
  raiseItem,
  removePartition,
  runChecks,
  samplePlan,
  setElevation,
  suggestedElevation,
  updateRoom,
  wallBehind,
  swapProduct,
} from "./index";

const TOWEL_RAIL = {
  id: "cera-f5011103fg",
  code: "F5011103FG",
  name: "Curve towel rail 600",
  category: "accessory" as const,
  mount: "wall" as const,
  originRule: "wall-back-bottom-centre" as const,
  sizeMm: { w: 590, h: 40, d: 60 },
};
const WALL_BASIN = {
  id: "cera-s2040106",
  code: "S2040106",
  name: "Calvin basin",
  category: "basin" as const,
  mount: "wall" as const,
  originRule: "wall-back-bottom-centre" as const,
  sizeMm: { w: 405, h: 160, d: 360 },
};
const WC = {
  id: "cera-s1060101",
  code: "S1060101",
  name: "Calibre WC",
  category: "wc" as const,
  mount: "floor" as const,
  originRule: "floor-centre" as const,
  sizeMm: { w: 365, h: 760, d: 645 },
};
const item = (plan: Plan, id: string) => plan.items.find((i) => i.id === id)!;

describe("suggested heights", () => {
  it("puts a wall basin's rim at 830 and floor items on the floor", () => {
    expect(suggestedElevation({ ...WALL_BASIN, h: 160 })).toBe(SUGGESTED.basinRim - 160);
    expect(suggestedElevation({ ...WC, h: 760 })).toBe(0);
  });
  it("knows taps, health faucets, hand showers and heads", () => {
    expect(
      suggestedElevation({ category: "faucet", mount: "deck", originRule: "deck-base-centre" }),
    ).toBe(830);
    expect(
      suggestedElevation({
        category: "faucet",
        mount: "wall",
        originRule: "hose-connection-handle-bottom",
      }),
    ).toBe(500);
    expect(
      suggestedElevation({
        category: "shower",
        mount: "wall",
        originRule: "hose-connection-handle-bottom",
      }),
    ).toBe(1100);
    expect(
      suggestedElevation({
        category: "shower",
        mount: "ceiling",
        originRule: "spray-face-centre-down",
      }),
    ).toBe(2000);
    expect(
      suggestedElevation({
        category: "accessory",
        mount: "wall",
        originRule: "wall-back-bottom-centre",
      }),
    ).toBe(1100);
  });
  it("wall-hung WC rim at 410", () => {
    expect(
      suggestedElevation({
        category: "wc",
        mount: "wall",
        originRule: "wall-back-bottom-centre",
        h: 360,
      }),
    ).toBe(50);
  });
});

describe("moving accessories freely", () => {
  it("an accessory starts at the suggested height and can be raised, lowered and reset", () => {
    let plan = addProduct(samplePlan(), TOWEL_RAIL, "t1");
    expect(itemElevation(item(plan, "t1"))).toBe(1100);
    plan = raiseItem(plan, "t1", 150);
    expect(itemElevation(item(plan, "t1"))).toBe(1250);
    plan = raiseItem(plan, "t1", -400);
    expect(itemElevation(item(plan, "t1"))).toBe(850);
    plan = setElevation(plan, "t1", null);
    expect(itemElevation(item(plan, "t1"))).toBe(1100);
  });
  it("can be put on any wall, at any spot along it, at any height", () => {
    let plan = addProduct(samplePlan(), TOWEL_RAIL, "t1");
    plan = placeOnWall(plan, "t1", "right", 1700, 1400);
    const t = item(plan, "t1");
    expect(wallBehind(plan.room, t)).toBe("right");
    expect(t.y).toBe(1700);
    expect(itemElevation(t)).toBe(1400);
  });
  it("floor items cannot be raised", () => {
    let plan = addProduct(samplePlan(), WC, "w1");
    expect(canChangeHeight(item(plan, "w1"))).toBe(false);
    plan = raiseItem(plan, "w1", 300);
    expect(itemElevation(item(plan, "w1"))).toBe(0);
  });
  it("height never goes above the ceiling", () => {
    const plan = setElevation(addProduct(samplePlan(), TOWEL_RAIL, "t1"), "t1", 99999);
    expect(itemElevation(item(plan, "t1"))).toBe(plan.room.height);
  });
});

describe("glass screens and dividing walls", () => {
  it("the sample room has a glass screen that can be removed", () => {
    const plan = samplePlan();
    expect(plan.partitions.map((p) => p.kind)).toEqual(["glass"]);
    expect(removePartition(plan, "glass-1").partitions).toEqual([]);
  });
  it("a new dividing wall starts on the shower's edge", () => {
    const plan = addPartition(removePartition(samplePlan(), "glass-1"), "wall", "w1", 1200);
    expect(plan.partitions[0]).toMatchObject({
      kind: "wall",
      wall: "top",
      pos: 900,
      length: 900,
      height: 1200,
      thickness: 100,
    });
  });
  it("a wall running into the WC or across the door swing is an error", () => {
    let plan = addProduct(samplePlan(), WC, "wc");
    plan = addPartition(plan, "wall", "p1");
    plan = movePartitionTo(plan, "p1", [900, 0]); // from the top wall, 900 long, into the middle
    const wcBox = bbox(item(plan, "wc"));
    const r = partitionRect(
      plan.room,
      plan.partitions.find((p) => p.id === "p1")!,
    );
    expect(r.x0 < wcBox.x1 && wcBox.x0 < r.x1).toBe(true);
    const res = runChecks({
      ...plan,
      partitions: plan.partitions.map((p) => (p.id === "p1" ? { ...p, length: 1500 } : p)),
    });
    expect(res.checks.some((c) => /dividing wall runs into/.test(c.text))).toBe(true);
    const door = runChecks(movePartitionTo(plan, "p1", [1300, 2400]));
    expect(door.checks.some((c) => /blocks the door swing/.test(c.text))).toBe(true);
  });
  it("shrinking the room keeps screens inside", () => {
    const plan = updateRoom(samplePlan(), { width: 1000, length: 1000 });
    const r = partitionRect(plan.room, plan.partitions[0]!);
    expect(r.x1).toBeLessThanOrEqual(1000);
    expect(r.y1).toBeLessThanOrEqual(1000);
  });
  it("an old saved design without partitions still loads", () => {
    const { partitions: _drop, ...old } = samplePlan();
    void _drop;
    expect(Plan.parse(old).partitions).toEqual([]);
  });
});

describe("swapProduct", () => {
  it("replaces a stand-in with a real product on the same wall spot", () => {
    let plan = addProduct(samplePlan(), WALL_BASIN, "b1");
    plan = placeOnWall(plan, "b1", "right", 1500);
    const ph = { ...plan.items.find((i) => i.id === "b1")!, placeholder: true };
    plan = { ...plan, items: plan.items.map((i) => (i.id === "b1" ? ph : i)) };
    const BIG = {
      ...WALL_BASIN,
      id: "cera-big",
      code: "BIG",
      name: "Big basin",
      sizeMm: { w: 600, h: 200, d: 480 },
    };
    plan = swapProduct(plan, "b1", BIG);
    const b = item(plan, "b1");
    expect(b).toMatchObject({ productId: "cera-big", w: 600, d: 480, y: 1500 });
    expect("placeholder" in b && b.placeholder).toBeFalsy();
    expect(wallBehind(plan.room, b)).toBe("right");
  });
});
