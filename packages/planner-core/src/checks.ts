import { partitionRect, soilPoint } from "./edit";
import {
  bbox,
  contains,
  doorSwing,
  insideRoom,
  localRect,
  openingSpan,
  overlap,
  toWorld,
  type Rect,
} from "./geometry";
import { itemElevation } from "./heights";
import type { PlacedItem, Plan } from "./project";

/**
 * Layout checks, ported from the prototype's runChecks(). These are rules of thumb, not building code.
 */
export type Level = "error" | "warn" | "ok";
export interface Check {
  level: Level;
  text: string;
  /** Items / openings this is about, for highlighting on the plan. */
  ids: string[];
}
export interface CheckResult {
  checks: Check[];
  /** Ids drawn red on the plan. */
  bad: Set<string>;
  /** Ids whose front clearance zone is blocked. */
  badZones: Set<string>;
  /** 0 none, 1 small, 2 floor cutting, 3 major replumbing (from the soil pipe distance). */
  plumbing: 0 | 1 | 2 | 3;
}

export const nameOf = (it: PlacedItem) => (it.kind === "product" ? it.name : "Shower area");

/** Things that stand on (or hang over) the floor and can clash: WCs, basins, vanities, tubs, the shower area. */
export function isSolid(it: PlacedItem): boolean {
  if (it.kind === "shower-area") return true;
  if (it.category === "basin" && it.mount === "counter") return false; // sits on a vanity
  return ["wc", "basin", "vanity", "bathtub"].includes(it.category);
}

/** Free floor wanted in front of a WC (750 x 600) or basin (max(w,700) x 600). */
export function clearZone(it: PlacedItem): Rect | null {
  if (it.kind !== "product") return null;
  // a pedestal is part of the basin above it; the basin has its own zone
  if (it.part === "pedestal" || it.part === "half-pedestal") return null;
  const spec =
    it.category === "wc"
      ? { w: 750, d: 600 }
      : it.category === "basin" && it.mount !== "counter"
        ? { w: Math.max(it.w, 700), d: 600 }
        : it.category === "vanity"
          ? { w: Math.max(it.w, 700), d: 600 }
          : null;
  if (!spec) return null;
  return localRect(it, -spec.w / 2, it.d / 2, spec.w / 2, it.d / 2 + spec.d);
}

/** Height range an item takes up (mm). Shower areas and items without a height count as full height. */
function heightRange(it: PlacedItem): [number, number] {
  if (it.kind !== "product" || !it.h) return [0, Infinity];
  const e = itemElevation(it);
  return [e, e + it.h];
}

/**
 * Two items clash only if they overlap on the plan AND in height, so a basin sitting on its
 * pedestal, or a wall-hung basin above a floor cabinet, is fine.
 */
export function clash(a: PlacedItem, b: PlacedItem): boolean {
  if (!overlap(bbox(a), bbox(b), 5)) return false;
  const [a0, a1] = heightRange(a);
  const [b0, b1] = heightRange(b);
  return a0 < b1 - 15 && b0 < a1 - 15;
}

