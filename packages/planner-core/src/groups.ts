import type { Product } from "@bp/catalog-schema";
import { alignItems, pickAnchor } from "./align";
import { addProduct, flushToWall, setElevation } from "./edit";
import { isHorizontal, nearestWall, wallBehind } from "./geometry";
import { canChangeHeight, itemElevation } from "./heights";
import type { Group, PlacedItem, Plan, ProductItem, Rotation, WallSide } from "./project";

/**
 * Joined items ("a sink": pedestal + basin + tap) behave as one unit: move, turn or slide any part
 * and the whole unit follows and stays fitted together. Pure functions.
 */

const WALL_FOR_ROT: Record<Rotation, WallSide> = {
  0: "top",
  90: "right",
  180: "bottom",
  270: "left",
};

export const groupOf = (plan: Plan, itemId: string): Group | undefined =>
  plan.groups.find((g) => g.ids.includes(itemId));

/** Line up the items and join them into one unit (taking them out of any other unit). */
export function joinItems(
  plan: Plan,
  ids: string[],
  gid: string,
  kind: Group["kind"] = "set",
): Plan {
  const real = ids.filter((id) => plan.items.some((i) => i.id === id && i.kind === "product"));
  if (real.length < 2) return plan;
  const aligned = alignItems(plan, real).plan;
  const groups = aligned.groups
    .map((g) => ({ ...g, ids: g.ids.filter((id) => !real.includes(id)) }))
    .filter((g) => g.ids.length >= 2);
  return { ...aligned, groups: [...groups, { id: gid, kind, ids: real }] };
}

export function unjoin(plan: Plan, gid: string): Plan {
  return { ...plan, groups: plan.groups.filter((g) => g.id !== gid) };
}

/** Remove every item of a unit. */
export function removeGroup(plan: Plan, gid: string): Plan {
  const g = plan.groups.find((x) => x.id === gid);
  if (!g) return plan;
  return {
    ...plan,
    items: plan.items.filter((i) => !g.ids.includes(i.id)),
    groups: plan.groups.filter((x) => x.id !== gid),
  };
}

const moved = (a: PlacedItem, b: PlacedItem) => a.x !== b.x || a.y !== b.y || a.rot !== b.rot;
const heightOf = (it: PlacedItem) => (it.kind === "product" ? itemElevation(it) : 0);

/**
 * Keep units together after an edit. `before` is the plan before the edit, `after` the result.
 * If any part of a unit moved, the unit's anchor (pedestal, vanity or basin) goes where that part
 * went and the rest are fitted around it again. Raising a part raises the unit (if it can).
 */
export function applyGroups(before: Plan, after: Plan): Plan {
  if (!after.groups.length) return after;
  let plan = after;
  const keep: Group[] = [];
  for (const g of after.groups) {
    const members = g.ids
      .map((id) => plan.items.find((i) => i.id === id))
      .filter((i): i is ProductItem => !!i && i.kind === "product");
    if (members.length < 2) continue; // a part was removed: the unit falls apart
    const ids = members.map((m) => m.id);
    keep.push({ ...g, ids });

    const changed = members.find((m) => {
      const b = before.items.find((i) => i.id === m.id);
      return b && (moved(b, m) || heightOf(b) !== heightOf(m));
    });
    if (!changed) continue;
    const old = before.items.find((i) => i.id === changed.id)!;
    const anchor = pickAnchor(members)!;

    if (!moved(old, changed)) {
      // only a height change: lift the whole unit if its anchor can be lifted
      const delta = heightOf(changed) - heightOf(old);
      if (changed.id !== anchor.id && canChangeHeight(anchor)) {
        plan = setElevation(plan, anchor.id, itemElevation(anchor) + delta);
      }
    } else {
      // moved or turned: the anchor goes to the same wall and spot
      const wall: WallSide =
        old.rot !== changed.rot
          ? WALL_FOR_ROT[changed.rot]
          : (wallBehind(plan.room, changed, 30) ?? nearestWall(plan.room, [changed.x, changed.y]));
      const along = isHorizontal(wall) ? changed.x : changed.y;
      const a = flushToWall(plan.room, anchor, wall) as ProductItem;
      const placed = isHorizontal(wall) ? { ...a, x: along } : { ...a, y: along };
      plan = { ...plan, items: plan.items.map((i) => (i.id === anchor.id ? placed : i)) };
    }
    plan = alignItems(plan, ids).plan;
  }
  return { ...plan, groups: keep };
}

export type SinkPart = Pick<Product, "id" | "code" | "name" | "category" | "mount" | "sizeMm"> &
  Partial<Pick<Product, "originRule" | "part">>;

/** Add a ready-fitted sink: optional stand (pedestal or vanity), a basin, optional tap. */
export function addSink(
  plan: Plan,
  parts: { stand?: SinkPart | undefined; basin: SinkPart; tap?: SinkPart | undefined },
  newId: (role: string) => string,
  gid: string,
): { plan: Plan; ids: string[] } {
  let next = plan;
  const ids: string[] = [];
  for (const [role, p] of [
    ["stand", parts.stand],
    ["basin", parts.basin],
    ["tap", parts.tap],
  ] as const) {
    if (!p) continue;
    const id = newId(role);
    next = addProduct(next, p, id);
    ids.push(id);
  }
  // start in the middle of the top wall (like other wall items); move it from there
  const first = next.items.find((i) => i.id === ids[0]);
  if (first) {
    const flat = flushToWall(next.room, first, "top");
    next = {
      ...next,
      items: next.items.map((i) => (i.id === first.id ? { ...flat, x: next.room.width / 2 } : i)),
    };
  }
  return { plan: ids.length >= 2 ? joinItems(next, ids, gid, "sink") : next, ids };
}
