import type { Product } from "@bp/catalog-schema";
import {
  ROT_FOR_WALL,
  wallBehind,
  bbox,
  depthFrom,
  wallPoint,
  type Rect,
  clamp,
  inward,
  isHorizontal,
  nearestWall,
  r10,
  rotDims,
  wallLength,
  type Vec,
} from "./geometry";
import { canChangeHeight, itemElevation } from "./heights";
import type { Opening, Partition, PlacedItem, Plan, Room, Rotation, WallSide } from "./project";

/**
 * Pure edit functions: each takes a Plan and returns a new Plan (the input is never changed).
 * All sizes in mm. Positions are rounded to 10 mm, like the prototype.
 */

const mapItem = (plan: Plan, id: string, fn: (it: PlacedItem) => PlacedItem): Plan => ({
  ...plan,
  items: plan.items.map((it) => (it.id === id ? fn(it) : it)),
});

/** Keep an item inside the room, on a 10 mm grid (snap = false keeps exact positions). */
export function clampItem(room: Room, it: PlacedItem, snap = true): PlacedItem {
  const [bw, bh] = rotDims(it);
  const g = snap ? r10 : (v: number) => v;
  return {
    ...it,
    // Snap to 10 mm, then clamp. No rounding after the clamp: an item 645 mm deep must be able
    // to sit exactly flush (centre 322.5 mm from the wall), not half a mm through it.
    x: clamp(g(it.x), bw / 2, room.width - bw / 2),
    y: clamp(g(it.y), bh / 2, room.length - bh / 2),
  };
}

export function clampOpening(room: Room, o: Opening): Opening {
  const len = wallLength(room, o.wall);
  const width = Math.min(o.width, len);
  return { ...o, width, pos: clamp(r10(o.pos), width / 2, len - width / 2) };
}

/** Bring everything back inside the room (after the room size changes). */
export function clampPlan(plan: Plan): Plan {
  const { room } = plan;
  return {
    ...plan,
    openings: plan.openings.map((o) => clampOpening(room, o)),
    soil: plan.soil
      ? { ...plan.soil, pos: clamp(r10(plan.soil.pos), 60, wallLength(room, plan.soil.wall) - 60) }
      : null,
    drain: plan.drain
      ? {
          x: clamp(r10(plan.drain.x), 75, room.width - 75),
          y: clamp(r10(plan.drain.y), 75, room.length - 75),
        }
      : null,
    items: plan.items.map((it) => clampItem(room, it)),
    partitions: plan.partitions.map((pt) => clampPartition(room, pt)),
  };
}

export function updateRoom(plan: Plan, patch: Partial<Room>): Plan {
  return clampPlan({ ...plan, room: { ...plan.room, ...patch } });
}

/** Put an item's back flat against a wall. */
export function flushToWall(room: Room, it: PlacedItem, wall: WallSide): PlacedItem {
  const rot = ROT_FOR_WALL[wall];
  const next = { ...it, rot };
  if (wall === "top") next.y = it.d / 2;
  else if (wall === "bottom") next.y = room.length - it.d / 2;
  else if (wall === "left") next.x = it.d / 2;
  else next.x = room.width - it.d / 2;
  return clampItem(room, next);
}

/** Items that always hang on a wall (wall-hung WCs and basins, taps, showers, accessories...). */
export const isWallMounted = (it: PlacedItem) => it.kind === "product" && it.mount === "wall";

/** While dragging: follow the pointer, stick to a wall when an edge comes within 100 mm. */
export function moveItem(plan: Plan, id: string, x: number, y: number): Plan {
  const { room } = plan;
  return mapItem(plan, id, (it) => {
    const next = { ...it, x, y };
    const b = bbox(next);
    const [bw, bh] = rotDims(next);
    if (b.x0 < 100) next.x = bw / 2;
    else if (room.width - b.x1 < 100) next.x = room.width - bw / 2;
    if (b.y0 < 100) next.y = bh / 2;
    else if (room.length - b.y1 < 100) next.y = room.length - bh / 2;
    return clampItem(room, next);
  });
}

