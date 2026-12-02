import { useMemo, useState } from "react";
import type { Category } from "@bp/catalog-schema";
import { swapProduct } from "@bp/planner-core";
import { applyFilters, NO_FILTERS } from "../filters";
import { CATEGORY_NAMES } from "../labels";
import { useBrandProducts } from "../brand";
import { usePlanStore } from "./store";
import { formatSize, useUnits } from "../units";

/**
 * Pick a real product (from pictures) to replace an item in the same spot: used for the stand-ins
 * made from a photo ("WC (from photo)") and for swapping any product.
 */
export function ChooseProduct({
  itemId,
  category,
  onDone,
}: {
  itemId: string;
  category: Category;
  onDone?: () => void;
}) {
  useUnits((u) => u.units); // redraw when feet / mm is switched
  const load = useBrandProducts();
  const [text, setText] = useState("");
  const list = useMemo(
    () =>
      load.state === "ok"
        ? applyFilters(load.list, { ...NO_FILTERS, text, categories: [category] })
        : [],
    [load, text, category],
  );
  return (
    <div className="mt-2 rounded-md border border-neutral-200 bg-neutral-50 p-2">
      <input
        className="mb-1.5 w-full rounded border border-neutral-300 px-2 py-1 text-sm"
        placeholder={`Search ${CATEGORY_NAMES[category].toLowerCase()}…`}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="grid max-h-72 grid-cols-2 gap-1.5 overflow-y-auto">
        {list.map((p) => (
          <button
            key={p.id}
            title={`${p.name} (${p.brand} ${p.code})`}
            onClick={() => {
              const st = usePlanStore.getState();
              st.edit((pl) => swapProduct(pl, itemId, p));
              st.showNotice(`Now using ${p.brand} ${p.name}.`);
              onDone?.();
            }}
            className="flex flex-col overflow-hidden rounded-md border border-neutral-200 bg-white text-left hover:border-blue-500"
          >
            <div className="flex h-20 items-center justify-center bg-[#f4f4f2] p-1">
              {p.photo ? (
                <img
                  src={`/photos/${p.photo}`}
                  alt=""
                  loading="lazy"
                  className="max-h-full max-w-full object-contain mix-blend-multiply"
                />
              ) : (
                <span className="text-[11px] text-neutral-400">No photo</span>
              )}
            </div>
            <div className="px-1.5 py-1">
              <div className="line-clamp-2 text-[11px] leading-tight font-medium">{p.name}</div>
              <div className="text-[10px] text-neutral-500">
                {p.brand} · {formatSize([p.sizeMm.w, p.sizeMm.d])}
              </div>
            </div>
          </button>
        ))}
      </div>
      {load.state === "ok" && !list.length && (
        <p className="mt-1 text-xs text-neutral-500">Nothing matches.</p>
      )}
    </div>
  );
}
