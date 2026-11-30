import { useEffect, useMemo, useState } from "react";
import { Brand, Category, Mount, PublicProduct } from "@bp/catalog-schema";
import { NO_FILTERS, applyFilters, countBy, toggle, type Filters } from "./filters";
import { CATEGORY_NAMES, ORIGIN_NAMES, partLabel, sizeText } from "./labels";
import { Viewer } from "./Viewer";

type Load =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ok"; list: PublicProduct[] };

function useProducts(): Load {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    fetch("/api/products")
      .then((r) => {
        if (!r.ok) throw new Error(`API answered ${r.status}`);
        return r.json();
      })
      .then((json) => setLoad({ state: "ok", list: PublicProduct.array().parse(json) }))
      .catch((e: unknown) =>
        setLoad({ state: "error", message: e instanceof Error ? e.message : String(e) }),
      );
  }, []);
  return load;
}

const chip = (on: boolean) =>
  `rounded-full border px-2.5 py-1 text-xs cursor-pointer ${on ? "border-neutral-800 bg-neutral-800 text-white" : "border-neutral-300 bg-white hover:bg-neutral-100"}`;

export function App() {
  const load = useProducts();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showSizeBox, setShowSizeBox] = useState(true);

  const all = useMemo(() => (load.state === "ok" ? load.list : []), [load]);
  const shown = useMemo(() => applyFilters(all, filters), [all, filters]);
  const selected = all.find((p) => p.id === selectedId) ?? null;
  const catCounts = useMemo(() => countBy(all, (p) => p.category), [all]);
  const brandCounts = useMemo(() => countBy(all, (p) => p.brand), [all]);

  if (load.state === "loading") return <div className="p-6">Loading products…</div>;
  if (load.state === "error")
    return (
      <div className="p-6">
        <h1 className="text-lg font-semibold">Cannot reach the product server</h1>
        <p className="mt-2 text-sm text-neutral-600">
          {load.message}. Start everything with <code>pnpm dev</code> (and run{" "}
          <code>pnpm import:productdb</code> once).
        </p>
      </div>
    );

  return (
    <div className="flex h-full">
      <aside className="flex w-80 shrink-0 flex-col border-r border-neutral-200 bg-white">
        <div className="space-y-3 p-3.5">
          <div>
            <h1 className="text-base font-semibold">Products</h1>
            <p className="text-xs text-neutral-500">
              {shown.length} of {all.length} checked products · sizes from the brands' drawings
            </p>
          </div>
          <input
            className="w-full rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm"
            placeholder="Search name, code, series, finish…"
            value={filters.text}
            onChange={(e) => setFilters({ ...filters, text: e.target.value })}
          />
          <div className="flex flex-wrap gap-1.5">
            {Brand.options
              .filter((b) => brandCounts.has(b))
              .map((b) => (
                <button
                  key={b}
                  className={chip(filters.brands.includes(b))}
                  onClick={() => setFilters({ ...filters, brands: toggle(filters.brands, b) })}
                >
                  {b} ({brandCounts.get(b)})
                </button>
              ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Category.options
              .filter((c) => catCounts.has(c))
              .map((c) => (
                <button
                  key={c}
                  className={chip(filters.categories.includes(c))}
                  onClick={() =>
                    setFilters({ ...filters, categories: toggle(filters.categories, c) })
                  }
                >
                  {CATEGORY_NAMES[c]} ({catCounts.get(c)})
                </button>
              ))}
          </div>
          <div className="flex items-center gap-2">
            <select
              className="flex-1 rounded-md border border-neutral-300 px-2 py-1.5 text-sm"
              value={filters.mount}
              onChange={(e) => setFilters({ ...filters, mount: e.target.value as Mount | "" })}
            >
              <option value="">Any fitting</option>
              {Mount.options.map((m) => (
                <option key={m} value={m}>
                  {m[0]!.toUpperCase() + m.slice(1)}
                </option>
              ))}
            </select>
            <button
              className="text-xs text-neutral-500 underline"
              onClick={() => setFilters(NO_FILTERS)}
            >
              Clear
            </button>
          </div>
          <button
            className="w-full rounded-md bg-neutral-800 px-3 py-2 text-sm text-white hover:bg-neutral-700"
            onClick={() => setSelectedId(null)}
          >
            Show these {shown.length} side by side
          </button>
        </div>
        <ul className="flex-1 overflow-y-auto border-t border-neutral-100">
          {shown.map((p) => (
            <li
              key={p.id}
              onClick={() => setSelectedId(p.id)}
              className={`cursor-pointer border-b border-neutral-100 px-3.5 py-2 ${p.id === selectedId ? "bg-blue-50" : "hover:bg-neutral-50"}`}
            >
              <div className="text-[13px] font-semibold">{p.name}</div>
              <div className="text-xs text-neutral-500">
                {p.brand} {p.code} · {p.sizeMm.w}×{p.sizeMm.h}×{p.sizeMm.d} mm
              </div>
            </li>
          ))}
          {!shown.length && (
            <li className="p-4 text-sm text-neutral-500">Nothing matches these filters.</li>
          )}
        </ul>
      </aside>

      <main className="relative flex-1">
        <Viewer
          selected={selected}
          list={shown}
          showSizeBox={showSizeBox}
          onPick={(p) => setSelectedId(p.id)}
        />

        <div className="absolute top-3.5 left-4 max-w-[540px] rounded-lg bg-white/95 px-4 py-3 shadow">
          {selected ? (
            <div className="flex gap-3">
              {selected.photo && (
                <img
                  src={`/photos/${selected.photo}`}
                  alt=""
                  className="h-24 w-24 shrink-0 rounded object-contain bg-white"
                />
              )}
              <div className="min-w-0">
                <h2 className="text-[17px] font-semibold">
                  {selected.brand} {selected.name}
                </h2>
                <div className="text-sm text-neutral-600">
                  {selected.code} · {CATEGORY_NAMES[selected.category]}
                  {selected.series && ` · ${selected.series}`}
                  {selected.finish && ` · ${selected.finish}`}
                </div>
                <div className="mt-1 text-[15px] font-semibold">{sizeText(selected)}</div>
                <div className="mt-1 text-xs text-neutral-600">
                  {ORIGIN_NAMES[selected.originRule]}
                  {partLabel(selected) && (
                    <b className="ml-1 text-amber-700">· {partLabel(selected)}</b>
                  )}
                  {selected.setOf && ` · Part of set ${selected.setOf.join(", ")}`}
                </div>
                <div className="mt-1 text-xs text-neutral-500">
                  Size from {selected.sizeSource}. {selected.notes}
                </div>
                <label className="mt-1.5 flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={showSizeBox}
                    onChange={(e) => setShowSizeBox(e.target.checked)}
                  />
                  Show size box
                </label>
              </div>
            </div>
          ) : (
            <>
              <h2 className="text-[17px] font-semibold">{shown.length} products, real sizes</h2>
              <p className="text-xs text-neutral-600">
                Every model is at true scale, so you can compare sizes. Click a model or a name to
                see it alone.
              </p>
            </>
          )}
        </div>
        <div className="absolute right-4 bottom-3 text-xs text-neutral-500">
          Drag to turn · scroll to zoom · right-drag to move · grid squares are 10 cm
        </div>
      </main>
    </div>
  );
}
