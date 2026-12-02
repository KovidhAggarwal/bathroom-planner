import { useState } from "react";
import { AppName } from "./AppName";
import { PlanPage } from "./plan/PlanPage";
import { ProductsPage } from "./ProductsPage";
import { useTheme } from "./theme";
import { BrandPicker } from "./brand";
import { AccountMenu } from "./licence";
import { useUnits } from "./units";

type Page = "plan" | "products";
const PAGES: [Page, string][] = [
  ["plan", "Room plan"],
  ["products", "Products"],
];

export function App() {
  const { dark, toggle } = useTheme();
  const { units, set: setUnits } = useUnits();
  const [page, setPage] = useState<Page>(() =>
    localStorage.getItem("bp.page") === "products" ? "products" : "plan",
  );
  const go = (p: Page) => {
    setPage(p);
    localStorage.setItem("bp.page", p);
  };
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-1 border-b border-neutral-200 bg-white px-3">
        <span className="mr-4 flex items-center gap-1.5">
          <img src="/fitkari-icon.png" alt="" className="h-7 w-7" />
          <AppName className="text-base" />
        </span>
        {PAGES.map(([p, label]) => (
          <button
            key={p}
            onClick={() => go(p)}
            className={`rounded-md px-3 py-1.5 text-sm ${page === p ? "bg-neutral-800 text-white" : "hover:bg-neutral-100"}`}
          >
            {label}
          </button>
        ))}
        <div className="ml-4">
          <BrandPicker />
        </div>
        <div className="ml-auto">
          <AccountMenu />
        </div>
        <div
          className="flex overflow-hidden rounded-md border border-neutral-300 text-xs"
          title="Show sizes in feet and inches, or in millimetres"
        >
          {(
            [
              ["ftin", "ft-in"],
              ["mm", "mm"],
            ] as const
          ).map(([u, label]) => (
            <button
              key={u}
              onClick={() => setUnits(u)}
              className={`px-2 py-1 ${units === u ? "bg-neutral-800 text-white" : "hover:bg-neutral-100"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          onClick={toggle}
          className="rounded-md px-3 py-1.5 text-sm hover:bg-neutral-100"
          title="Switch between dark and light look"
        >
          {dark ? "☀ Light" : "🌙 Dark"}
        </button>
      </header>
      <div className="min-h-0 flex-1">{page === "plan" ? <PlanPage /> : <ProductsPage />}</div>
    </div>
  );
}
