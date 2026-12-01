import { z } from "zod";
import { Category, Mount } from "@bp/catalog-schema";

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
});
export type ProductItem = z.infer<typeof ProductItem>;

/** The wet area of the shower (shower products are heads and mixers, not trays). */
export const ShowerArea = z.object({ ...placement, kind: z.literal("shower-area") });
export type ShowerArea = z.infer<typeof ShowerArea>;

export const PlacedItem = z.discriminatedUnion("kind", [ProductItem, ShowerArea]);
export type PlacedItem = z.infer<typeof PlacedItem>;

/** What gets drawn and edited: the room and everything in it. */
export const Plan = z.object({
  room: Room,
  openings: z.array(Opening),
  soil: SoilPipe.nullable(),
  drain: FloorDrain.nullable(),
  items: z.array(PlacedItem),
});
export type Plan = z.infer<typeof Plan>;

/** A customer's bathroom design, as saved. */
export const Project = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  name: z.string().min(1).max(200),
  customer: z.string().max(200),
  notes: z.string().max(5000),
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
