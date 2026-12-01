import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ZodError } from "zod";
import {
  deleteProject,
  getProject,
  listProjects,
  listPublicProducts,
  saveProject,
  type Db,
} from "@bp/db";

export interface ServerOptions {
  db: Db;
  /** Folder holding models/ and photos/ (the importer's output). */
  dataDir: string;
  /** Built web app to serve at / (optional; in dev Vite serves it). */
  webDist?: string;
}

/** The local API. Customer routes never include prices (they live in shop_products only). */
export async function buildServer({ db, dataDir, webDist }: ServerOptions) {
  const app = Fastify({ logger: false, bodyLimit: 5 * 1024 * 1024 });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: "Invalid data", issues: err.issues.slice(0, 5) });
    }
    const e = err as { statusCode?: number; message?: string };
    return reply.code(e.statusCode ?? 500).send({ error: e.message ?? "Server error" });
  });

  app.get("/api/health", async () => ({ ok: true }));
  app.get("/api/products", async () => listPublicProducts(db));

  // ---- customer designs ----
  app.get("/api/projects", async () => listProjects(db));
  app.get<{ Params: { id: string } }>("/api/projects/:id", async (req, reply) => {
    const p = getProject(db, req.params.id);
    return p ?? reply.code(404).send({ error: "Not found" });
  });
  app.put<{ Params: { id: string }; Body: unknown }>("/api/projects/:id", async (req, reply) => {
    const body = req.body as { id?: unknown } | null;
    if (!body || body.id !== req.params.id) return reply.code(400).send({ error: "Id mismatch" });
    // If-Match: the updatedAt this edit started from. A newer save in between -> 409 + that version.
    const ifMatch = req.headers["if-match"];
    const r = saveProject(
      db,
      body,
      typeof ifMatch === "string" ? { expectedUpdatedAt: ifMatch } : {},
    );
    if (!r.ok) return reply.code(409).send({ error: "Changed elsewhere", current: r.current });
    return r.project;
  });
  app.delete<{ Params: { id: string } }>("/api/projects/:id", async (req, reply) => {
    return deleteProject(db, req.params.id)
      ? { ok: true }
      : reply.code(404).send({ error: "Not found" });
  });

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
