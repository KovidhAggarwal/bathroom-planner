import { describe, expect, it } from "vitest";
import {
  Plan,
  Project,
  addOpening,
  addProduct,
  addShowerArea,
  bbox,
  canRedo,
  canUndo,
  createHistory,
  doorSwing,
  dropItem,
  moveItem,
  moveOpeningTo,
  moveSoilTo,
  newProject,
  push,
  redo,
  replace,
  rotateItem,
  runChecks,
  samplePlan,
  toWorld,
  undo,
  updateRoom,
  wallBehind,
  type PlacedItem,
} from "./index";

const WC = {
  id: "cera-s1060101",
  code: "S1060101",
  name: "Calibre WC",
  category: "wc" as const,
  mount: "floor" as const,
  sizeMm: { w: 365, h: 760, d: 645 },
};
const WALL_BASIN = {
  id: "cera-s2040106",
  code: "S2040106",
  name: "Calvin basin",
  category: "basin" as const,
  mount: "wall" as const,
  sizeMm: { w: 405, h: 160, d: 360 },
};
const item = (plan: Plan, id: string) => plan.items.find((i) => i.id === id)!;

describe("geometry", () => {
  it("rotates item-local points: rot 90 puts the back on the right", () => {
    const it = { x: 1000, y: 1000, rot: 90 as const };
    expect(toWorld(it, 0, -100)).toEqual([1100, 1000]); // back (negative ly) -> +x
    expect(toWorld({ ...it, rot: 0 }, 0, -100)).toEqual([1000, 900]); // back -> up the plan
  });
  it("swaps footprint sides when rotated", () => {
    const b = bbox({ x: 500, y: 500, w: 400, d: 600, rot: 90 });
    expect([b.x1 - b.x0, b.y1 - b.y0]).toEqual([600, 400]);
  });
  it("door swing square sits inside the room on the door's wall", () => {
    const plan = samplePlan();
    const z = doorSwing(plan.room, plan.openings[0]!).zone; // bottom wall, pos 1300, 750 wide
    expect(z).toEqual({ x0: 925, y0: 1650, x1: 1675, y1: 2400 });
  });
});

describe("edit", () => {
  it("adds a wall product flat on the top wall and a floor WC in the middle", () => {
    let plan = addProduct(samplePlan(), WALL_BASIN, "b1");
    const b = item(plan, "b1");
    expect(b.rot).toBe(0);
    expect(bbox(b).y0).toBe(0);
    plan = addProduct(plan, WC, "w1");
    expect(item(plan, "w1")).toMatchObject({ x: 900, y: 1200, w: 365, d: 645 });
  });
  it("snaps a floor WC to a wall it is dropped near, and turns its back to it", () => {
    let plan = addProduct(samplePlan(), WC, "w1");
    plan = moveItem(plan, "w1", 250, 1500);
    plan = dropItem(plan, "w1");
    const w = item(plan, "w1");
    expect(w.rot).toBe(270);
    expect(wallBehind(plan.room, w)).toBe("left");
  });
  it("snaps a wall-hung item to the nearest wall even from the middle", () => {
    let plan = addProduct(samplePlan(), WALL_BASIN, "b1");
    plan = moveItem(plan, "b1", 1500, 1100);
    plan = dropItem(plan, "b1");
    expect(wallBehind(plan.room, item(plan, "b1"))).toBe("right");
  });
  it("keeps items inside the room and on a 10 mm grid", () => {
    let plan = addProduct(samplePlan(), WC, "w1");
    plan = moveItem(plan, "w1", -500, 99999);
    const b = bbox(item(plan, "w1"));
    expect(b.x0).toBeGreaterThanOrEqual(0);
    expect(b.y1).toBeLessThanOrEqual(plan.room.length);
    // away from the walls, positions sit on a 10 mm grid
    plan = moveItem(plan, "w1", 903, 1207);
    expect([item(plan, "w1").x, item(plan, "w1").y]).toEqual([900, 1210]);
  });
  it("rotates in 90 degree steps", () => {
    let plan = addProduct(samplePlan(), WC, "w1");
    plan = rotateItem(plan, "w1");
    expect(item(plan, "w1").rot).toBe(90);
    plan = rotateItem(rotateItem(rotateItem(plan, "w1"), "w1"), "w1");
    expect(item(plan, "w1").rot).toBe(0);
    expect(item(rotateItem(plan, "w1", -90), "w1").rot).toBe(270);
  });
  it("shrinking the room pulls everything back inside", () => {
    let plan = addProduct(samplePlan(), WC, "w1");
    plan = moveItem(plan, "w1", 1700, 2300);
    plan = updateRoom(plan, { width: 1200, length: 1500 });
    for (const it of plan.items) {
      const b = bbox(it);
      expect(b.x1).toBeLessThanOrEqual(1200);
      expect(b.y1).toBeLessThanOrEqual(1500);
    }
    expect(plan.openings[0]!.pos + plan.openings[0]!.width / 2).toBeLessThanOrEqual(1200);
  });
  it("drags a door to another wall", () => {
    const plan = moveOpeningTo(samplePlan(), "door-1", [1790, 600]);
    expect(plan.openings[0]).toMatchObject({ wall: "right", pos: 600 });
  });
  it("never changes the plan it was given", () => {
    const plan = samplePlan();
    const copy = structuredClone(plan);
    addProduct(plan, WC, "w1");
    moveSoilTo(plan, [900, 0]);
    expect(plan).toEqual(copy);
  });
});

