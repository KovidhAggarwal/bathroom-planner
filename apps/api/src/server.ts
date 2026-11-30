import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { listPublicProducts, type Db } from "@bp/db";

export interface ServerOptions {
  db: Db;
  /** Folder holding models/ and photos/ (the importer's output). */
  dataDir: string;
  /** Built web app to serve at / (optional; in dev Vite serves it). */
  webDist?: string;
}

/** The local API. Customer routes never include prices (they live in shop_products only). */
export async function buildServer({ db, dataDir, webDist }: ServerOptions) {
  const app = Fastify({ logger: false });

  app.get("/api/health", async () => ({ ok: true }));
  app.get("/api/products", async () => listPublicProducts(db));

  await app.register(fastifyStatic, {
    root: join(dataDir, "models"),
    prefix: "/models/",
    maxAge: "1d",
  });
  await app.register(fastifyStatic, {
    root: join(dataDir, "photos"),
    prefix: "/photos/",
    decorateReply: false,
    maxAge: "1d",
  });
  if (webDist && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, prefix: "/", decorateReply: false });
  }
  return app;
}
