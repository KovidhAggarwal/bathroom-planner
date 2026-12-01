/**
 * Import the checked product database into the new app.
 *
 *   pnpm import:productdb                       (source defaults to ../BathroomShop)
 *   pnpm import:productdb -- --source "D:\path\to\BathroomShop"
 *
 * Reads  <source>/product-db/status.csv (verified rows only), <source>/product-db/models/*.glb,
 *        <source>/catalogue/catalogue.json (prices, photos, series only)
 * Writes data/products.sqlite, data/models/*.glb, data/photos/*
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Model3D, type Product, type ShopProduct } from "@bp/catalog-schema";
import { openDb, writeSeed } from "@bp/db";
import { buildAll, type OldCatalogueEntry } from "./build";
import { parseCsv } from "./csv";
import { inspectGlb } from "./glb";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const source = resolve(
    arg("source") ?? process.env.BP_SOURCE ?? join(REPO, "..", "BathroomShop"),
  );
  const out = resolve(arg("out") ?? join(REPO, "data"));
  const statusCsv = join(source, "product-db", "status.csv");
  const modelsIn = join(source, "product-db", "models");
  const catalogueJson = join(source, "catalogue", "catalogue.json");
  for (const p of [statusCsv, modelsIn, catalogueJson]) {
    if (!existsSync(p)) throw new Error(`Not found: ${p}\nPass --source <BathroomShop folder>.`);
  }

  console.log(`Source: ${source}`);
  const rows = parseCsv(readFileSync(statusCsv, "utf8"));
  const catalogue = (
    JSON.parse(readFileSync(catalogueJson, "utf8")) as { products: OldCatalogueEntry[] }
  ).products;
  const { built, unusedFixes, noCatalogue } = buildAll(rows, catalogue);
  if (unusedFixes.length)
    throw new Error(`Fixes for codes not in status.csv: ${unusedFixes.join(", ")}`);

  // Fresh output folders each run (data/ is built, never hand-edited)
  const modelsOut = join(out, "models");
  const photosOut = join(out, "photos");
  for (const d of [modelsOut, photosOut]) {
    rmSync(d, { recursive: true, force: true });
    mkdirSync(d, { recursive: true });
  }

  const seed: { product: Product; model: Model3D; shop: ShopProduct }[] = [];
  const sizeWarnings: string[] = [];
  let photos = 0;
  for (const b of built) {
    const src = join(modelsIn, b.modelFile);
    if (!existsSync(src)) throw new Error(`${b.product.code}: model missing ${src}`);
    copyFileSync(src, join(modelsOut, b.modelFile));
    const info = await inspectGlb(src);
    const model = Model3D.parse({
      productId: b.product.id,
      file: b.modelFile,
      bboxMm: info.bboxMm,
      triangles: info.triangles,
      fileBytes: statSync(src).size,
      madeBy: rows.find((r) => r.code === b.product.code)?.made_by || null,
      checkedAt: rows.find((r) => r.code === b.product.code)?.checked_by_claude || null,
      checkedBy: "check-glb.js + visual check",
    });

    // Model box vs drawing size: report big differences (not fatal; some parts are posed/approximate)
    const s = b.product.sizeMm;
    const g = info.bboxMm;
    const dims: [string, number, number][] = [
      ["W", s.w, g.max[0] - g.min[0]],
      ["H", s.h, g.max[1] - g.min[1]],
      ["D", s.d, g.max[2] - g.min[2]],
    ];
    const off = dims.filter(([, want, got]) => Math.abs(want - got) > Math.max(10, want * 0.05));
    if (off.length)
      sizeWarnings.push(
        `${b.product.code}: ` +
          off
            .map(([k, want, got]) => `${k} drawing ${want} vs model ${Math.round(got)}`)
            .join(", "),
      );

    if (b.photoSource) {
      const p = join(source, "catalogue", b.photoSource);
      if (existsSync(p)) {
        copyFileSync(p, join(photosOut, b.product.photo!));
        photos++;
      } else b.product.photo = null;
    }
    seed.push({ product: b.product, model, shop: b.shop });
  }

  // Never delete the file: it also holds the shop's saved customer designs.
  // writeSeed() replaces only the product tables, in one transaction.
  const dbFile = join(out, "products.sqlite");
  const { db, close } = openDb(dbFile);
  writeSeed(db, seed);
  close();

  // ---- report ----
  const count = (key: (x: (typeof seed)[number]) => string) =>
    Object.entries(
      seed.reduce<Record<string, number>>((a, x) => ((a[key(x)] = (a[key(x)] ?? 0) + 1), a), {}),
    )
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${k} ${n}`)
      .join(", ");
  console.log(`\nImported ${seed.length} products (of ${rows.length} rows in status.csv)`);
  console.log(`  brands:     ${count((x) => x.product.brand)}`);
  console.log(`  categories: ${count((x) => x.product.category)}`);
  console.log(`  models:     ${seed.length} GLBs copied, ${photos} photos copied`);
  console.log(
    `  prices:     ${seed.filter((x) => x.shop.sellPrice !== null).length} with shop sell price, ${seed.filter((x) => x.shop.mrp !== null).length} with MRP (shop-only table)`,
  );
  console.log(`  data fixes: ${built.filter((b) => b.fixApplied).length} applied`);
  if (noCatalogue.length) console.log(`  not in old catalogue: ${noCatalogue.join(", ")}`);
  if (sizeWarnings.length) {
    console.log(
      `\n${sizeWarnings.length} models differ from the drawing size by more than 5% (check, not fatal):`,
    );
    for (const w of sizeWarnings) console.log(`  ${w}`);
  }
  console.log(`\nWrote ${dbFile}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
