# Bathroom Planner

Offline bathroom design software for a fittings shop. It replaces the prototype in
`Documents\BathroomShop` (which stays as the specification). The full plan is in
`BathroomShop\SOFTWARE-HANDOFF.md`.

## First time on a PC

Needs Node 22+ and pnpm 10 (`npm install -g pnpm@10`).

```powershell
pnpm install
pnpm import:productdb      # builds data/ from ..\BathroomShop\product-db (187 products)
pnpm dev                   # API on :8790 + web app on :5173
```

Open <http://localhost:5173>.

If the BathroomShop folder is somewhere else:
`pnpm import:productdb -- --source "D:\path\to\BathroomShop"`.

## Checks (CI runs the same)

```powershell
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

## Layout

| Folder                    | What                                                                                   |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `packages/catalog-schema` | Zod schemas + types: Product, Model3D, ShopProduct, the `originRule` enum              |
| `packages/db`             | SQLite via Drizzle: tables, migrations, seed writer, customer-safe queries             |
| `tools/import-productdb`  | Reads `status.csv` (verified rows), GLBs and the old catalogue, applies the data fixes |
| `apps/api`                | Fastify, local only (127.0.0.1): `/api/products`, `/models/*`, `/photos/*`             |
| `apps/web`                | React + Vite + React Three Fiber product browser                                       |
| `data/`                   | Built by the importer. Not in Git (it holds shop prices). Never hand-edit              |

## Rules

- Works fully offline. No CDN, no internet HDRs or decoders.
- Sizes come only from the brands' drawings (`status.csv`).
- Prices are shop-only: they live in the `shop_products` table and are never sent by `/api/products`.
- Only MIT / Apache / BSD dependencies (the software may be sold).
