import type { Category, PublicProduct } from "@bp/catalog-schema";

export interface Placed {
  product: PublicProduct;
  /** Position in metres of the model's origin, after lifting it to stand on the grid. */
  x: number;
  y: number;
  z: number;
}

const ORDER: Category[] = [
  "wc",
  "basin",
  "faucet",
  "diverter",
  "shower",
  "accessory",
  "vanity",
  "bathtub",
];

/** Box of a model in metres (from the importer's measured bbox, no need to load the GLB). */
export function boxM(p: PublicProduct) {
  const { min, max } = p.model.bboxMm;
  return {
    min: min.map((n) => n / 1000) as [number, number, number],
    max: max.map((n) => n / 1000) as [number, number, number],
  };
}

/**
 * Lay products out side by side at true scale for comparing (port of viewer.html showAll):
 * one block of rows per category, rows of `perRow`, everything standing on Y=0, centred at x=z=0.
 */
export function layoutSideBySide(list: PublicProduct[], gap = 0.12): Placed[] {
  const placed: Placed[] = [];
  const cats = [...ORDER.filter((c) => list.some((p) => p.category === c))];
  const single = cats.length === 1;
  let z = 0;
  for (const cat of cats) {
    const items = list.filter((p) => p.category === cat);
    const perRow = single
      ? Math.ceil(Math.sqrt(items.length * 1.6))
      : Math.max(8, Math.ceil(Math.sqrt(items.length * 3)));
    let x = 0;
    let rowDepth = 0;
    items.forEach((p, n) => {
      if (n && n % perRow === 0) {
        z -= rowDepth + gap;
        x = 0;
        rowDepth = 0;
      }
      const b = boxM(p);
      const w = b.max[0] - b.min[0];
      const d = b.max[2] - b.min[2];
      placed.push({ product: p, x: x - b.min[0], y: -b.min[1], z: z - b.max[2] });
      x += w + Math.max(0.04, Math.min(gap, w * 0.25));
      rowDepth = Math.max(rowDepth, d);
    });
    z -= rowDepth + gap * 3;
  }
  // centre the whole group
  if (!placed.length) return placed;
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const pl of placed) {
    const b = boxM(pl.product);
    minX = Math.min(minX, pl.x + b.min[0]);
    maxX = Math.max(maxX, pl.x + b.max[0]);
    minZ = Math.min(minZ, pl.z + b.min[2]);
    maxZ = Math.max(maxZ, pl.z + b.max[2]);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  return placed.map((pl) => ({ ...pl, x: pl.x - cx, z: pl.z - cz }));
}