/** When a drag ends: wall items go flat on the nearest wall; WCs, basins, tubs and vanities snap if close. */
export function dropItem(plan: Plan, id: string): Plan {
  const { room } = plan;
  return mapItem(plan, id, (it) => {
    if (it.kind === "shower-area") {
      const b = bbox(it);
      const [bw, bh] = rotDims(it);
      const next = { ...it };
      if (b.x0 < 200) next.x = bw / 2;
      else if (room.width - b.x1 < 200) next.x = room.width - bw / 2;
      if (b.y0 < 200) next.y = bh / 2;
      else if (room.length - b.y1 < 200) next.y = room.length - bh / 2;
      return clampItem(room, next);
    }
    const wall = nearestWall(room, [it.x, it.y]);
    if (isWallMounted(it)) return flushToWall(room, it, wall);
    if (["wc", "basin", "bathtub", "vanity"].includes(it.category)) {
      const b = bbox(it);
      const gap = { top: b.y0, bottom: room.length - b.y1, left: b.x0, right: room.width - b.x1 }[
        wall
      ];
      if (gap < 350) return flushToWall(room, it, wall);
    }
    return clampItem(room, it);
  });
}

export function rotateItem(plan: Plan, id: string, by: 90 | -90 = 90): Plan {
  return mapItem(plan, id, (it) =>
    clampItem(plan.room, { ...it, rot: ((((it.rot + by) % 360) + 360) % 360) as Rotation }),
  );
}

export function nudgeItem(plan: Plan, id: string, dx: number, dy: number): Plan {
  return mapItem(plan, id, (it) => clampItem(plan.room, { ...it, x: it.x + dx, y: it.y + dy }));
}

export function setItemPosition(plan: Plan, id: string, x: number, y: number): Plan {
  return mapItem(plan, id, (it) => clampItem(plan.room, { ...it, x, y }));
}

export function resizeShowerArea(plan: Plan, id: string, w: number, d: number): Plan {
  return mapItem(plan, id, (it) =>
    it.kind === "shower-area"
      ? clampItem(plan.room, { ...it, w: clamp(r10(w), 600, 3000), d: clamp(r10(d), 600, 3000) })
      : it,
  );
}

export function removeItem(plan: Plan, id: string): Plan {
  return { ...plan, items: plan.items.filter((it) => it.id !== id) };
}

/** Footprint of a product on the plan: drawing width x depth (min 20 mm so tiny parts stay clickable). */
export function footprintOf(p: Pick<Product, "sizeMm">): { w: number; d: number } {
  return { w: Math.max(20, p.sizeMm.w), d: Math.max(20, p.sizeMm.d) };
}

/** Add a catalogue product: wall items go on the top wall's middle, others in the room's centre, then snap. */
export function addProduct(
  plan: Plan,
  p: Pick<Product, "id" | "code" | "name" | "category" | "mount" | "sizeMm"> &
    Partial<Pick<Product, "originRule" | "part">>,
  id: string,
): Plan {
  const { w, d } = footprintOf(p);
  const it: PlacedItem = {
    id,
    kind: "product",
    productId: p.id,
    code: p.code,
    name: p.name,
    category: p.category,
    mount: p.mount,
    originRule: p.originRule,
    part: p.part,
    h: p.sizeMm.h,
    elevation: null,
    w,
    d,
    rot: 0,
    x: plan.room.width / 2,
    y: p.mount === "wall" ? d / 2 : plan.room.length / 2,
  };
  return dropItem({ ...plan, items: [...plan.items, clampItem(plan.room, it)] }, id);
}

export function addShowerArea(plan: Plan, id: string, w = 900, d = 900): Plan {
  const it: PlacedItem = { id, kind: "shower-area", w, d, rot: 0, x: w / 2, y: d / 2 };
  return { ...plan, items: [...plan.items, clampItem(plan.room, it)] };
}

// ---- doors, windows, soil pipe, drain ----

/** Drag a door or window: it jumps to the nearest wall and slides along it. */
export function moveOpeningTo(plan: Plan, id: string, p: Vec): Plan {
  const wall = nearestWall(plan.room, p);
  return {
    ...plan,
    openings: plan.openings.map((o) =>
      o.id === id
        ? clampOpening(plan.room, { ...o, wall, pos: isHorizontal(wall) ? p[0] : p[1] })
        : o,
    ),
  };
}

