# Bathroom Planner

Offline bathroom design software for a fittings shop. It replaces the prototype in
`Documents\BathroomShop` (which stays as the specification). The full plan is in
`BathroomShop\SOFTWARE-HANDOFF.md`.

## First time on a PC

Needs Node 22+ and pnpm 10 (`npm install -g pnpm@10`).

```powershell
pnpm install
pnpm import:productdb      # builds data/ from ..\BathroomShop\product-db (230: Cera 87, Parryware 100, Jaquar 43)
pnpm dev                   # API on :8790 + web app on :5173
```

Open <http://localhost:5173>.

If the BathroomShop folder is somewhere else:
`pnpm import:productdb -- --source "D:\path\to\BathroomShop"`.

## Desktop app (Windows installer)

Needs Rust (rustup) once on the build PC. Then `pnpm app:build` makes
`apps/desktop/src-tauri/target/release/bundle/nsis/Bathroom Planner_<version>_x64-setup.exe`.
The installed app keeps its own designs in `%APPDATA%\com.bathroomshop.planner`, separate from
`data/` used by `pnpm dev`.

### Sending an update to every shop

1. Raise `version` in `apps/desktop/src-tauri/tauri.conf.json` (e.g. 0.2.0 → 0.3.0).
2. `pnpm app:release -- --notes "What changed, in one line"`

This builds, signs and publishes to the public
[bathroom-planner-releases](https://github.com/KovidhAggarwal/bathroom-planner-releases) repo
(installers only, no code). Every installed app checks there when it opens, asks
"Update now?", and updates itself; designs are kept. New shops download the latest Setup.exe from
that repo's Releases page.

**The signing key** is `%USERPROFILE%\.tauri\bathroom-planner.key` (not in Git). Keep a backup
somewhere safe: without it, no update can ever reach the installed apps again. The installer
ships brand MRPs only; each shop's selling prices, stock and notes stay on its own PC.

## Customer PDF

"📄 PDF report" on the design screen downloads an A4 PDF: details, the 2D plan, two 3D views and
the chosen products with photos, sizes and fitting heights. No prices. Built in the browser with
jsPDF (MIT), so it works offline. Code: `apps/web/src/plan/report.ts` + `ReportButton.tsx`.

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
| `packages/planner-core`   | Pure TS room logic: room/walls/doors/windows, placing items, layout checks, undo/redo  |
| `packages/db`             | SQLite via Drizzle: tables, migrations, seed writer, customer-safe queries, designs    |
| `tools/import-productdb`  | Reads `status.csv` (verified rows), GLBs and the old catalogue, applies the data fixes |
| `apps/api`                | Fastify, local only (127.0.0.1): `/api/products`, `/api/projects`, models, photos      |
| `apps/web`                | React + Vite: room plan editor (SVG) and product browser (React Three Fiber)           |
| `data/`                   | Products + prices + **saved designs** (`products.sqlite`), models, photos. Not in Git  |

## Back up `data/products.sqlite`

It holds the shop's saved customer designs. Re-running the importer refreshes only the
product tables and never deletes designs.

## Rules

- Works fully offline. No CDN, no internet HDRs or decoders.
- Sizes come only from the brands' drawings (`status.csv`).
- Prices are shop-only: they live in the `shop_products` table and are never sent by `/api/products`.
- Only MIT / Apache / BSD dependencies (the software may be sold).
