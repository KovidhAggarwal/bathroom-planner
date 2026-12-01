import {
  ROOM_LIMITS,
  clamp,
  clampPlan,
  flushToWall,
  isHorizontal,
  nearestWall,
  r10,
  samplePlan,
  type Opening,
  type PhotoMeasure,
  type PhotoPt,
  type PlacedItem,
  type Plan,
  type ProductItem,
  type WallSide,
} from "@bp/planner-core";
import { applyH, inv3, solveH, type Mat3, type Pt } from "./homography";

/**
 * Measure a bathroom from one photo (port of the prototype's "Measure it yourself": msSolve,
 * msRoom, msBuild). The floor is a flat plane; 4 tapped tile corners of known size give a
 * homography photo-pixel → floor-mm. Pure and tested.
 */

type V = [number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1]];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1]];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1];
const len = (a: V) => Math.hypot(a[0], a[1]);
const unit = (a: V): V => mul(a, 1 / (len(a) || 1));

export interface Floor {
  /** photo pixel → floor mm */
  H: Mat3;
  Hi: Mat3;
  /** sign of w for points on the visible floor (to reject points above the horizon) */
  ws: number;
}

/** Floor homography from 4 tapped corners of a block of nx × ny tiles (taps may go round either way). */
export function solveFloor(m: Pick<PhotoMeasure, "calib" | "tile" | "nx" | "ny">): Floor | null {
  if (m.calib.length < 4) return null;
  const q = m.calib as Pt[];
  const s1 = m.tile.w * m.nx;
  const s2 = m.tile.h * m.ny;
  // keep the floor un-mirrored whichever way round the taps went
  const area = q.reduce((a, p, i) => {
    const n = q[(i + 1) % 4]!;
    return a + p[0] * n[1] - n[0] * p[1];
  }, 0);
  const dst: Pt[] =
    area >= 0
      ? [
          [0, 0],
          [s1, 0],
          [s1, s2],
          [0, s2],
        ]
      : [
          [0, 0],
          [0, s1],
          [s2, s1],
          [s2, 0],
        ];
  const H = solveH(q, dst);
  const Hi = H && inv3(H);
  if (!H || !Hi) return null;
  const c: Pt = [(q[0]![0] + q[2]![0]) / 2, (q[0]![1] + q[2]![1]) / 2];
  return { H, Hi, ws: Math.sign(applyH(H, c)[2]) || 1 };
}

/** Floor mm for a photo point, or null if it is not on the visible floor (above the horizon). */
export function floorPoint(f: Floor, p: PhotoPt): V | null {
  const r = applyH(f.H, p);
  if (r[2] * f.ws <= 0 || !Number.isFinite(r[0]) || !Number.isFinite(r[1])) return null;
  return [r[0], r[1]];
}

export interface RoomFrame {
  /** inside width (far wall, left to right) and length (far wall to near wall), mm */
  W: number;
  L: number;
  /** floor mm → plan mm (origin = far-left corner, far wall = the plan's top wall) */
  toPlan: (p: V) => V;
}

/** The room from the 4 floor corners (far-left, far-right, near-right, near-left), or 2 far corners + length. */
export function roomFrame(
  f: Floor,
  m: Pick<PhotoMeasure, "corners" | "nearVisible" | "lengthMm">,
  imageSize?: { width: number; height: number },
): RoomFrame | null {
  const need = m.nearVisible ? 4 : 2;
  if (m.corners.length < need) return null;
  const pts = m.corners.slice(0, need).map((p) => floorPoint(f, p));
  if (pts.some((p) => !p)) return null;
  const [FL, FR, NR, NL] = pts as V[];
  const real = m.nearVisible;
  const ex = unit(real ? add(sub(FR!, FL!), sub(NR!, NL!)) : sub(FR!, FL!));
  let ey: V = [-ex[1], ex[0]];
  // the near side must be "down" the plan; with 2 corners, the camera side is near
  const nearRef = real
    ? mul(add(NL!, NR!), 0.5)
    : imageSize
      ? floorPoint(f, [imageSize.width / 2, imageSize.height * 0.98])
      : null;
  const farMid = mul(add(FL!, FR!), 0.5);
  if (nearRef && dot(sub(nearRef, farMid), ey) < 0) ey = mul(ey, -1);
  const W = real ? (len(sub(FR!, FL!)) + len(sub(NR!, NL!))) / 2 : len(sub(FR!, FL!));
  const L = real ? (dot(sub(NL!, FL!), ey) + dot(sub(NR!, FR!), ey)) / 2 : m.lengthMm;
  const toPlan = (P: V): V => {
    const d = sub(P, FL!);
    return [dot(d, ex), dot(d, ey)];
  };
  return { W, L, toPlan };
}

export interface PhotoResult {
  room: { width: number; length: number };
  /** plan mm of each mark (centre for 1 tap; both ends for 2 taps) */
  marks: Partial<Record<keyof PhotoMeasure["marks"], V[]>>;
}

