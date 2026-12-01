import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { fileURLToPath } from "node:url";
import { PublicProduct, type Model3D, type Product, type ShopProduct } from "@bp/catalog-schema";
import * as schema from "./schema";

export { schema };
export type Db = BetterSQLite3Database<typeof schema>;

// BP_MIGRATIONS: set by the desktop app, where the server runs as one bundled file.
const MIGRATIONS =
  process.env.BP_MIGRATIONS ?? fileURLToPath(new URL("../migrations", import.meta.url));

/** Open (or create) a SQLite file and bring its tables up to date. Use ":memory:" in tests. */
export function openDb(file: string): { db: Db; close: () => void } {
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS });
  return { db, close: () => sqlite.close() };
}

/** Replace everything in the catalogue tables with a fresh import, in one transaction. */
export function writeSeed(
  db: Db,
  rows: { product: Product; model: Model3D; shop: ShopProduct }[],
): void {
  db.transaction((tx) => {
    tx.delete(schema.shopProducts).run();
    tx.delete(schema.models).run();
    tx.delete(schema.products).run();
    for (const { product: p, model: m, shop: s } of rows) {
      tx.insert(schema.products)
        .values({
          id: p.id,
          brand: p.brand,
          code: p.code,
          name: p.name,
          series: p.series,
          category: p.category,
          style: p.style,
          finish: p.finish,
          widthMm: p.sizeMm.w,
          heightMm: p.sizeMm.h,
          depthMm: p.sizeMm.d,
          sizeSource: p.sizeSource,
          webSize: p.webSize,
          originRule: p.originRule,
          mount: p.mount,
          installHeightMm: p.installHeightMm,
          part: p.part,
          pedestal: p.pedestal,
          setOf: p.setOf,
          photo: p.photo,
          notes: p.notes,
          status: p.status,
        })
        .run();
      tx.insert(schema.models).values(m).run();
      tx.insert(schema.shopProducts).values(s).run();
    }
  });
}

/** Products for customer screens: product + model, never prices, hidden ones left out. */
export function listPublicProducts(db: Db): PublicProduct[] {
  const rows = db
    .select({ p: schema.products, m: schema.models, hidden: schema.shopProducts.hidden })
    .from(schema.products)
    .innerJoin(schema.models, eq(schema.models.productId, schema.products.id))
    .leftJoin(schema.shopProducts, eq(schema.shopProducts.productId, schema.products.id))
    .where(eq(schema.products.status, "verified"))
    .orderBy(schema.products.category, schema.products.brand, schema.products.name)
    .all();
  return rows
    .filter((r) => !r.hidden)
    .map(({ p, m }) => {
      const { widthMm, heightMm, depthMm, ...rest } = p;
      const { productId: _ignored, ...model } = m;
      void _ignored;
      // Parse, so a bad row fails loudly instead of reaching the screen.
      return PublicProduct.parse({
        ...rest,
        sizeMm: { w: widthMm, h: heightMm, d: depthMm },
        setOf: rest.setOf ?? null,
        model,
      });
    });
}

export { deleteProject, getProject, listProjects, saveProject, type SaveResult } from "./projects";

/**
 * Desktop app start-up: copy the catalogue (products + models) from the seed database that ships
 * with this version into the user's own database. Designs are never touched, and shop rows
 * (prices, hidden) that already exist are kept; new products get the seed's shop row.
 */
export function refreshCatalogFrom(db: Db, seedFile: string): number {
  // the seed sits read-only inside the installed app: open it as-is (it is already up to date)
  const sqlite = new Database(seedFile, { readonly: true, fileMustExist: true });
  const seed = { db: drizzle(sqlite, { schema }), close: () => sqlite.close() };
  try {
    const products = seed.db.select().from(schema.products).all();
    const models = seed.db.select().from(schema.models).all();
    const shop = seed.db.select().from(schema.shopProducts).all();
    db.transaction((tx) => {
      const keep = new Set(products.map((p) => p.id));
      // products that left the catalogue: drop their rows (saved designs keep their own copy)
      for (const old of tx.select({ id: schema.products.id }).from(schema.products).all()) {
        if (keep.has(old.id)) continue;
        tx.delete(schema.shopProducts).where(eq(schema.shopProducts.productId, old.id)).run();
        tx.delete(schema.models).where(eq(schema.models.productId, old.id)).run();
        tx.delete(schema.products).where(eq(schema.products.id, old.id)).run();
      }
      for (const p of products)
        tx.insert(schema.products)
          .values(p)
          .onConflictDoUpdate({ target: schema.products.id, set: p })
          .run();
      for (const m of models)
        tx.insert(schema.models)
          .values(m)
          .onConflictDoUpdate({ target: schema.models.productId, set: m })
          .run();
      for (const s of shop) tx.insert(schema.shopProducts).values(s).onConflictDoNothing().run();
    });
    return products.length;
  } finally {
    seed.close();
  }
}
export * as auth from "./auth";
