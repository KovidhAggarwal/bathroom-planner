import { useEffect, useState } from "react";
import { PublicProduct } from "@bp/catalog-schema";

export type Load =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ok"; list: PublicProduct[] };

// One fetch shared by every screen.
let cache: Promise<PublicProduct[]> | null = null;
function fetchProducts(): Promise<PublicProduct[]> {
  cache ??= fetch("/api/products")
    .then((r) => {
      if (!r.ok) throw new Error(`API answered ${r.status}`);
      return r.json();
    })
    .then((json) => PublicProduct.array().parse(json))
    .catch((e: unknown) => {
      cache = null; // allow a retry
      throw e;
    });
  return cache;
}

export function useProducts(): Load {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    let live = true;
    fetchProducts()
      .then((list) => live && setLoad({ state: "ok", list }))
      .catch(
        (e: unknown) =>
          live && setLoad({ state: "error", message: e instanceof Error ? e.message : String(e) }),
      );
    return () => {
      live = false;
    };
  }, []);
  return load;
}
