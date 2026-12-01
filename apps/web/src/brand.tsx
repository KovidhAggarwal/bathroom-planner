import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { Brand } from "@bp/catalog-schema";
import { useProducts, type Load } from "./useProducts";

export type BrandChoice = Brand | "all";

const KEY = "bp.brand";
const saved = localStorage.getItem(KEY);

/** The brand chosen at the top of the app: every product list shows only that brand. */
export const useBrand = create<{ brand: BrandChoice; setBrand: (b: BrandChoice) => void }>(
  (set) => ({
    brand: Brand.options.includes(saved as Brand) ? (saved as Brand) : "all",
    setBrand: (brand) => {
      localStorage.setItem(KEY, brand);
      set({ brand });
    },
  }),
);

/**
 * Products for choosing from, limited to the chosen brand. (Drawing a design uses
 * useProducts: items of any brand already in the room must still show.)
 */
export function useBrandProducts(): Load {
  const load = useProducts();
  const brand = useBrand((s) => s.brand);
  return useMemo(
    () =>
      load.state === "ok" && brand !== "all"
        ? { state: "ok", list: load.list.filter((p) => p.brand === brand) }
        : load,
    [load, brand],
  );
}

/**
 * A brand's mark. These are simple stand-ins in the brand's colours; to use the real logo,
 * put the file in apps/web/public/brands/ and list it in LOGO_FILES.
 */
const LOGO_FILES: Partial<Record<Brand, string>> = {};

const MARKS: Record<Brand, { text: string; cls: string }> = {
  Cera: { text: "CERA", cls: "bg-[#d71920] text-white tracking-[0.18em] font-black" },
  Parryware: { text: "parryware", cls: "bg-[#0b4ea2] text-white font-bold italic" },
  Jaquar: { text: "JAQUAR", cls: "bg-[#14213d] text-[#e5c07b] tracking-[0.14em] font-bold" },
};

export function BrandLogo({ brand, small }: { brand: BrandChoice; small?: boolean }) {
  const size = small ? "h-5 min-w-14 text-[10px] px-1.5" : "h-6 min-w-20 text-[11px] px-2";
  if (brand === "all")
    return (
      <span
        className={`inline-flex items-center justify-center rounded bg-neutral-600 font-semibold text-white ${size}`}
      >
        All brands
      </span>
    );
  const file = LOGO_FILES[brand];
  if (file) return <img src={`/brands/${file}`} alt={brand} className={small ? "h-5" : "h-6"} />;
  const m = MARKS[brand];
  return (
    <span className={`inline-flex items-center justify-center rounded ${size} ${m.cls}`}>
      {m.text}
    </span>
  );
}

/** The dropdown at the top: All brands / Cera / Parryware / Jaquar, with logos and counts. */
export function BrandPicker() {
  const { brand, setBrand } = useBrand();
  const load = useProducts();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const counts = useMemo(() => {
    const m = new Map<BrandChoice, number>();
    if (load.state === "ok") {
      m.set("all", load.list.length);
      for (const p of load.list) m.set(p.brand, (m.get(p.brand) ?? 0) + 1);
    }
    return m;
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  const choices: BrandChoice[] = ["all", ...Brand.options.filter((b) => counts.has(b))];
  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 rounded-md border border-neutral-300 px-2 py-1 text-sm hover:bg-neutral-100"
        title="Show products of one brand only"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="text-xs text-neutral-500">Brand</span>
        <BrandLogo brand={brand} small />
        <span className="text-xs text-neutral-500">▾</span>
      </button>
      {open && (
        <ul
          role="listbox"
          className="absolute left-0 z-50 mt-1 w-56 rounded-md border border-neutral-200 bg-white p-1 shadow-lg"
        >
          {choices.map((b) => (
            <li key={b}>
              <button
                role="option"
                aria-selected={b === brand}
                onClick={() => {
                  setBrand(b);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-neutral-100 ${b === brand ? "bg-neutral-100" : ""}`}
              >
                <BrandLogo brand={b} />
                <span className="text-xs text-neutral-500">
                  {counts.get(b) ?? 0} {b === brand ? "✓" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
