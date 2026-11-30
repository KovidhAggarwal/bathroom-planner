import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "@bp/db";
import { buildServer } from "./server";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const dataDir = resolve(process.env.BP_DATA ?? join(REPO, "data"));
const dbFile = join(dataDir, "products.sqlite");
const port = Number(process.env.PORT ?? 8790);

if (!existsSync(dbFile)) {
  console.error(`No database at ${dbFile}. Run: pnpm import:productdb`);
  process.exit(1);
}

const { db } = openDb(dbFile);
const app = await buildServer({ db, dataDir, webDist: join(REPO, "apps", "web", "dist") });
// 127.0.0.1 only: the shop PC, not the network.
await app.listen({ host: "127.0.0.1", port });
console.log(`API on http://127.0.0.1:${port}`);
