import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb, refreshCatalogFrom } from "@bp/db";
import { LicenceKeeper } from "./licence";
import { buildServer } from "./server";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const dataDir = resolve(process.env.BP_DATA ?? join(REPO, "data"));
const dbFile = join(dataDir, "products.sqlite");
// Desktop app: models/photos ship inside the app, and BP_SEED_DB is this version's catalogue.
const assetsDir = resolve(process.env.BP_ASSETS ?? dataDir);
const seedDb = process.env.BP_SEED_DB;
const port = Number(process.env.PORT ?? 8790);
const host = process.env.HOST ?? "127.0.0.1";
const webDist = resolve(process.env.BP_WEB ?? join(REPO, "apps", "web", "dist"));

if (!existsSync(dbFile) && !seedDb) {
  console.error(`No database at ${dbFile}. Run: pnpm import:productdb`);
  process.exit(1);
}

mkdirSync(dataDir, { recursive: true });
const { db } = openDb(dbFile);
if (seedDb) console.log(`Catalogue: ${refreshCatalogFrom(db, seedDb)} products`);
// BP_LICENCE_URL: the licence server (the desktop app sets it); unset = no sign-in needed
const licence = new LicenceKeeper(dataDir, process.env.BP_LICENCE_URL || undefined);
licence.start();
const app = await buildServer({ db, dataDir, assetsDir, webDist, licence });
// 127.0.0.1 by default: this PC only, not the network.
await app.listen({ host, port });
console.log(`API on http://${host}:${port}`);
