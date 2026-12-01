/**
 * Gets everything the desktop app ships with into src-tauri/ (all of it git-ignored):
 *   resources/server/  the API as one bundled file + its native SQLite module + migrations
 *   resources/web/     the built web app
 *   resources/assets/  3D models and product photos (read-only)
 *   resources/seed.sqlite  this version's catalogue (no designs)
 *   binaries/node-<triple>.exe  the Node runtime that runs the server
 */
import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../../..");
const TAURI = resolve(HERE, "../src-tauri");
const RES = join(TAURI, "resources");
const DATA = join(REPO, "data");

const step = (s) => console.log(`\n== ${s}`);

if (!existsSync(join(DATA, "products.sqlite"))) {
  console.error("No data/products.sqlite. Run first: pnpm import:productdb");
  process.exit(1);
}
rmSync(RES, { recursive: true, force: true });
mkdirSync(join(RES, "server", "node_modules"), { recursive: true });

step("Building the web app");
execSync("pnpm --filter @bp/web build", { cwd: REPO, stdio: "inherit" });
cpSync(join(REPO, "apps/web/dist"), join(RES, "web"), { recursive: true });

step("Bundling the server");
await build({
  entryPoints: [join(REPO, "apps/api/src/main.ts")],
  outfile: join(RES, "server", "server.mjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  // native module: shipped as files next to the bundle
  external: ["better-sqlite3"],
  // CommonJS packages inside an ES module bundle need a real `require`
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  logLevel: "warning",
});
cpSync(join(REPO, "packages/db/migrations"), join(RES, "server", "migrations"), {
  recursive: true,
});

// better-sqlite3 and the small packages it loads at run time
const fromDb = createRequire(join(REPO, "packages/db/package.json"));
const pkgDir = (req, name) => dirname(realpathSync(req.resolve(`${name}/package.json`)));
const sqliteDir = pkgDir(fromDb, "better-sqlite3");
const fromSqlite = createRequire(join(sqliteDir, "package.json"));
const bindingsDir = pkgDir(fromSqlite, "bindings");
const fileUriDir = pkgDir(createRequire(join(bindingsDir, "package.json")), "file-uri-to-path");
const NM = join(RES, "server", "node_modules");
for (const [name, dir] of [
  ["better-sqlite3", sqliteDir],
  ["bindings", bindingsDir],
  ["file-uri-to-path", fileUriDir],
]) {
  cpSync(dir, join(NM, name), {
    recursive: true,
    filter: (src) => !/[\\/](deps|src|test|docs|node_modules)$/.test(src),
  });
}
for (const dir of ["obj", "deps", "test_extension.node"].map((d) =>
  join(NM, "better-sqlite3/build/Release", d),
))
  rmSync(dir, { recursive: true, force: true });

step("Copying 3D models, photos and the catalogue");
cpSync(join(DATA, "models"), join(RES, "assets", "models"), { recursive: true });
cpSync(join(DATA, "photos"), join(RES, "assets", "photos"), { recursive: true });
const Database = fromDb("better-sqlite3");
const src = new Database(join(DATA, "products.sqlite"), { readonly: true });
await src.backup(join(RES, "seed.sqlite"));
src.close();
const seed = new Database(join(RES, "seed.sqlite"));
seed.exec("DELETE FROM projects;"); // never ship anyone's designs
for (const t of ["sessions", "users"]) {
  if (seed.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(t))
    seed.exec(`DELETE FROM ${t};`);
}
// The installer is public and goes to many shops: each shop sets its own selling price,
// stock and notes. Only the brand's printed MRP ships.
seed.exec("UPDATE shop_products SET sell_price = NULL, stock = NULL, shop_notes = '', hidden = 0;");
seed.pragma("journal_mode = DELETE");
seed.exec("VACUUM;");
seed.close();

step("Copying the Node runtime");
const triple = execSync("rustc -vV", { encoding: "utf8" }).match(/host: (\S+)/)?.[1];
if (!triple) throw new Error("rustc not found: install Rust first");
mkdirSync(join(TAURI, "binaries"), { recursive: true });
cpSync(process.execPath, join(TAURI, "binaries", `node-${triple}.exe`));

console.log("\nReady.");
