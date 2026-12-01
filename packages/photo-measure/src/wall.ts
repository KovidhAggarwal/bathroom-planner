import {
  ROOM_LIMITS,
  clamp,
  clampPlan,
  flushToWall,
  isHorizontal,
  r10,
  samplePlan,
  wallBehind,
  type Opening,
  type PhotoMeasure,
  type PhotoPt,
  type Plan,
  type ProductItem,
  type WallSide,
} from "@bp/planner-core";
import { applyH, inv3, solveH, type Mat3, type Pt } from "./homography";
import { PLACEHOLDERS, measurePhoto, planFromPhoto } from "./measure";

/**
 * Wall mode: measure one wall from a close-up photo. A wall is a flat plane, so 4 tapped corners
 * of a block of wall tiles of known size give an exact photo-pixel → wall-mm map
 * (u = across the wall, v = down). Heights are measured up from the floor line.
 */

export interface WallFrame {
  H: Mat3;
  Hi: Mat3;
}

/** Wall homography from 4 tile-block corners tapped top-left, top-right, bottom-right, bottom-left. */
export function solveWall(m: Pick<PhotoMeasure, "calib" | "tile" | "nx" | "ny">): WallFrame | null {
  if (m.calib.length < 4) return null;
  const s1 = m.tile.w * m.nx;
  const s2 = m.tile.h * m.ny;
  const H = solveH(m.calib as Pt[], [
    [0, 0],
    [s1, 0],
    [s1, s2],
    [0, s2],
  ]);
  const Hi = H && inv3(H);
  return H && Hi ? { H, Hi } : null;
}

const uv = (f: WallFrame, p: PhotoPt): [number, number] => {
  const r = applyH(f.H, p);
  return [r[0], r[1]];
};

/** What one wall photo tells us, in mm: along = from the wall's LEFT end (as seen in the photo). */
export interface WallResult {
  wall: WallSide;
  width: number;
  wc?: { along: number };
  basin?: { along: number; rim: number };
  shower?: { a0: number; a1: number };
  door?: { a0: number; a1: number; top: number };
  window?: { a0: number; a1: number; sill: number; top: number };
  soil?: { along: number };
}

export function measureWall(m: PhotoMeasure): WallResult | null {
  if (m.mode !== "wall" || !m.wall || m.wallEnds.length < 2) return null;
  const f = solveWall(m);
  if (!f) return null;
  const [L, R] = m.wallEnds.map((p) => uv(f, p)) as [[number, number], [number, number]];
  const left = Math.min(L[0], R[0]);
  const width = Math.abs(R[0] - L[0]);
  const floorV = (L[1] + R[1]) / 2; // the floor line, in wall mm (v grows downwards)
  const at = (p: PhotoPt) => {
    const [u, v] = uv(f, p);
    return { along: u - left, height: floorV - v };
  };
  const res: WallResult = { wall: m.wall, width };
  const mk = m.marks;
  if (mk.wc?.[0]) res.wc = { along: at(mk.wc[0]).along };
  if (mk.basin?.[0]) {
    const b = at(mk.basin[0]);
    res.basin = { along: b.along, rim: b.height };
  }
  if (mk.shower?.length === 2) {
    const [a, b] = mk.shower.map(at) as [ReturnType<typeof at>, ReturnType<typeof at>];
    res.shower = { a0: Math.min(a.along, b.along), a1: Math.max(a.along, b.along) };
  }
  if (mk.door?.length === 2) {
    const [a, b] = mk.door.map(at) as [ReturnType<typeof at>, ReturnType<typeof at>];
    res.door = {
      a0: Math.min(a.along, b.along),
      a1: Math.max(a.along, b.along),
      top: Math.max(a.height, b.height),
    };
  }
  if (mk.window?.length === 2) {
    const [a, b] = mk.window.map(at) as [ReturnType<typeof at>, ReturnType<typeof at>];
    res.window = {
      a0: Math.min(a.along, b.along),
      a1: Math.max(a.along, b.along),
      sill: Math.min(a.height, b.height),
      top: Math.max(a.height, b.height),
    };
  }
  if (mk.soil?.[0]) res.soil = { along: at(mk.soil[0]).along };
  return res;
}

/**
 * Where "along from the photo's left end" lands on the plan wall. Standing in the room facing
 * the wall: facing the top wall, its left end is the plan's left side; facing the right wall,
 * its left end is the top; facing the bottom wall, the right side; facing the left wall, the bottom.
 */
export function planAlong(wall: WallSide, along: number, wallLen: number): number {
  return wall === "top" || wall === "right" ? along : wallLen - along;
}

export interface BuildInput {
  measures: PhotoMeasure[];
  imageSizes?: ({ width: number; height: number } | undefined)[];
  /** Used when no photo measures that side of the room. */
  fallback: { width: number; length: number };
  height?: number;
}

/**
 * One plan from all photos: a floor photo (if any) gives the whole room; wall photos give the
 * width/length of their walls and what is on them (door, window, WC, basin with its height,
 * shower, soil pipe). Missing sizes come from `fallback`.
 */
