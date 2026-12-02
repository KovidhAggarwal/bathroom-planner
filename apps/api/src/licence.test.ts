import { generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "@bp/db";
import { LicenceKeeper, type Licence } from "./licence";
import { buildServer } from "./server";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const PUB = publicKey.export({ type: "spki", format: "der" }).toString("base64");

function token(over: Partial<Licence> = {}): string {
  const lic: Licence = {
    v: 1,
    shopId: "s1",
    shop: "Test Shop",
    userId: "u1",
    user: "owner",
    name: "",
    role: "owner",
    device: "d1",
    paidUntil: "2099-01-01",
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86400_000).toISOString(),
    ...over,
  };
  const body = Buffer.from(JSON.stringify(lic)).toString("base64url");
  return `${body}.${sign(null, Buffer.from(body), privateKey).toString("base64url")}`;
}

/** A pretend licence server: answers with whatever the test sets. */
function fakeServer() {
  const calls: string[] = [];
  let reply: { status: number; body: unknown } | "offline" = { status: 200, body: {} };
  const fn = (async (url: URL) => {
    calls.push(url.pathname);
    if (reply === "offline") throw new TypeError("fetch failed");
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }) as unknown as typeof fetch;
  return { fn, calls, set: (r: typeof reply) => (reply = r) };
}

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "bp-lic-"));
  mkdirSync(join(dir, "models"));
  mkdirSync(join(dir, "photos"));
  const srv = fakeServer();
  const keeper = new LicenceKeeper(dir, "https://licences.example", PUB, srv.fn);
  return { dir, srv, keeper };
}

describe("licence", () => {
  it("is not needed when no licence server is set (pnpm dev)", () => {
    const k = new LicenceKeeper(mkdtempSync(join(tmpdir(), "bp-lic-")), undefined);
    expect(k.state()).toEqual({ required: false });
    expect(k.isValid()).toBe(true);
  });

  it("signs in, then works offline until the licence expires", async () => {
    const { srv, keeper } = setup();
    expect(keeper.state()).toMatchObject({ ok: false, reason: "signed-out" });
    srv.set({ status: 200, body: { token: token() } });
    await keeper.signIn("owner", "secret123");
    expect(keeper.state()).toMatchObject({ ok: true, licence: { shop: "Test Shop" } });
    srv.set("offline");
    await keeper.refresh();
    expect(keeper.isValid()).toBe(true);
  });

  it("refuses a licence not signed by our server", async () => {
    const { srv, keeper } = setup();
    const other = generateKeyPairSync("ed25519").privateKey;
    const body = Buffer.from(JSON.stringify({ expiresAt: "2099-01-01" })).toString("base64url");
    const forged = `${body}.${sign(null, Buffer.from(body), other).toString("base64url")}`;
    srv.set({ status: 200, body: { token: forged } });
    await expect(keeper.signIn("owner", "secret123")).rejects.toThrow(/cannot check/);
    expect(keeper.isValid()).toBe(false);
  });

  it("locks when the licence is too old or the shop is switched off", async () => {
    const { srv, keeper } = setup();
    srv.set({ status: 200, body: { token: token({ expiresAt: "2020-01-01T00:00:00Z" }) } });
    await keeper.signIn("owner", "secret123");
    expect(keeper.state()).toMatchObject({ ok: false, reason: "expired" });

    srv.set({ status: 200, body: { token: token() } });
    await keeper.signIn("owner", "secret123");
    srv.set({ status: 403, body: { error: "Switched off", code: "suspended" } });
    await keeper.refresh();
    expect(keeper.state()).toMatchObject({ ok: false, reason: "refused", message: "Switched off" });
  });

  it("opens the renew page, and unlocks after paying when asked to check again", async () => {
    const { dir, srv, keeper } = setup();
    const opened: string[] = [];
    const { db, close } = openDb(":memory:");
    const app = await buildServer({
      db,
      dataDir: dir,
      licence: keeper,
      openUrl: (u) => opened.push(u),
    });

    srv.set({ status: 200, body: { token: token() } });
    await keeper.signIn("owner", "secret123");
    srv.set({ status: 403, body: { error: "Your subscription has ended.", code: "expired" } });
    await keeper.refresh();
    expect(keeper.state()).toMatchObject({ ok: false, reason: "refused", user: "owner" });

    await app.inject({ method: "POST", url: "/api/licence/pay", payload: { page: "renew" } });
    expect(opened).toEqual(["https://licences.example/renew?u=owner"]);

    // a normal refresh does not ask again after a "no"; "check again" does
    srv.set({ status: 200, body: { token: token() } });
    await keeper.refresh();
    expect(keeper.isValid()).toBe(false);
    const res = await app.inject({ method: "POST", url: "/api/licence/check" });
    expect(res.json()).toMatchObject({ ok: true, offline: false });
    expect((await app.inject({ url: "/api/projects" })).statusCode).toBe(200);
    await app.close();
    close();
  });

  it("keeps designs locked until signed in", async () => {
    const { dir, srv, keeper } = setup();
    const { db, close } = openDb(":memory:");
    const app = await buildServer({ db, dataDir: dir, licence: keeper });
    expect((await app.inject({ url: "/api/projects" })).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/licence" })).json()).toMatchObject({ required: true });

    srv.set({ status: 401, body: { error: "Wrong username or password." } });
    const bad = await app.inject({
      method: "POST",
      url: "/api/licence/sign-in",
      payload: { username: "owner", password: "nope" },
    });
    expect(bad.json().error).toBe("Wrong username or password.");

    srv.set({ status: 200, body: { token: token() } });
    const good = await app.inject({
      method: "POST",
      url: "/api/licence/sign-in",
      payload: { username: "owner", password: "secret123" },
    });
    expect(good.json()).toMatchObject({ ok: true });
    expect((await app.inject({ url: "/api/projects" })).statusCode).toBe(200);

    await app.inject({ method: "POST", url: "/api/licence/sign-out" });
    expect(srv.calls).toContain("/v1/logout");
    expect((await app.inject({ url: "/api/projects" })).statusCode).toBe(401);
    await app.close();
    close();
  });
});
