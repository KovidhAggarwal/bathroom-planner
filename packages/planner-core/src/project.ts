import { z } from "zod";
import { Category, Mount, OriginRule, Part } from "@bp/catalog-schema";

/**
 * Plan coordinates, all in mm:
 *   origin = inside corner where the "top" and "left" walls meet,
 *   x grows to the right (along the room's width), y grows down (along its length).
 * In 3D later: plan x -> world x, plan y -> world z, height -> world y.
 */
export const WallSide = z.enum(["top", "right", "bottom", "left"]);
export type WallSide = z.infer<typeof WallSide>;

/** Item rotation in 90° steps. 0 = back against the top wall, front facing down the plan (+y). */
export const Rotation = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
export type Rotation = z.infer<typeof Rotation>;

export const ROOM_LIMITS = {
  width: [1000, 6000],
  length: [1000, 8000],
  height: [2100, 4000],
  wallThickness: [75, 300],
} as const;

const between = (lim: readonly [number, number]) => z.number().min(lim[0]).max(lim[1]);

export const Room = z.object({
  width: between(ROOM_LIMITS.width),
  length: between(ROOM_LIMITS.length),
  height: between(ROOM_LIMITS.height),
  wallThickness: between(ROOM_LIMITS.wallThickness),
});
export type Room = z.infer<typeof Room>;

/** A door or window in one of the four walls. `pos` is the centre, measured along the wall from its start (left or top end). */
export const Opening = z.object({
  id: z.string().min(1),
  type: z.enum(["door", "window"]),
  wall: WallSide,
  pos: z.number(),
  width: z.number().min(300).max(3000),
  height: z.number().min(300).max(3000),
  /** Height of the bottom edge above the floor (0 for doors). */
  sill: z.number().min(0).max(3000),
  /** Doors: which end of the opening the hinge is at (start = left/top end). Opens into the room. */
  hinge: z.enum(["start", "end"]),
});
export type Opening = z.infer<typeof Opening>;

/** The existing WC soil pipe, at the foot of a wall. */
export const SoilPipe = z.object({ wall: WallSide, pos: z.number() });
export type SoilPipe = z.infer<typeof SoilPipe>;

/** The existing floor drain. */
export const FloorDrain = z.object({ x: z.number(), y: z.number() });
export type FloorDrain = z.infer<typeof FloorDrain>;

const placement = {
  id: z.string().min(1),
  /** Centre of the footprint on the plan. */
  x: z.number(),
  y: z.number(),
  rot: Rotation,
  /** Footprint before rotation: w = across the front, d = from wall to front. */
  w: z.number().positive(),
  d: z.number().positive(),
};

/**
 * A catalogue product placed in the room. The product's key facts are copied in when it is
 * placed, so a saved design still opens if the product later leaves the catalogue.
 */
export const ProductItem = z.object({
  ...placement,
  kind: z.literal("product"),
  productId: z.string(),
  code: z.string(),
  name: z.string(),
  category: Category,
  mount: Mount,
  /** How the GLB's origin is defined (decides what "elevation" means). */
  originRule: OriginRule.optional(),
  /** A stand-in from a photo ("WC here"): the user still has to choose the real product. */
  placeholder: z.boolean().optional(),
  /** Pedestal-only products are "pedestal" / "half-pedestal". */
  part: Part.optional(),
  /** Product height from the drawing, mm. */
  h: z.number().positive().optional(),
  /**
   * Height of the model's Y=0 above the floor, mm (for a wall basin: its bottom edge; for a tap:
   * the deck it stands on). null = use the suggested height for this kind of product.
   */
  elevation: z.number().min(-1000).max(4000).nullable().default(null),
});
export type ProductItem = z.infer<typeof ProductItem>;

/** The wet area of the shower (shower products are heads and mixers, not trays). */
export const ShowerArea = z.object({ ...placement, kind: z.literal("shower-area") });
export type ShowerArea = z.infer<typeof ShowerArea>;

export const PlacedItem = z.discriminatedUnion("kind", [ProductItem, ShowerArea]);
export type PlacedItem = z.infer<typeof PlacedItem>;

