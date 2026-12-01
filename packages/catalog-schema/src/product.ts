import { z } from "zod";
import { Mount, OriginRule } from "./origin";

export const Category = z.enum([
  "wc",
  "basin",
  "faucet",
  "shower",
  "diverter",
  "accessory",
  "vanity",
  "bathtub",
]);
export type Category = z.infer<typeof Category>;

export const Brand = z.enum(["Cera", "Parryware", "Jaquar"]);
export type Brand = z.infer<typeof Brand>;

export const ProductStatus = z.enum(["verified", "hold", "rejected"]);

/** Which piece of a basin set this product is. Most products are "main". */
export const Part = z.enum(["main", "pedestal", "half-pedestal"]);
export type Part = z.infer<typeof Part>;
/** For basins: does it come with a pedestal? */
export const Pedestal = z.enum(["none", "full", "half"]);
export type Pedestal = z.infer<typeof Pedestal>;

const mm = z.number().positive().max(5000);

export const SizeMm = z.object({ w: mm, h: mm, d: mm });
export type SizeMm = z.infer<typeof SizeMm>;

/** A product as the customer may see it. No prices here: those live only in ShopProduct. */
export const Product = z.object({
  id: z.string().regex(/^[a-z]+-[a-z0-9]+(?:-[a-z0-9]+)*$/), // "cera-s1060101", "jaquar-ars-wht-39751p180ufsmz"
  brand: Brand,
  code: z.string().min(1),
  name: z.string().min(1),
  series: z.string().nullable(),
  category: Category,
  style: z.string().nullable(),
  finish: z.string().nullable(),
  sizeMm: SizeMm,
  /** Always from the brand's technical drawing for a verified product. */
  sizeSource: z.string().min(1),
  /** What the brand website says, kept only for reference (often wrong). */
  webSize: z.string().nullable(),
  originRule: OriginRule,
  mount: Mount,
  /** Set by the shop (rim / valve / arm height). Null until the shop approves a value. */
  installHeightMm: z.number().int().min(0).max(3000).nullable(),
  part: Part,
  pedestal: Pedestal,
  /** Other codes in the set this code belongs to (set code, cistern, pan, pedestal...). */
  setOf: z.array(z.string()).nullable(),
  /** Photo file name inside the photos folder. */
  photo: z.string().nullable(),
  notes: z.string(),
  status: ProductStatus,
});
export type Product = z.infer<typeof Product>;

export const Model3D = z.object({
  productId: z.string(),
  /** File name inside the models folder, e.g. "cera-s1060101.glb". */
  file: z.string().regex(/\.glb$/),
  bboxMm: z.object({
    min: z.tuple([z.number(), z.number(), z.number()]),
    max: z.tuple([z.number(), z.number(), z.number()]),
  }),
  triangles: z.number().int().nonnegative(),
  fileBytes: z.number().int().positive(),
  madeBy: z.string().nullable(),
  checkedAt: z.string().nullable(), // ISO date
  checkedBy: z.string().nullable(),
});
export type Model3D = z.infer<typeof Model3D>;

/** Shop-only data. Never sent to customer screens unless the shop chooses. */
export const ShopProduct = z.object({
  productId: z.string(),
  mrp: z.number().int().nonnegative().nullable(),
  sellPrice: z.number().int().nonnegative().nullable(),
  stock: z.number().int().nullable(),
  hidden: z.boolean(),
  shopNotes: z.string(),
});
export type ShopProduct = z.infer<typeof ShopProduct>;

/** What the product browser receives: product + its model, never prices. */
export const PublicProduct = Product.extend({ model: Model3D.omit({ productId: true }) });
export type PublicProduct = z.infer<typeof PublicProduct>;
