import {
  Category,
  Product,
  ShopProduct,
  defaultMountFor,
  parseCsvOrigin,
  type Brand,
  type Mount,
} from "@bp/catalog-schema";
import { FIXES } from "./fixes";

/** One row of product-db/status.csv. */
export type StatusRow = Record<string, string>;

/** The fields we use from the old catalogue/catalogue.json (only for prices, photos, series, finish). */
export interface OldCatalogueEntry {
  code: string;
  series?: string;
  style?: string;
  finish?: string;
  mount?: string;
  photo?: string;
  price?: number;
  sellPrice?: number;
}

export interface Built {
  product: Product;
  shop: ShopProduct;
  /** File name of the GLB in product-db/models, e.g. "cera-s1060101.glb". */
  modelFile: string;
  /** Path of the photo inside the old catalogue folder, if any, e.g. "photos/x.jpg". */
  photoSource: string | null;
  fixApplied: string | null;
}

const BRANDS: Record<string, Brand> = { cera: "Cera", parryware: "Parryware", jaquar: "Jaquar" };

function req(row: StatusRow, key: string): string {
  const v = row[key]?.trim();
  if (!v) throw new Error(`${row.code ?? "?"}: column "${key}" is empty`);
  return v;
}

function sizeOf(row: StatusRow, key: string): number {
  const n = Number(req(row, key));
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${row.code}: bad ${key} "${row[key]}"`);
  return n;
}

const orNull = (s: string | undefined) => (s && s.trim() ? s.trim() : null);

/** Turn one verified status.csv row (+ its old catalogue entry, if any) into a Product and ShopProduct. */
export function buildProduct(row: StatusRow, old: OldCatalogueEntry | undefined): Built {
  const code = req(row, "code");
  const brand = BRANDS[req(row, "brand").toLowerCase()];
  if (!brand) throw new Error(`${code}: unknown brand "${row.brand}"`);

  const modelPath = req(row, "model_file"); // "models/cera-s1060101.glb"
  const modelFile = modelPath.replace(/^models\//, "");
  const id = modelFile.replace(/\.glb$/, "");

  const originRule = parseCsvOrigin(req(row, "origin"));
  // Mount comes from how the model is built (origin rule), not from the old catalogue.
  // Exception: an overhead shower the catalogue marks as ceiling-fed.
  let mount: Mount = defaultMountFor(originRule);
  if (originRule === "spray-face-centre-down" && old?.mount === "ceiling") mount = "ceiling";

  const fix = FIXES[code.toUpperCase()];
  const photoSource = orNull(old?.photo);

  const product = Product.parse({
    id,
    brand,
    code,
    name: req(row, "name"),
    series: orNull(old?.series),
    category: Category.parse(req(row, "category")),
    style: fix?.style ?? orNull(old?.style),
    finish: fix?.finish ?? orNull(old?.finish),
    sizeMm: { w: sizeOf(row, "width_mm"), h: sizeOf(row, "height_mm"), d: sizeOf(row, "depth_mm") },
    sizeSource: req(row, "size_source"),
    webSize: orNull(row.web_size_mm),
    originRule,
    mount: fix?.mount ?? mount,
    installHeightMm: null, // the shop must approve heights (handoff 1.5)
    part: fix?.part ?? "main",
    pedestal: fix?.pedestal ?? "none",
    setOf: fix?.setOf ?? null,
    photo: photoSource ? photoSource.split("/").pop() : null,
    notes: row.notes?.trim() ?? "",
    status: req(row, "status"),
  });

  const shop = ShopProduct.parse({
    productId: id,
    mrp: typeof old?.price === "number" ? Math.round(old.price) : null,
    sellPrice: typeof old?.sellPrice === "number" ? Math.round(old.sellPrice) : null,
    stock: null,
    hidden: false,
    shopNotes: "",
  });

  return { product, shop, modelFile, photoSource, fixApplied: fix?.why ?? null };
}

/** Keep only verified rows, build each, and check every fix in FIXES was used. */
export function buildAll(
  rows: StatusRow[],
  catalogue: OldCatalogueEntry[],
): { built: Built[]; unusedFixes: string[]; noCatalogue: string[] } {
  const byCode = new Map(catalogue.map((c) => [c.code.toUpperCase(), c]));
  const verified = rows.filter((r) => r.status?.trim() === "verified");
  const built = verified.map((r) => buildProduct(r, byCode.get(r.code!.toUpperCase())));

  const seen = new Set<string>();
  for (const b of built) {
    if (seen.has(b.product.id)) throw new Error(`Duplicate product id ${b.product.id}`);
    seen.add(b.product.id);
  }
  const codes = new Set(built.map((b) => b.product.code.toUpperCase()));
  return {
    built,
    unusedFixes: Object.keys(FIXES).filter((c) => !codes.has(c)),
    noCatalogue: built
      .filter((b) => !byCode.has(b.product.code.toUpperCase()))
      .map((b) => b.product.code),
  };
}
