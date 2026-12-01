import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { ORIGIN_RULES } from "@bp/catalog-schema";

/** Customer-safe product facts. Mirrors the Zod `Product` in @bp/catalog-schema. */
export const products = sqliteTable("products", {
  id: text("id").primaryKey(),
  brand: text("brand").notNull(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  series: text("series"),
  category: text("category").notNull(),
  style: text("style"),
  finish: text("finish"),
  widthMm: real("width_mm").notNull(),
  heightMm: real("height_mm").notNull(),
  depthMm: real("depth_mm").notNull(),
  sizeSource: text("size_source").notNull(),
  webSize: text("web_size"),
  originRule: text("origin_rule", { enum: ORIGIN_RULES }).notNull(),
  mount: text("mount").notNull(),
  installHeightMm: integer("install_height_mm"),
  part: text("part").notNull(),
  pedestal: text("pedestal").notNull(),
  setOf: text("set_of", { mode: "json" }).$type<string[]>(),
  photo: text("photo"),
  notes: text("notes").notNull(),
  status: text("status").notNull(),
});

export const models = sqliteTable("models", {
  productId: text("product_id")
    .primaryKey()
    .references(() => products.id),
  file: text("file").notNull(),
  bboxMm: text("bbox_mm", { mode: "json" })
    .$type<{ min: [number, number, number]; max: [number, number, number] }>()
    .notNull(),
  triangles: integer("triangles").notNull(),
  fileBytes: integer("file_bytes").notNull(),
  madeBy: text("made_by"),
  checkedAt: text("checked_at"),
  checkedBy: text("checked_by"),
});

/** Shop-only: prices and stock. Kept in its own table so customer queries never touch it. */
export const shopProducts = sqliteTable("shop_products", {
  productId: text("product_id")
    .primaryKey()
    .references(() => products.id),
  mrp: integer("mrp"),
  sellPrice: integer("sell_price"),
  stock: integer("stock"),
  hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
  shopNotes: text("shop_notes").notNull().default(""),
});

/** Customer designs. `data` is the whole Project JSON (validated by @bp/planner-core on the way in and out). */
export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  customer: text("customer").notNull().default(""),
  data: text("data", { mode: "json" }).notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/**
 * People who can sign in. For now everyone belongs to the one shop ("owner" can add staff);
 * later each shop gets its own id here for many shops with subscriptions.
 */
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  name: text("name").notNull().default(""),
  /** scrypt: "scrypt$<salt hex>$<hash hex>" */
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["owner", "staff"] }).notNull(),
  createdAt: text("created_at").notNull(),
});

/** Signed-in browsers. Only a SHA-256 of the cookie token is stored. */
export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(),
});