export function runChecks(plan: Plan): CheckResult {
  const { room } = plan;
  const checks: Check[] = [];
  const bad = new Set<string>();
  const badZones = new Set<string>();
  let plumbing: CheckResult["plumbing"] = 0;
  const add = (level: Level, text: string, ...ids: string[]) => {
    checks.push({ level, text, ids });
    if (level === "error") ids.forEach((i) => bad.add(i));
  };

  const solid = plan.items.filter(isSolid);

  // 1. fits in the room, nothing overlaps
  let fitOk = true;
  for (const it of plan.items) {
    if (!insideRoom(bbox(it), room)) {
      add("error", `The ${nameOf(it)} is bigger than the room allows.`, it.id);
      fitOk = false;
    }
  }
  for (let i = 0; i < solid.length; i++)
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i]!;
      const b = solid[j]!;
      if (clash(a, b)) {
        add("error", `${nameOf(a)} and ${nameOf(b)} overlap.`, a.id, b.id);
        fitOk = false;
      }
    }
  if (fitOk && plan.items.length) add("ok", "Everything fits without overlapping.");

  // 2. doors open fully; door and window don't share wall space
  for (const door of plan.openings.filter((o) => o.type === "door")) {
    const z = doorSwing(room, door).zone;
    const hits = solid.filter((it) => overlap(z, bbox(it), 5));
    for (const it of hits)
      add("error", `The door can't open fully. It hits the ${nameOf(it)}.`, door.id, it.id);
    if (!hits.length) add("ok", "Door opens fully.");
  }
  for (let i = 0; i < plan.openings.length; i++)
    for (let j = i + 1; j < plan.openings.length; j++) {
      const a = plan.openings[i]!;
      const b = plan.openings[j]!;
      if (a.wall !== b.wall) continue;
      const sa = openingSpan(a);
      const sb = openingSpan(b);
      if (sa[0] < sb[1] && sb[0] < sa[1])
        add("error", `The ${a.type} and ${b.type} overlap on the same wall.`, a.id, b.id);
    }

  // 2b. glass screens and dividing walls must not run into fittings or the door swing
  for (const pt of plan.partitions) {
    const r = partitionRect(room, pt);
    const label = pt.kind === "glass" ? "glass screen" : "dividing wall";
    let ok = true;
    for (const it of solid) {
      if (it.kind === "shower-area") continue; // a screen usually stands on the shower's edge
      if (overlap(r, bbox(it), 2)) {
        add("error", `The ${label} runs into the ${nameOf(it)}.`, pt.id, it.id);
        ok = false;
      }
    }
    for (const door of plan.openings.filter((o) => o.type === "door")) {
      if (overlap(r, doorSwing(room, door).zone, 2)) {
        add("error", `The ${label} blocks the door swing.`, pt.id, door.id);
        ok = false;
      }
    }
    if (ok) add("ok", `The ${label} is clear of the fittings and door.`);
  }

  // 3. 600 mm free in front of WCs and basins
  let clearOk = true;
  let anyZone = false;
  for (const it of plan.items) {
    const z = clearZone(it);
    if (!z) continue;
    anyZone = true;
    const blocked =
      !insideRoom(z, room) ||
      solid.some((g) => g.id !== it.id && overlap(z, bbox(g), 5)) ||
      plan.partitions.some((pt) => overlap(z, partitionRect(room, pt), 5));
    if (blocked) {
      add("warn", `Less than 600 mm of free floor in front of the ${nameOf(it)}.`, it.id);
      badZones.add(it.id);
      clearOk = false;
    }
  }
  if (anyZone && clearOk) add("ok", "600 mm of free floor in front of the WC and basin.");

  // 4. shower size and drain
  for (const sh of plan.items.filter((it) => it.kind === "shower-area")) {
    const short = Math.min(sh.w, sh.d);
    if (short < 800)
      add(
        "warn",
        `Shower area is ${short} mm on its short side. 800 mm or more is comfortable.`,
        sh.id,
      );
    if (plan.drain) {
      if (contains(bbox(sh), [plan.drain.x, plan.drain.y]))
        add("ok", "Shower drains into the existing floor drain.");
      else {
        add(
          "warn",
          "The floor drain is outside the shower. You will need a new drain point or a re-sloped floor.",
          sh.id,
        );
        plumbing = Math.max(plumbing, 1) as CheckResult["plumbing"];
      }
    }
  }
  if (plan.drain) {
    const dr: Rect = {
      x0: plan.drain.x - 75,
      y0: plan.drain.y - 75,
      x1: plan.drain.x + 75,
      y1: plan.drain.y + 75,
    };
    for (const it of plan.items)
      if (
        it.kind === "product" &&
        (it.category === "wc" || it.category === "basin") &&
        overlap(bbox(it), dr, 5)
      )
        add("warn", `The ${nameOf(it)} sits on top of the floor drain.`, it.id);
  }

  // 5. WC outlet vs the existing soil pipe
  const sp = soilPoint(plan);
  for (const wc of plan.items.filter((it) => it.kind === "product" && it.category === "wc")) {
    if (!sp) break;
    const outlet = toWorld(wc, 0, -wc.d / 2 + 80);
    const dist = Math.round(Math.hypot(outlet[0] - sp[0], outlet[1] - sp[1]));
    if (dist <= 500) add("ok", "WC sits on the existing soil pipe.");
    else if (dist <= 1200) {
      add(
        "warn",
        `WC outlet is ${dist} mm from the soil pipe. A short pipe extension is needed.`,
        wc.id,
      );
      plumbing = Math.max(plumbing, 1) as CheckResult["plumbing"];
    } else if (dist <= 2000) {
      add(
        "warn",
        `WC outlet is ${dist} mm from the soil pipe. Needs a new floor pipe and some floor cutting.`,
        wc.id,
      );
      plumbing = Math.max(plumbing, 2) as CheckResult["plumbing"];
    } else {
      add(
        "warn",
        `WC outlet is ${dist} mm from the soil pipe. This means major replumbing.`,
        wc.id,
      );
      plumbing = 3;
    }
  }

  return { checks, bad, badZones, plumbing };
}
