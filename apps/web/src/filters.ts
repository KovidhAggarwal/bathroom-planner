import type { Brand, Category, Mount, PublicProduct } from "@bp/catalog-schema";

export interface Filters {
  text: string;
  brands: Brand[]; // empty = all
  categories: Category[]; // empty = all
  mount: Mount | "";
}

export const NO_FILTERS: Filters = { text: "", brands: [], categories: [], mount: "" };

/** Pure: which products match the filters. Text matches name, code, series or finish. */
export function applyFilters(list: PublicProduct[], f: Filters): PublicProduct[] {
  const words = f.text.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((p) => {
    if (f.brands.length && !f.brands.includes(p.brand)) return false;
    if (f.categories.length && !f.categories.includes(p.category)) return false;
    if (f.mount && p.mount !== f.mount) return false;
    if (words.length) {
      const hay = [p.name, p.code, p.series ?? "", p.finish ?? "", p.brand].join(" ").toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

export function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export function countBy<T extends string>(list: PublicProduct[], key: (p: PublicProduct) => T) {
  const out = new Map<T, number>();
  for (const p of list) out.set(key(p), (out.get(key(p)) ?? 0) + 1);
  return out;
}
