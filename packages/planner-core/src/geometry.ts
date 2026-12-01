import type { Opening, PlacedItem, Room, Rotation, WallSide } from "./project";

export type Vec = [number, number];
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const WALLS: readonly WallSide[] = ["top", "right", "bottom", "left"];

export const r10 = (v: number) => Math.round(v / 10) * 10;
export const clamp = (v: number, lo: number, hi: number) =>
  lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));

/** Footprint size on the plan after rotation. */
export function rotDims(it: Pick<PlacedItem, "w" | "d" | "rot">): Vec {
  return it.rot % 180 === 0 ? [it.w, it.d] : [it.d, it.w];
}

export function bbox(it: Pick<PlacedItem, "x" | "y" | "w" | "d" | "rot">): Rect {
  const [bw, bh] = rotDims(it);
  return { x0: it.x - bw / 2, y0: it.y - bh / 2, x1: it.x + bw / 2, y1: it.y + bh / 2 };
}

/** Item-local point (lx across, ly from centre towards the front) to plan coordinates. */
export function toWorld(it: Pick<PlacedItem, "x" | "y" | "rot">, lx: number, ly: number): Vec {
  const r = (it.rot * Math.PI) / 180;
  const c = Math.round(Math.cos(r));
  const s = Math.round(Math.sin(r));
  return [it.x + lx * c - ly * s, it.y + lx * s + ly * c];
}

export function localRect(
  it: Pick<PlacedItem, "x" | "y" | "rot">,
  lx0: number,
  ly0: number,
  lx1: number,
  ly1: number,
): Rect {
  const a = toWorld(it, lx0, ly0);
  const b = toWorld(it, lx1, ly1);
  return {
    x0: Math.min(a[0], b[0]),
    y0: Math.min(a[1], b[1]),
    x1: Math.max(a[0], b[0]),
    y1: Math.max(a[1], b[1]),
  };
}

export function overlap(a: Rect, b: Rect, tol = 1): boolean {
  return a.x0 < b.x1 - tol && b.x0 < a.x1 - tol && a.y0 < b.y1 - tol && b.y0 < a.y1 - tol;
}

export function contains(a: Rect, p: Vec): boolean {
  return p[0] >= a.x0 && p[0] <= a.x1 && p[1] >= a.y0 && p[1] <= a.y1;
}

export function insideRoom(r: Rect, room: Room, tol = 1): boolean {
  return r.x0 >= -tol && r.y0 >= -tol && r.x1 <= room.width + tol && r.y1 <= room.length + tol;
}

export const isHorizontal = (w: WallSide) => w === "top" || w === "bottom";
export const wallLength = (room: Room, w: WallSide) => (isHorizontal(w) ? room.width : room.length);
/** Room depth measured away from a wall. */
export const depthFrom = (room: Room, w: WallSide) => (isHorizontal(w) ? room.length : room.width);

/** Point on a wall's inside face, `s` mm along it from its start. */
export function wallPoint(room: Room, w: WallSide, s: number): Vec {
  switch (w) {
    case "top":
      return [s, 0];
    case "right":
      return [room.width, s];
    case "bottom":
      return [s, room.length];
    case "left":
      return [0, s];
  }
}

export const along = (w: WallSide): Vec => (isHorizontal(w) ? [1, 0] : [0, 1]);
export function inward(w: WallSide): Vec {
  switch (w) {
    case "top":
      return [0, 1];
    case "right":
      return [-1, 0];
    case "bottom":
      return [0, -1];
    case "left":
      return [1, 0];
  }
}

/** Rotation that puts an item's back against a wall. */
export const ROT_FOR_WALL: Record<WallSide, Rotation> = {
  top: 0,
  right: 90,
  bottom: 180,
  left: 270,
};

/** Which wall a point is closest to. */
export function nearestWall(room: Room, p: Vec): WallSide {
  const d: Record<WallSide, number> = {
    top: Math.abs(p[1]),
    bottom: Math.abs(p[1] - room.length),
    left: Math.abs(p[0]),
    right: Math.abs(p[0] - room.width),
  };
  return WALLS.reduce((best, w) => (d[w] < d[best] ? w : best), "top" as WallSide);
}

/** Wall an item's back is against, if it is flush with one (within tol mm). */
export function wallBehind(room: Room, it: PlacedItem, tol = 5): WallSide | null {
  const b = bbox(it);
  const back: Record<Rotation, [WallSide, number]> = {
    0: ["top", b.y0],
    90: ["right", room.width - b.x1],
    180: ["bottom", room.length - b.y1],
    270: ["left", b.x0],
  };
  const [w, gap] = back[it.rot];
  return Math.abs(gap) <= tol ? w : null;
}

export const openingSpan = (o: Opening): Vec => [o.pos - o.width / 2, o.pos + o.width / 2];

/** Door swing: hinge point, the closed-leaf direction, the inward direction, and the square it sweeps. */
export function doorSwing(room: Room, o: Opening) {
  const a0 = along(o.wall);
  const n = inward(o.wall);
  const start = o.hinge !== "end";
  const H = wallPoint(room, o.wall, start ? o.pos - o.width / 2 : o.pos + o.width / 2);
  const a: Vec = start ? a0 : [-a0[0], -a0[1]];
  const w = o.width;
  const pts: Vec[] = [
    H,
    [H[0] + a[0] * w, H[1] + a[1] * w],
    [H[0] + n[0] * w, H[1] + n[1] * w],
    [H[0] + (a[0] + n[0]) * w, H[1] + (a[1] + n[1]) * w],
  ];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const zone: Rect = {
    x0: Math.min(...xs),
    y0: Math.min(...ys),
    x1: Math.max(...xs),
    y1: Math.max(...ys),
  };
  return { H, a, n, w, zone };
}
