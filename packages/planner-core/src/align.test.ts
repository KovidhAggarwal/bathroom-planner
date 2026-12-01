import { describe, expect, it } from "vitest";
import {
  addProduct,
  alignItems,
  bbox,
  itemElevation,
  moveItem,
  runChecks,
  samplePlan,
  wallBehind,
  type Plan,
  type ProductItem,
} from "./index";

const PEDESTAL = {
  id: "parryware-wpc887346",
  code: "WPC887346",
  name: "Pedestal",
  category: "basin" as const,
  mount: "floor" as const,
  originRule: "floor-centre" as const,
  part: "pedestal" as const,
  sizeMm: { w: 200, h: 545, d: 200 },
};
const BASIN = {
  id: "parryware-wpc8870",
  code: "WPC8870",
  name: "Basin for pedestal",
  category: "basin" as const,
  mount: "wall" as const,
  originRule: "wall-back-bottom-centre" as const,
  sizeMm: { w: 550, h: 175, d: 430 },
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
const WC = {
  id: "cera-s1060101",
  code: "S1060101",
  name: "Calibre WC",
  category: "wc" as const,
  mount: "floor" as const,
  originRule: "floor-centre" as const,
  sizeMm: { w: 365, h: 760, d: 645 },
};
const HEALTH = {
  id: "cera-hf1",
  code: "HF1",
  name: "Health faucet",
  category: "faucet" as const,
  mount: "wall" as const,
  originRule: "hose-connection-handle-bottom" as const,
  sizeMm: { w: 60, h: 200, d: 80 },
};

const get = (plan: Plan, id: string) => plan.items.find((i) => i.id === id) as ProductItem;
const emptyRoom = (): Plan => ({ ...samplePlan(), items: [], partitions: [] });

describe("alignItems: pedestal + basin + tap", () => {
  // three products dropped in random spots
  let plan = addProduct(emptyRoom(), PEDESTAL, "ped");
  plan = moveItem(plan, "ped", 1500, 1300);
  plan = addProduct(plan, BASIN, "bas"); // lands on the top wall
  plan = addProduct(plan, TAP, "tap");
  plan = moveItem(plan, "tap", 400, 2000);
  const { plan: out, message } = alignItems(plan, ["tap", "bas", "ped"]);
  const ped = get(out, "ped");
  const bas = get(out, "bas");
  const tap = get(out, "tap");
  const wall = wallBehind(out.room, ped)!;

  it("puts the pedestal on a wall and everything centred on it", () => {
    expect(wall).toBe("right");
    expect(wallBehind(out.room, bas)).toBe("right");
    expect(bas.y).toBe(ped.y);
    expect(tap.y).toBe(ped.y);
    expect(message).toMatch(/right wall/);
  });
  it("sits the basin on the pedestal and the tap on the basin", () => {
    expect(itemElevation(bas)).toBe(545);
    expect(itemElevation(tap)).toBe(545 + 175);
  });
  it("puts the tap at the back of the basin, facing the room", () => {
    const b = bbox(tap);
    expect(out.room.width - b.x1).toBe(40); // 40 mm off the wall
    expect(tap.rot).toBe(bas.rot);
  });
  it("does not call the stacked items an overlap", () => {
    expect(runChecks(out).checks.filter((c) => c.level === "error")).toEqual([]);
    expect(runChecks(out).checks.some((c) => /Pedestal/.test(c.text))).toBe(false);
  });
});

describe("alignItems: other groups", () => {
  it("puts a health faucet on the wall beside the WC at 500 mm", () => {
    let plan = addProduct(emptyRoom(), WC, "wc");
    plan = moveItem(plan, "wc", 250, 1500);
    plan = addProduct(plan, HEALTH, "hf");
    const out = alignItems(plan, ["wc", "hf"]).plan;
    const wc = get(out, "wc");
    const hf = get(out, "hf");
    expect(wallBehind(out.room, hf)).toBe(wallBehind(out.room, wc));
    expect(Math.abs(hf.y - wc.y)).toBeGreaterThan(wc.w / 2);
    expect(itemElevation(hf)).toBe(500);
  });
  it("needs at least two products", () => {
    const plan = addProduct(emptyRoom(), WC, "wc");
    expect(alignItems(plan, ["wc"]).plan).toBe(plan);
  });
  it("a WC and basin that really overlap are still an error", () => {
    let plan = addProduct(emptyRoom(), WC, "wc");
    plan = addProduct(plan, { ...BASIN, mount: "floor", originRule: "floor-centre" }, "b");
    plan = moveItem(moveItem(plan, "wc", 900, 1200), "b", 900, 1200);
    expect(runChecks(plan).checks.some((c) => /overlap/.test(c.text))).toBe(true);
  });
});