export function planFromPhotos(input: BuildInput, newId: (kind: string) => string): Plan | null {
  const floorIdx = input.measures.findIndex(
    (m, i) => m.mode !== "wall" && measurePhoto(m, input.imageSizes?.[i]),
  );
  const floorRes =
    floorIdx >= 0 ? measurePhoto(input.measures[floorIdx]!, input.imageSizes?.[floorIdx]) : null;
  const walls = input.measures.map(measureWall).filter((w): w is WallResult => !!w);
  if (!floorRes && !walls.length) return null;

  const sideLen = (sides: WallSide[]) => {
    const ws = walls.filter((w) => sides.includes(w.wall)).map((w) => w.width);
    return ws.length ? ws.reduce((a, b) => a + b, 0) / ws.length : null;
  };
  const W = floorRes?.room.width ?? sideLen(["top", "bottom"]) ?? input.fallback.width;
  const L = floorRes?.room.length ?? sideLen(["left", "right"]) ?? input.fallback.length;

  let plan: Plan = floorRes
    ? planFromPhoto(floorRes, newId, input.height)
    : {
        ...samplePlan(),
        room: {
          ...samplePlan().room,
          height: input.height ?? 2700,
          width: r10(clamp(W, ROOM_LIMITS.width[0], ROOM_LIMITS.width[1])),
          length: r10(clamp(L, ROOM_LIMITS.length[0], ROOM_LIMITS.length[1])),
        },
        openings: [],
        soil: null,
        drain: null,
        items: [],
        partitions: [],
        groups: [],
      };
  const room = plan.room;
  const has = (cat: string) => plan.items.some((i) => i.kind === "product" && i.category === cat);

  for (const w of walls) {
    const len = isHorizontal(w.wall) ? room.width : room.length;
    // scale this photo's along-the-wall mm to the plan wall (they differ slightly between photos)
    const k = w.width > 0 ? len / w.width : 1;
    const A = (along: number) => planAlong(w.wall, along * k, len);
    const span = (a0: number, a1: number) => {
      const p0 = A(a0);
      const p1 = A(a1);
      return { pos: (p0 + p1) / 2, width: Math.abs(p1 - p0) };
    };
    const push = (o: Opening) => {
      plan = {
        ...plan,
        openings: [...plan.openings.filter((x) => !(x.type === o.type && x.wall === o.wall)), o],
      };
    };
    if (w.door) {
      const s = span(w.door.a0, w.door.a1);
      push({
        id: newId("door"),
        type: "door",
        wall: w.wall,
        pos: s.pos,
        width: clamp(s.width, 600, 1200),
        height: clamp(w.door.top, 1800, 2400),
        sill: 0,
        hinge: "start",
      });
    }
    if (w.window) {
      const s = span(w.window.a0, w.window.a1);
      push({
        id: newId("window"),
        type: "window",
        wall: w.wall,
        pos: s.pos,
        width: clamp(s.width, 300, 2000),
        height: clamp(w.window.top - w.window.sill, 300, 2000),
        sill: clamp(w.window.sill, 0, 2500),
        hinge: "start",
      });
    }
    const stand = (kind: "wc" | "basin", along: number, elevation: number | null) => {
      const p = PLACEHOLDERS[kind];
      const it: ProductItem = {
        id: newId(kind),
        kind: "product",
        productId: "",
        code: "",
        name: p.name,
        category: p.category,
        mount: p.mount,
        originRule: p.originRule,
        h: p.h,
        elevation,
        placeholder: true,
        w: p.w,
        d: p.d,
        rot: 0,
        x: room.width / 2,
        y: room.length / 2,
      };
      const flat = flushToWall(room, it, w.wall);
      const a = A(along);
      plan = {
        ...plan,
        items: [...plan.items, isHorizontal(w.wall) ? { ...flat, x: a } : { ...flat, y: a }],
      };
    };
    if (w.wc && !has("wc")) stand("wc", w.wc.along, null);
    // the basin's rim was tapped: its bottom is rim minus the stand-in's height
    if (w.basin && !has("basin"))
      stand("basin", w.basin.along, Math.max(0, Math.round(w.basin.rim - PLACEHOLDERS.basin.h)));
    if (w.shower && !plan.items.some((i) => i.kind === "shower-area")) {
      const s = span(w.shower.a0, w.shower.a1);
      const depth = 900;
      const across = clamp(s.width, 600, 3000);
      const rect = {
        top: { x: s.pos, y: depth / 2, w: across, d: depth },
        bottom: { x: s.pos, y: room.length - depth / 2, w: across, d: depth },
        left: { x: depth / 2, y: s.pos, w: depth, d: across },
        right: { x: room.width - depth / 2, y: s.pos, w: depth, d: across },
      }[w.wall];
      plan = {
        ...plan,
        items: [...plan.items, { id: newId("shower"), kind: "shower-area", rot: 0, ...rect }],
      };
    }
    if (w.soil) plan = { ...plan, soil: { wall: w.wall, pos: A(w.soil.along) } };
  }

  // the WC sits on the soil pipe: if nobody marked it, put it behind the WC
  if (!plan.soil) {
    const wc = plan.items.find((i) => i.kind === "product" && i.category === "wc");
    const back = wc && wallBehind(room, wc);
    if (wc && back) plan = { ...plan, soil: { wall: back, pos: isHorizontal(back) ? wc.x : wc.y } };
  }
  return clampPlan(plan);
}
