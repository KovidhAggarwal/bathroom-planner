# Bathroom Planner (real software)

Read `README.md`, then `..\BathroomShop\SOFTWARE-HANDOFF.md` (the plan; phases 1-3 are done).
Reply to the user in plain, simple English.

- Monorepo: pnpm + Turborepo, TypeScript strict. Internal packages export their `src/index.ts`
  directly (no build step). Use extensionless relative imports (drizzle-kit needs this).
- Run: `pnpm dev`, then <http://localhost:5173>. Re-import data: `pnpm import:productdb`.
- Before saying a change is done: `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`,
  and check it in the browser.
- Schema change: edit `packages/db/src/schema.ts`, then `pnpm --filter @bp/db db:generate`.
- Data fixes to the old catalogue live in `tools/import-productdb/src/fixes.ts` (every code must exist).
- Room logic belongs in `packages/planner-core` as pure functions with tests; the web app only draws
  and calls them. Plan coords: mm, origin = inside top-left corner, x right, y down; rot 0 = back on top wall.
- Fitting heights are SUGGESTED values in `packages/planner-core/src/heights.ts` (not shop-approved yet).
- Test in a separate design and delete it after: the user's own designs live in the same database.
- Never expose prices on customer routes. Keep everything offline. Only MIT/Apache/BSD deps.
- Decisions (1 Dec 2026): Tauri desktop app at the end (web first); "my shop first";
  code on GitHub `KovidhAggarwal/bathroom-planner` (private).