/** What gets drawn and edited: the room and everything in it. */
/**
 * A glass screen or a dividing wall, standing out from one of the room's walls.
 * `pos` = where it meets that wall (mm along it), `length` = how far it reaches into the room.
 */
export const Partition = z.object({
  id: z.string().min(1),
  kind: z.enum(["glass", "wall"]),
  wall: WallSide,
  pos: z.number(),
  length: z.number().min(200).max(8000),
  /** Full height = room height; a half wall is about 1200, a low wall 900. */
  height: z.number().min(300).max(4000),
  thickness: z.number().min(6).max(300),
});
export type Partition = z.infer<typeof Partition>;

/** Items joined into one unit (e.g. a sink: pedestal + basin + tap) that move together. */
export const Group = z.object({
  id: z.string().min(1),
  kind: z.enum(["sink", "set"]),
  ids: z.array(z.string()).min(2),
});
export type Group = z.infer<typeof Group>;

export const Plan = z.object({
  room: Room,
  openings: z.array(Opening),
  soil: SoilPipe.nullable(),
  drain: FloorDrain.nullable(),
  items: z.array(PlacedItem),
  partitions: z.array(Partition).default([]),
  groups: z.array(Group).default([]),
});
export type Plan = z.infer<typeof Plan>;

/** A point on a photo, in the photo's own pixels. */
export const PhotoPt = z.tuple([z.number(), z.number()]);
export type PhotoPt = z.infer<typeof PhotoPt>;

/**
 * What the user (or later the detector) marked on one photo, to measure the room from it.
 * Floor tiles of a known size give the scale; corners are far-left, far-right, near-right, near-left.
 */
export const PhotoMeasure = z.object({
  /**
   * "floor": a photo from the door showing floor tiles (measures the whole room).
   * "wall": a close-up of one wall, measured from its wall tiles (width of that wall + what is on it).
   */
  mode: z.enum(["floor", "wall"]).default("floor"),
  /** Wall mode: which wall of the plan this photo shows. */
  wall: WallSide.optional(),
  /** Wall mode: the wall's left and right ends, tapped where the wall meets the floor. */
  wallEnds: z.array(PhotoPt).max(2).default([]),
  tile: z.object({ w: z.number().min(50).max(3000), h: z.number().min(50).max(3000) }),
  /** How many tiles across / down the 4 calibration taps cover. */
  nx: z.number().int().min(1).max(20),
  ny: z.number().int().min(1).max(20),
  calib: z.array(PhotoPt).max(4),
  corners: z.array(PhotoPt).max(4),
  /** If the near corners are outside the photo: only the 2 far corners + this room length. */
  nearVisible: z.boolean(),
  lengthMm: z.number().min(800).max(8000),
  marks: z
    .object({
      wc: z.array(PhotoPt).max(1),
      basin: z.array(PhotoPt).max(1),
      shower: z.array(PhotoPt).max(2),
      door: z.array(PhotoPt).max(2),
      window: z.array(PhotoPt).max(2),
      drain: z.array(PhotoPt).max(1),
      soil: z.array(PhotoPt).max(1),
    })
    .partial(),
});
export type PhotoMeasure = z.infer<typeof PhotoMeasure>;

export const ProjectPhoto = z.object({
  id: z.string().min(1),
  /** File name in the project's photo folder on the local server. */
  file: z.string().min(1),
  name: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  addedAt: z.string(),
  measure: PhotoMeasure.optional(),
});
export type ProjectPhoto = z.infer<typeof ProjectPhoto>;

/** A customer's bathroom design, as saved. */
export const Project = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  name: z.string().min(1).max(200),
  customer: z.string().max(200),
  notes: z.string().max(5000),
  /** Locked designs can be looked at (2D, 3D, walk inside) but not changed. */
  locked: z.boolean().default(false),
  /** The customer's photos of the bathroom (files live on the local server). */
  photos: z.array(ProjectPhoto).default([]),
  plan: Plan,
  createdAt: z.string(), // ISO
  updatedAt: z.string(), // ISO
});
export type Project = z.infer<typeof Project>;

/** Short info for the "open a design" list. */
export const ProjectSummary = Project.pick({
  id: true,
  name: true,
  customer: true,
  updatedAt: true,
});
export type ProjectSummary = z.infer<typeof ProjectSummary>;
