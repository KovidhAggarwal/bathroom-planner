import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { ZodError } from "zod";
import {
  deleteProject,
  getProject,
  listProjects,
  listPublicProducts,
  saveProject,
  type Db,
} from "@bp/db";
import type { LicenceKeeper } from "./licence";

export interface ServerOptions {
  db: Db;
  /** Folder holding models/ and photos/ (the importer's output). */
  dataDir: string;
  /** Folder with models/ and photos/ if not inside dataDir (the desktop app ships them read-only). */
  assetsDir?: string;
  /** Built web app to serve at / (optional; in dev Vite serves it). */
  webDist?: string;
  /** The shop's licence (desktop app). Without one, nothing is locked. */
  licence?: LicenceKeeper;
  /** Opens a web page in the PC's normal browser (replaced in tests). */
  openUrl?: (url: string) => void;
  /** Where customer PDFs are saved (the desktop app: the user's Downloads folder). */
  downloadsDir?: string;
}

/** A safe file name, and " (2)", " (3)"… if it already exists. */
export function freeFileName(dir: string, wanted: string): string {
  const clean =
    [...basename(wanted)]
      .filter((ch) => ch >= " " && !`<>:"/\\|?*`.includes(ch))
      .join("")
      .trim() || "design.pdf";
  const name = clean.toLowerCase().endsWith(".pdf") ? clean.slice(0, -4) : clean;
  let file = join(dir, `${name}.pdf`);
  for (let n = 2; existsSync(file); n++) file = join(dir, `${name} (${n}).pdf`);
  return file;
}

function openInBrowser(url: string) {
  const [cmd, args]: [string, string[]] =
    process.platform === "win32"
      ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).unref();
}

/** The local API. Customer routes never include prices (they live in shop_products only). */
export async function buildServer({
  db,
  dataDir,
  assetsDir = dataDir,
  webDist,
  licence,
  openUrl = openInBrowser,
  downloadsDir = join(homedir(), "Downloads"),
}: ServerOptions) {
  const app = Fastify({ logger: false, bodyLimit: 5 * 1024 * 1024 });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: "Invalid data", issues: err.issues.slice(0, 5) });
    }
    const e = err as { statusCode?: number; message?: string };
    return reply.code(e.statusCode ?? 500).send({ error: e.message ?? "Server error" });
  });

  app.get("/api/health", async () => ({ ok: true }));

  // ---- customer PDF: the desktop app's window cannot download files, so it sends them here ----
  app.addContentTypeParser("application/pdf", { parseAs: "buffer" }, (_req, body, done) =>
    done(null, body),
  );
  app.post<{ Querystring: { name?: string }; Body: Buffer }>(
    "/api/report/save",
    { bodyLimit: 80 * 1024 * 1024 },
    async (req, reply) => {
      const pdf = req.body;
      if (!Buffer.isBuffer(pdf) || pdf.subarray(0, 5).toString() !== "%PDF-")
        return reply.code(400).send({ error: "Not a PDF" });
      mkdirSync(downloadsDir, { recursive: true });
      const file = freeFileName(downloadsDir, req.query.name ?? "design.pdf");
      writeFileSync(file, pdf);
      return { path: file, name: basename(file) };
    },
  );
  // open a PDF we saved, or show it in its folder
  app.post<{ Body: { path?: unknown; folder?: unknown } }>(
    "/api/report/open",
    async (req, reply) => {
      const p = typeof req.body?.path === "string" ? req.body.path : "";
      if (!p.toLowerCase().endsWith(".pdf") || dirname(p) !== downloadsDir || !existsSync(p))
        return reply.code(400).send({ error: "File not found" });
      if (req.body?.folder && process.platform === "win32")
        spawn("explorer.exe", [`/select,${p}`], { detached: true, stdio: "ignore" }).unref();
      else openUrl(req.body?.folder ? downloadsDir : p);
      return { ok: true };
    },
  );

  // ---- the shop's licence: sign in once, then the planner works (offline too) ----
  app.get("/api/licence", async () => licence?.state() ?? { required: false });
  app.post<{ Body: { username?: unknown; password?: unknown } }>(
    "/api/licence/sign-in",
    async (req, reply) => {
      if (!licence?.required) return { required: false };
      const { username, password } = req.body ?? {};
      if (typeof username !== "string" || typeof password !== "string" || !username || !password)
        return reply.code(400).send({ error: "Enter your username and password" });
      try {
        await licence.signIn(username, password);
      } catch (e) {
        return reply.code(401).send({ error: e instanceof Error ? e.message : String(e) });
      }
      return licence.state();
    },
  );
  app.post("/api/licence/sign-out", async () => {
    await licence?.signOut();
    return licence?.state() ?? { required: false };
  });
  // Paying happens on our website (Razorpay), in the normal browser.
  app.post<{ Body: { page?: unknown } }>("/api/licence/pay", async (req, reply) => {
    const url = licence?.payUrl(req.body?.page === "buy" ? "buy" : "renew");
    if (!url) return reply.code(400).send({ error: "Paying is not needed here" });
    openUrl(url);
    return { url };
  });
  // "I've paid": ask the licence server again now.
  app.post("/api/licence/check", async () => {
    if (!licence?.required) return { required: false };
    const r = await licence.refresh(true);
    return { ...licence.state(), offline: r === "offline" };
  });
  // Without a valid licence the planner's data stays locked.
  app.addHook("onRequest", async (req, reply) => {
    if (!licence?.required || !req.url.startsWith("/api/")) return;
    if (req.url.startsWith("/api/licence") || req.url === "/api/health") return;
    if (!licence.isValid())
      return reply.code(401).send({ error: "Please sign in", code: "licence" });
  });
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
