import { useState } from "react";
import { PlanPage } from "./plan/PlanPage";
import { ProductsPage } from "./ProductsPage";

type Page = "plan" | "products";
const PAGES: [Page, string][] = [
  ["plan", "Room plan"],
  ["products", "Products"],
];

export function App() {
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
        <span className="mr-4 text-sm font-semibold">Bathroom Planner</span>
        {PAGES.map(([p, label]) => (
          <button
            key={p}
            onClick={() => go(p)}
            className={`rounded-md px-3 py-1.5 text-sm ${page === p ? "bg-neutral-800 text-white" : "hover:bg-neutral-100"}`}
          >
            {label}
          </button>
        ))}
      </header>
      <div className="min-h-0 flex-1">{page === "plan" ? <PlanPage /> : <ProductsPage />}</div>
    </div>
  );
}