describe("checks", () => {
  it("sample room alone is fine", () => {
    const r = runChecks(samplePlan());
    expect(r.checks.filter((c) => c.level === "error")).toEqual([]);
    expect(r.checks.some((c) => c.text === "Shower drains into the existing floor drain.")).toBe(
      true,
    );
  });
  it("finds overlaps and a blocked door", () => {
    let plan = addProduct(samplePlan(), WC, "w1");
    plan = moveItem(plan, "w1", 1300, 2000); // in the door swing
    let r = runChecks(plan);
    expect(r.checks.some((c) => /door can't open/.test(c.text))).toBe(true);
    expect(r.bad.has("w1")).toBe(true);
    plan = moveItem(plan, "w1", 450, 450); // on the shower area
    r = runChecks(plan);
    expect(r.checks.some((c) => /overlap/.test(c.text))).toBe(true);
  });
  it("warns when the WC is far from the soil pipe", () => {
    let plan = addProduct(samplePlan(), WC, "w1");
    plan = dropItem(moveItem(plan, "w1", 250, 1500), "w1"); // on the left wall, right by the soil pipe
    expect(
      runChecks(plan).checks.some((c) => c.text === "WC sits on the existing soil pipe."),
    ).toBe(true);
    plan = dropItem(moveItem(plan, "w1", 1600, 1000), "w1"); // right wall
    const r = runChecks(plan);
    expect(r.plumbing).toBeGreaterThanOrEqual(2);
  });
  it("warns about missing clear floor in front of the WC", () => {
    let plan = updateRoom(samplePlan(), { length: 1200 });
    plan = { ...plan, items: [], openings: [] };
    plan = addProduct(plan, WC, "w1");
    plan = dropItem(moveItem(plan, "w1", 900, 300), "w1"); // back on top wall, 645 deep, room 1200 long
    const r = runChecks(plan);
    expect(r.badZones.has("w1")).toBe(true);
  });
  it("warns about a small shower and a drain outside it", () => {
    let plan = { ...samplePlan(), items: [] as PlacedItem[] };
    plan = addShowerArea(plan, "s1", 700, 700);
    plan = { ...plan, drain: { x: 1500, y: 2000 } };
    const texts = runChecks(plan)
      .checks.map((c) => c.text)
      .join(" ");
    expect(texts).toMatch(/700 mm on its short side/);
    expect(texts).toMatch(/floor drain is outside/);
  });
  it("flags a door and window overlapping on one wall", () => {
    let plan = addOpening(samplePlan(), "window", "window-2");
    plan = moveOpeningTo(plan, "window-2", [1300, 2400]);
    expect(runChecks(plan).checks.some((c) => /overlap on the same wall/.test(c.text))).toBe(true);
  });
});

describe("history", () => {
  it("undoes and redoes, and a new edit clears redo", () => {
    let h = createHistory(1);
    h = push(h, 2);
    h = push(h, 3);
    h = undo(h);
    expect(h.present).toBe(2);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toBe(3);
    h = undo(undo(h));
    h = push(h, 9);
    expect(h).toEqual({ past: [1], present: 9, future: [] });
    expect(canUndo(createHistory(0))).toBe(false);
  });
  it("replace changes the present without an undo step", () => {
    const h = replace(push(createHistory("a"), "b"), "c");
    expect(undo(h).present).toBe("a");
  });
});

describe("project schema", () => {
  it("a new project is valid", () => {
    expect(Project.parse(newProject("p1", "Sharma bathroom")).plan.items).toHaveLength(1);
  });
  it("rejects a bad rotation and a tiny room", () => {
    const p = newProject("p1", "x");
    expect(
      Project.safeParse({ ...p, plan: { ...p.plan, room: { ...p.plan.room, width: 200 } } })
        .success,
    ).toBe(false);
    const bad = { ...p.plan.items[0], rot: 45 };
    expect(Plan.safeParse({ ...p.plan, items: [bad] }).success).toBe(false);
  });
});