export function updateOpening(plan: Plan, id: string, patch: Partial<Omit<Opening, "id">>): Plan {
  return {
    ...plan,
    openings: plan.openings.map((o) =>
      o.id === id ? clampOpening(plan.room, { ...o, ...patch }) : o,
    ),
  };
}

export function addOpening(plan: Plan, type: Opening["type"], id: string): Plan {
  const o: Opening =
    type === "door"
      ? {
          id,
          type,
          wall: "bottom",
          pos: plan.room.width / 2,
          width: 750,
          height: 2100,
          sill: 0,
          hinge: "start",
        }
      : {
          id,
          type,
          wall: "top",
          pos: plan.room.width / 2,
          width: 600,
          height: 600,
          sill: 1500,
          hinge: "start",
        };
  return { ...plan, openings: [...plan.openings, clampOpening(plan.room, o)] };
}

export function removeOpening(plan: Plan, id: string): Plan {
  return { ...plan, openings: plan.openings.filter((o) => o.id !== id) };
}

export function moveSoilTo(plan: Plan, p: Vec): Plan {
  const wall = nearestWall(plan.room, p);
  const pos = isHorizontal(wall) ? p[0] : p[1];
  return clampPlan({ ...plan, soil: { wall, pos } });
}

export function moveDrainTo(plan: Plan, p: Vec): Plan {
  return clampPlan({ ...plan, drain: { x: p[0], y: p[1] } });
}

/** Centre of the soil pipe on the plan (65 mm out from the wall face). */
export function soilPoint(plan: Plan): Vec | null {
  if (!plan.soil) return null;
  const { wall, pos } = plan.soil;
  const n = inward(wall);
  const base: Vec = isHorizontal(wall)
    ? [pos, wall === "top" ? 0 : plan.room.length]
    : [wall === "left" ? 0 : plan.room.width, pos];
  return [base[0] + n[0] * 65, base[1] + n[1] * 65];
}

// ---- heights ----

/** Set an item's height above the floor (mm), or null to go back to the suggested height. */
export function setElevation(plan: Plan, id: string, elevation: number | null): Plan {
  return mapItem(plan, id, (it) =>
    canChangeHeight(it)
      ? {
          ...it,
          elevation:
            elevation === null ? null : clamp(Math.round(elevation), -500, plan.room.height),
        }
      : it,
  );
}

/** Raise (+) or lower (-) an item by some mm. */
export function raiseItem(plan: Plan, id: string, dy: number): Plan {
  const it = plan.items.find((i) => i.id === id);
  return it ? setElevation(plan, id, itemElevation(it) + dy) : plan;
}

/**
 * Put a wall item on a wall at a spot (used when dragging in 3D): back flat on `wall`,
 * centred `alongMm` along it, and optionally at a new height.
 */
export function placeOnWall(
  plan: Plan,
  id: string,
  wall: WallSide,
  alongMm: number,
  elevation?: number,
): Plan {
  const { room } = plan;
  let next = mapItem(plan, id, (it) => {
    const flat = flushToWall(room, it, wall);
    const moved = isHorizontal(wall) ? { ...flat, x: alongMm } : { ...flat, y: alongMm };
    return clampItem(room, moved);
  });
  if (elevation !== undefined) next = setElevation(next, id, elevation);
  return next;
}

// ---- glass screens and dividing walls ----

/** Floor footprint of a glass screen or dividing wall. */
export function partitionRect(room: Room, pt: Partition): Rect {
  const n = inward(pt.wall);
  const p = wallPoint(room, pt.wall, pt.pos);
  const q: Vec = [p[0] + n[0] * pt.length, p[1] + n[1] * pt.length];
  const t = pt.thickness / 2;
  return {
    x0: Math.min(p[0], q[0]) - (isHorizontal(pt.wall) ? t : 0),
    y0: Math.min(p[1], q[1]) - (isHorizontal(pt.wall) ? 0 : t),
    x1: Math.max(p[0], q[0]) + (isHorizontal(pt.wall) ? t : 0),
    y1: Math.max(p[1], q[1]) + (isHorizontal(pt.wall) ? 0 : t),
  };
}