/** Everything measurable from one photo, in plan mm. Null until the tiles and corners are marked. */
export function measurePhoto(
  m: PhotoMeasure,
  imageSize?: { width: number; height: number },
): PhotoResult | null {
  const f = solveFloor(m);
  if (!f) return null;
  const g = roomFrame(f, m, imageSize);
  if (!g) return null;
  const marks: PhotoResult["marks"] = {};
  for (const [k, pts] of Object.entries(m.marks) as [keyof PhotoMeasure["marks"], PhotoPt[]][]) {
    if (!pts?.length) continue;
    const pp = pts.map((p) => floorPoint(f, p));
    if (pp.some((p) => !p)) continue;
    marks[k] = (pp as V[]).map(g.toPlan);
  }
  return { room: { width: g.W, length: g.L }, marks };
}

// ---------------- building a plan ----------------

/** Typical sizes for things found on a photo, before the real product is chosen. */
export const PLACEHOLDERS = {
  wc: {
    name: "WC (from photo)",
    category: "wc",
    mount: "floor",
    originRule: "floor-centre",
    w: 380,
    d: 650,
    h: 400,
  },
  basin: {
    name: "Basin (from photo)",
    category: "basin",
    mount: "wall",
    originRule: "wall-back-bottom-centre",
    w: 500,
    d: 420,
    h: 180,
  },
} as const;

function placeholder(
  kind: keyof typeof PLACEHOLDERS,
  id: string,
  x: number,
  y: number,
): ProductItem {
  const p = PLACEHOLDERS[kind];
  return {
    id,
    kind: "product",
    productId: "",
    code: "",
    name: p.name,
    category: p.category,
    mount: p.mount,
    originRule: p.originRule,
    h: p.h,
    elevation: null,
    placeholder: true,
    w: p.w,
    d: p.d,
    rot: 0,
    x,
    y,
  };
}

const alongOf = (w: WallSide, p: V) => (isHorizontal(w) ? p[0] : p[1]);

/**
 * Turn a measured photo into a new Plan: room size, door, window, shower area, WC and basin
 * stand-ins (to swap for real products), and the FIXED soil pipe and drain.
 */
export function planFromPhoto(
  r: PhotoResult,
  newId: (kind: string) => string,
  height = 2700,
): Plan {
  const base = samplePlan();
  const room = {
    ...base.room,
    height,
    width: r10(clamp(r.room.width, ROOM_LIMITS.width[0], ROOM_LIMITS.width[1])),
    length: r10(clamp(r.room.length, ROOM_LIMITS.length[0], ROOM_LIMITS.length[1])),
  };
  const plan: Plan = {
    room,
    openings: [],
    soil: null,
    drain: null,
    items: [],
    partitions: [],
    groups: [],
  };
  const wallOf = (p: V) => nearestWall(room, p);
  const m = r.marks;

  const opening = (pts: V[] | undefined, type: Opening["type"]): Opening | null => {
    if (!pts || pts.length < 2) return null;
    const c = mul(add(pts[0]!, pts[1]!), 0.5);
    const w = wallOf(c);
    const width = Math.abs(alongOf(w, pts[0]!) - alongOf(w, pts[1]!));
    return type === "door"
      ? {
          id: newId("door"),
          type,
          wall: w,
          pos: alongOf(w, c),
          width: clamp(width, 600, 1200),
          height: 2100,
          sill: 0,
          hinge: "start",
        }
      : {
          id: newId("window"),
          type,
          wall: w,
          pos: alongOf(w, c),
          width: clamp(width, 300, 2000),
          height: 600,
          sill: 1500,
          hinge: "start",
        };
  };
  const door = opening(m.door, "door");
  const win = opening(m.window, "window");
  if (door) plan.openings.push(door);
  if (win) plan.openings.push(win);

  if (m.shower && m.shower.length === 2) {
    const [a, b] = m.shower as [V, V];
    let x0 = Math.min(a[0], b[0]);
    let x1 = Math.max(a[0], b[0]);
    let y0 = Math.min(a[1], b[1]);
    let y1 = Math.max(a[1], b[1]);
    if (x0 < 250) x0 = 0;
    if (room.width - x1 < 250) x1 = room.width;
    if (y0 < 250) y0 = 0;
    if (room.length - y1 < 250) y1 = room.length;
    const w = clamp(x1 - x0, 600, 3000);
    const d = clamp(y1 - y0, 600, 3000);
    plan.items.push({
      id: newId("shower"),
      kind: "shower-area",
      w,
      d,
      rot: 0,
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
    });
  }

  let wcItem: PlacedItem | null = null;
  for (const k of ["wc", "basin"] as const) {
    const p = m[k]?.[0];
    if (!p) continue;
    // stand-in at the tapped spot, back against the nearest wall
    const it = flushToWall(room, placeholder(k, newId(k), p[0], p[1]), wallOf(p));
    const placed = isHorizontal(wallOf(p)) ? { ...it, x: p[0] } : { ...it, y: p[1] };
    plan.items.push(placed);
    if (k === "wc") wcItem = placed;
  }

  if (m.drain?.[0]) plan.drain = { x: m.drain[0][0], y: m.drain[0][1] };
  if (m.soil?.[0]) {
    const w = wallOf(m.soil[0]);
    plan.soil = { wall: w, pos: alongOf(w, m.soil[0]) };
  } else if (wcItem) {
    // the WC sits on the soil pipe: put it behind the WC
    const back: Record<number, WallSide> = { 0: "top", 90: "right", 180: "bottom", 270: "left" };
    const w = back[wcItem.rot]!;
    plan.soil = { wall: w, pos: isHorizontal(w) ? wcItem.x : wcItem.y };
  }
  return clampPlan(plan);
}
