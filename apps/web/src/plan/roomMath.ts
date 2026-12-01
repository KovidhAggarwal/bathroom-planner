import type { PublicProduct } from "@bp/catalog-schema";
import {
  isHorizontal,
  itemElevation,
  openingSpan,
  rotDims,
  wallLength,
  type PlacedItem,
  type Plan,
  type WallSide,
} from "@bp/planner-core";

/** Pure helpers for the 3D room (tested). World units are metres: x = plan x, z = plan y, y = up. */

export const M = (mm: number) => mm / 1000;

export interface Box {
  /** centre, metres */
  c: [number, number, number];
  /** size, metres */
  s: [number, number, number];
}

/** Solid wall pieces for one wall, leaving gaps for its doors and windows. */
export function wallPieces(plan: Plan, wall: WallSide): Box[] {
  const { room } = plan;
  const T = room.wallThickness;
  const H = room.height;
  const len = wallLength(room, wall);
  const ops = plan.openings.filter((o) => o.wall === wall);
  const cuts = new Set<number>([0, len]);
  for (const o of ops) {
    const [a, b] = openingSpan(o);
    cuts.add(Math.max(0, Math.min(len, a)));
    cuts.add(Math.max(0, Math.min(len, b)));
  }
  const xs = [...cuts].sort((p, q) => p - q);
  const out: Box[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const u0 = xs[i]!;
    const u1 = xs[i + 1]!;
    if (u1 - u0 < 0.5) continue;
    const mid = (u0 + u1) / 2;
    const o = ops.find((op) => {
      const [a, b] = openingSpan(op);
      return mid > a && mid < b;
    });
    const spans: [number, number][] = !o
      ? [[0, H]]
      : o.type === "door"
        ? [[Math.min(o.height, H), H]]
        : [
            [0, Math.min(o.sill, H)],
            [Math.min(o.sill + o.height, H), H],
          ];
    for (const [y0, y1] of spans) {
      if (y1 - y0 < 0.5) continue;
      out.push(pieceBox(plan, wall, u0, u1, y0, y1, T));
    }
  }
  return out;
}

function pieceBox(
  plan: Plan,
  wall: WallSide,
  u0: number,
  u1: number,
  y0: number,
  y1: number,
  T: number,
): Box {
  const { width: W, length: L } = plan.room;
  const along = (u0 + u1) / 2;
  const cy = M((y0 + y1) / 2);
  const sy = M(y1 - y0);
  switch (wall) {
    case "top":
      return { c: [M(along), cy, M(-T / 2)], s: [M(u1 - u0), sy, M(T)] };
    case "bottom":
      return { c: [M(along), cy, M(L + T / 2)], s: [M(u1 - u0), sy, M(T)] };
    case "left":
      return { c: [M(-T / 2), cy, M(along)], s: [M(T), sy, M(u1 - u0)] };
    case "right":
      return { c: [M(W + T / 2), cy, M(along)], s: [M(T), sy, M(u1 - u0)] };
  }
}

/** Should this wall fade, seen from a camera at (cx, cz) metres? Yes when the camera is outside it. */
export function wallFaces(plan: Plan, wall: WallSide, cx: number, cz: number): boolean {
  switch (wall) {
    case "top":
      return cz < 0;
    case "bottom":
      return cz > M(plan.room.length);
    case "left":
      return cx < 0;
    case "right":
      return cx > M(plan.room.width);
  }
}

/** Plan rotation (degrees) to a three.js Y rotation (radians). rot 90 turns the back (-Z) to +X. */
export const yRotation = (rot: number) => (-rot * Math.PI) / 180;

/**
 * Where to put a product's GLB so its footprint centre lands on the plan item's centre
 * and its Y=0 sits at the item's elevation. Works for every origin rule, because it uses the
 * model's own measured box.
 */
export function modelPlacement(it: PlacedItem, p: PublicProduct | undefined) {
  const ry = yRotation(it.rot);
  const y = M(itemElevation(it));
  if (!p) return { position: [M(it.x), y, M(it.y)] as [number, number, number], rotationY: ry };
  const { min, max } = p.model.bboxMm;
  const lx = M((min[0] + max[0]) / 2);
  const lz = M((min[2] + max[2]) / 2);
  // rotate the local centre offset by ry about Y (three.js convention)
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  const ox = lx * c + lz * s;
  const oz = -lx * s + lz * c;
  return { position: [M(it.x) - ox, y, M(it.y) - oz] as [number, number, number], rotationY: ry };
}

/** World box of an item (for the selection outline). */
export function itemBox(it: PlacedItem, p: PublicProduct | undefined): Box {
  const [bw, bd] = rotDims(it);
  const elev = M(itemElevation(it));
  let y0 = elev;
  let y1 = elev + M(it.kind === "product" ? (it.h ?? 100) : 20);
  if (p) {
    y0 = elev + M(p.model.bboxMm.min[1]);
    y1 = elev + M(p.model.bboxMm.max[1]);
  }
  if (it.kind === "shower-area") {
    y0 = 0;
    y1 = 0.03;
  }
  return { c: [M(it.x), (y0 + y1) / 2, M(it.y)], s: [M(bw), Math.max(0.01, y1 - y0), M(bd)] };
}

/** How dragging an item in 3D moves it: along the walls (and up/down), or across the floor. */
export const dragsOnWall = (it: PlacedItem) => it.kind === "product" && it.mount === "wall";

/**
 * Hit a pointer ray against the inside faces of the room's walls. Returns the wall, the spot along
 * it (mm) and the height (mm), or null. Only faces seen from the inside count.
 */
export function hitWalls(
  plan: Plan,
  o: [number, number, number],
  d: [number, number, number],
): { wall: WallSide; along: number; height: number } | null {
  const W = M(plan.room.width);
  const L = M(plan.room.length);
  const H = M(plan.room.height);
  const planes: { wall: WallSide; axis: 0 | 2; at: number; inward: number }[] = [
    { wall: "top", axis: 2, at: 0, inward: 1 },
    { wall: "bottom", axis: 2, at: L, inward: -1 },
    { wall: "left", axis: 0, at: 0, inward: 1 },
    { wall: "right", axis: 0, at: W, inward: -1 },
  ];
  let best: { t: number; wall: WallSide; p: [number, number, number] } | null = null;
  for (const pl of planes) {
    const dv = d[pl.axis];
    if (dv * pl.inward >= 0) continue; // seeing this wall from behind
    const t = (pl.at - o[pl.axis]) / dv;
    if (t <= 0) continue;
    const p: [number, number, number] = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
    const e = 1e-6;
    if (p[0] < -e || p[0] > W + e || p[2] < -e || p[2] > L + e || p[1] < -e || p[1] > H + e)
      continue;
    if (!best || t < best.t) best = { t, wall: pl.wall, p };
  }
  if (!best) return null;
  return {
    wall: best.wall,
    along: (isHorizontal(best.wall) ? best.p[0] : best.p[2]) * 1000,
    height: best.p[1] * 1000,
  };
}

/** Hit a pointer ray against a flat floor-level plane at height y (m). Returns plan mm. */
export function hitFloor(
  o: [number, number, number],
  d: [number, number, number],
  y: number,
): [number, number] | null {
  if (Math.abs(d[1]) < 1e-9) return null;
  const t = (y - o[1]) / d[1];
  if (t <= 0) return null;
  return [(o[0] + d[0] * t) * 1000, (o[2] + d[2] * t) * 1000];
}