export function clampPartition(room: Room, pt: Partition): Partition {
  const len = wallLength(room, pt.wall);
  return {
    ...pt,
    pos: clamp(r10(pt.pos), pt.thickness / 2, len - pt.thickness / 2),
    length: clamp(r10(pt.length), 200, depthFrom(room, pt.wall)),
    height: clamp(r10(pt.height), 300, room.height),
  };
}

const mapPartition = (plan: Plan, id: string, fn: (p: Partition) => Partition): Plan => ({
  ...plan,
  partitions: plan.partitions.map((pt) => (pt.id === id ? clampPartition(plan.room, fn(pt)) : pt)),
});

/**
 * Add a glass screen or dividing wall. It starts at the edge of the first shower area
 * (splitting wet from dry, like the prototype), or in the middle of the top wall.
 */
export function addPartition(
  plan: Plan,
  kind: Partition["kind"],
  id: string,
  height?: number,
): Plan {
  const { room } = plan;
  let wall: WallSide = "top";
  let pos = room.width / 2;
  let length = Math.min(1000, room.length - 300);
  const sh = plan.items.find((i) => i.kind === "shower-area");
  if (sh) {
    const b = bbox(sh);
    if (b.y0 < 30 || room.length - b.y1 < 30) {
      wall = b.y0 < 30 ? "top" : "bottom";
      pos = b.x1 + 30 < room.width ? b.x1 : b.x0;
      length = b.y1 - b.y0;
    } else if (b.x0 < 30 || room.width - b.x1 < 30) {
      wall = b.x0 < 30 ? "left" : "right";
      pos = b.y1 + 30 < room.length ? b.y1 : b.y0;
      length = b.x1 - b.x0;
    }
  }
  const pt: Partition = {
    id,
    kind,
    wall,
    pos,
    length,
    height: height ?? (kind === "glass" ? 2000 : room.height),
    thickness: kind === "glass" ? 10 : 100,
  };
  return { ...plan, partitions: [...plan.partitions, clampPartition(room, pt)] };
}

export function movePartitionTo(plan: Plan, id: string, p: Vec): Plan {
  const wall = nearestWall(plan.room, p);
  return mapPartition(plan, id, (pt) => ({ ...pt, wall, pos: isHorizontal(wall) ? p[0] : p[1] }));
}

export function updatePartition(
  plan: Plan,
  id: string,
  patch: Partial<Omit<Partition, "id" | "kind">>,
): Plan {
  return mapPartition(plan, id, (pt) => ({ ...pt, ...patch }));
}

export function removePartition(plan: Plan, id: string): Plan {
  return { ...plan, partitions: plan.partitions.filter((pt) => pt.id !== id) };
}

// ---- swapping products ----

/**
 * Replace an item with another product in the same spot (e.g. a "WC (from photo)" stand-in with
 * a real WC). Keeps its id (so joined units stay joined), position and turn; if it was flat on a
 * wall it stays flat on that wall. The height goes back to the new product's suggestion.
 */
export function swapProduct(
  plan: Plan,
  id: string,
  p: Pick<Product, "id" | "code" | "name" | "category" | "mount" | "sizeMm"> &
    Partial<Pick<Product, "originRule" | "part">>,
): Plan {
  const { room } = plan;
  return mapItem(plan, id, (old) => {
    const wall = wallBehind(room, old, 30);
    const { w, d } = footprintOf(p);
    const next: PlacedItem = {
      id: old.id,
      kind: "product",
      productId: p.id,
      code: p.code,
      name: p.name,
      category: p.category,
      mount: p.mount,
      originRule: p.originRule,
      part: p.part,
      h: p.sizeMm.h,
      elevation: null,
      w,
      d,
      rot: old.rot,
      x: old.x,
      y: old.y,
    };
    if (!wall) return clampItem(room, next, false);
    const flat = flushToWall(room, next, wall);
    return clampItem(
      room,
      isHorizontal(wall) ? { ...flat, x: old.x } : { ...flat, y: old.y },
      false,
    );
  });
}
