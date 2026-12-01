import { flushToWall, clampItem, isWallMounted } from "./edit";
import { ROT_FOR_WALL, isHorizontal, nearestWall, wallBehind } from "./geometry";
import { SUGGESTED, itemElevation } from "./heights";
import type { Plan, ProductItem, WallSide } from "./project";

/**
 * "Line up" a group of items the user picked: e.g. pedestal + basin + tap, vanity + basin + tap,
 * or WC + health faucet. Everything goes on the anchor's wall, centred on the anchor, at heights
 * that make sense (basin on the pedestal, tap on the basin...). Pure: returns a new Plan.
 */

const isPedestal = (it: ProductItem) => it.part === "pedestal" || it.part === "half-pedestal";
const isBasin = (it: ProductItem) => it.category === "basin" && !isPedestal(it);
const isDeckTap = (it: ProductItem) =>
  it.category === "faucet" && (it.mount === "deck" || it.originRule === "deck-base-centre");
const isHealthFaucet = (it: ProductItem) =>
  it.category === "faucet" && it.originRule === "hose-connection-handle-bottom";
const isWallTap = (it: ProductItem) =>
  it.category === "faucet" && !isDeckTap(it) && !isHealthFaucet(it);

/** Which item the others line up with. */
export function pickAnchor(items: ProductItem[]): ProductItem | undefined {
  return (
    items.find(isPedestal) ??
    items.find((i) => i.category === "vanity") ??
    items.find(isBasin) ??
    items.find((i) => i.category === "wc") ??
    items.find((i) => i.category === "bathtub") ??
    items.find((i) => i.category === "shower") ??
    items[0]
  );
}

const top = (it: ProductItem) => itemElevation(it) + (it.h ?? 0);

/** Distance (mm) from the wall to the item's centre, for an item whose back is on `wall`. */
function setDepthFromWall(plan: Plan, it: ProductItem, wall: WallSide, dist: number): ProductItem {
  const { width: W, length: L } = plan.room;
  const next = { ...it, rot: ROT_FOR_WALL[wall] };
  if (wall === "top") next.y = dist;
  else if (wall === "bottom") next.y = L - dist;
  else if (wall === "left") next.x = dist;
  else next.x = W - dist;
  return next;
}

function setAlong(it: ProductItem, wall: WallSide, along: number): ProductItem {
  return isHorizontal(wall) ? { ...it, x: along } : { ...it, y: along };
}

const withHeight = (it: ProductItem, elevation: number): ProductItem =>
  it.mount === "floor" || it.originRule === "floor-centre"
    ? it
    : { ...it, elevation: Math.round(elevation) };

export interface AlignResult {
  plan: Plan;
  /** Plain words for what happened, shown to the user. */
  message: string;
}

export function alignItems(plan: Plan, ids: string[]): AlignResult {
  const picked = plan.items.filter(
    (i): i is ProductItem => i.kind === "product" && ids.includes(i.id),
  );
  if (picked.length < 2) return { plan, message: "Pick two or more products to line up." };
  const anchor0 = pickAnchor(picked)!;
  const { room } = plan;

  // 1. anchor flat on its wall (or the nearest one)
  const wall = wallBehind(room, anchor0) ?? nearestWall(room, [anchor0.x, anchor0.y]);
  const flat = flushToWall(room, anchor0, wall) as ProductItem;
  // keep the whole unit clear of the corners, so no part gets pushed off-centre
  const wallLen = isHorizontal(wall) ? room.width : room.length;
  const half = Math.max(...picked.map((i) => i.w / 2));
  const rawAlong = isHorizontal(wall) ? flat.x : flat.y;
  const along = Math.min(wallLen - half, Math.max(half, rawAlong));
  const anchor = setAlong(flat, wall, along);
  const out = new Map<string, ProductItem>([[anchor.id, anchor]]);

  // 2. basin on the pedestal / vanity (or the anchor is the basin)
  const basin0 = picked.find((i) => i.id !== anchor.id && isBasin(i));
  let basin: ProductItem | undefined = isBasin(anchor) ? anchor : undefined;
  if (basin0) {
    let b = setAlong(flushToWall(room, basin0, wall) as ProductItem, wall, along);
    if (isPedestal(anchor) || anchor.category === "vanity") b = withHeight(b, top(anchor));
    basin = b;
    out.set(b.id, b);
  }
  const support = basin ?? (anchor.category === "vanity" ? anchor : undefined);

  // 3. the rest
  let sideOffset = (anchor.w + (basin?.w ?? 0)) / 4 + 150; // beside the anchor
  for (const it of picked) {
    if (out.has(it.id)) continue;
    let n: ProductItem;
    if (isDeckTap(it) && support) {
      // stands on the basin / counter, near the back, centred
      n = setDepthFromWall(plan, it, wall, 40 + it.d / 2);
      n = setAlong(n, wall, along);
      n = withHeight(n, top(support));
    } else if (isWallTap(it) && support) {
      // on the wall above the basin
      n = setAlong(flushToWall(room, it, wall) as ProductItem, wall, along);
      n = withHeight(n, top(support) + 150);
    } else if (isHealthFaucet(it) || it.category === "accessory") {
      // on the wall beside the anchor
      const side =
        along + sideOffset + it.w / 2 < (isHorizontal(wall) ? room.width : room.length) ? 1 : -1;
      n = setAlong(
        flushToWall(room, it, wall) as ProductItem,
        wall,
        along + side * (sideOffset + it.w / 2),
      );
      sideOffset += it.w + 100;
      if (isHealthFaucet(it)) n = withHeight(n, SUGGESTED.healthFaucet);
    } else if (isWallMounted(it)) {
      n = setAlong(flushToWall(room, it, wall) as ProductItem, wall, along);
    } else {
      // floor or deck item without a support: just centre it on the same wall line
      n = setAlong(flushToWall(room, it, wall) as ProductItem, wall, along);
    }
    out.set(it.id, n);
  }

  const items = plan.items.map((it) => {
    const n = out.get(it.id);
    return n ? clampItem(room, n, false) : it;
  });
  const names = picked.map((i) => i.name.replace(/\(.*?\)/g, "").trim()).join(", ");
  return {
    plan: { ...plan, items },
    message: `Lined up on the ${wall} wall: ${names}.`,
  };
}
