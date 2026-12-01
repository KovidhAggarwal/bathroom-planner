import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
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
  /** Folder with models/ and photos/ if not inside dataDir (the desktop app ships them read-only). */
  assetsDir?: string;
  /** Built web app to serve at / (optional; in dev Vite serves it). */
  webDist?: string;
}

/** The local API. Customer routes never include prices (they live in shop_products only). */
export async function buildServer({ db, dataDir, assetsDir = dataDir, webDist }: ServerOptions) {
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
    if (!deleteProject(db, req.params.id)) return reply.code(404).send({ error: "Not found" });
    if (SAFE_ID.test(req.params.id))
      rmSync(join(photoRoot, req.params.id), { recursive: true, force: true });
    return { ok: true };
  });

  // ---- customer photos (kept on this PC only, one folder per design) ----
  const photoRoot = join(dataDir, "project-photos");
  const SAFE_ID = /^[A-Za-z0-9-]{1,64}$/;
  const SAFE_FILE = /^[A-Za-z0-9-]{1,64}\.(jpg|png|webp)$/;
  const EXT: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  app.addContentTypeParser(
    ["image/jpeg", "image/png", "image/webp"],
    { parseAs: "buffer", bodyLimit: 30 * 1024 * 1024 },
    (_req, body, done) => done(null, body),
  );
  app.post<{ Params: { id: string }; Body: Buffer }>(
    "/api/projects/:id/photos",
    { bodyLimit: 30 * 1024 * 1024 },
    async (req, reply) => {
      const { id } = req.params;
      if (!SAFE_ID.test(id) || !getProject(db, id))
        return reply.code(404).send({ error: "No such design" });
      const ext = EXT[String(req.headers["content-type"]).split(";")[0]!.trim()];
      if (!ext || !Buffer.isBuffer(req.body) || !req.body.length)
        return reply.code(400).send({ error: "Send a JPG, PNG or WebP photo" });
      const file = `${randomUUID()}.${ext}`;
      mkdirSync(join(photoRoot, id), { recursive: true });
      writeFileSync(join(photoRoot, id, file), req.body);
      return { file };
    },
  );
  app.delete<{ Params: { id: string; file: string } }>(
    "/api/projects/:id/photos/:file",
    async (req, reply) => {
      const { id, file } = req.params;
      if (!SAFE_ID.test(id) || !SAFE_FILE.test(file))
        return reply.code(400).send({ error: "Bad name" });
      const f = join(photoRoot, id, file);
      if (!existsSync(f)) return reply.code(404).send({ error: "Not found" });
      unlinkSync(f);
      return { ok: true };
    },
  );

  await app.register(fastifyStatic, {
    root: join(assetsDir, "models"),
    prefix: "/models/",
    maxAge: "1d",
  });
  await app.register(fastifyStatic, {
    root: join(assetsDir, "photos"),
    prefix: "/photos/",
    decorateReply: false,
    maxAge: "1d",
  });
  mkdirSync(photoRoot, { recursive: true });
  await app.register(fastifyStatic, {
    root: photoRoot,
    prefix: "/project-photos/",
    decorateReply: false,
  });
  if (webDist && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, prefix: "/", decorateReply: false });
  }
  return app;
}
