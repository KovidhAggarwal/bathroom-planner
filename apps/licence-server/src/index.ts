import { ADMIN_PAGE } from "./admin-page";
import { ICON_PNG_BASE64 } from "./brand";
import { BUY_PAGE } from "./buy-page";
import { HttpError, body, iso, json, str } from "./http";
import { payAdminRoutes, payRoutes, type PayEnv } from "./pay";
import {
  DUMMY_HASH,
  checkPassword,
  hashPassword,
  hmac,
  readToken,
  sameText,
  signToken,
} from "./crypto";
import {
  DATE,
  MIN_PASSWORD,
  PROBLEM_TEXT,
  USERNAME,
  extendPaidUntil,
  licenceExpiry,
  normaliseUsername,
  shopProblem,
  todayIST,
  type LicencePayload,
} from "./logic";

export interface Env extends PayEnv {
  DB: D1Database;
  /** Password for the admin page (a Cloudflare secret). */
  ADMIN_PASSWORD: string;
  /** Ed25519 private key, PKCS#8 base64 (a Cloudflare secret). */
  SIGNING_KEY: string;
}

interface Shop {
  id: string;
  name: string;
  phone: string;
  city: string;
  active: number;
  paid_until: string;
  max_devices: number;
  notes: string;
  created_at: string;
}
interface User {
  id: string;
  shop_id: string;
  username: string;
  name: string;
  role: "owner" | "staff";
  password_hash: string;
}

const now = () => new Date();

// ---------------- the app: sign in, keep the licence fresh, sign out ----------------

async function issue(env: Env, shop: Shop, user: User, device: string): Promise<Response> {
  const t = now();
  const payload: LicencePayload = {
    v: 1,
    shopId: shop.id,
    shop: shop.name,
    userId: user.id,
    user: user.username,
    name: user.name,
    role: user.role,
    device,
    paidUntil: shop.paid_until,
    issuedAt: t.toISOString(),
    expiresAt: licenceExpiry(shop.paid_until, t).toISOString(),
  };
  return json({ token: await signToken(payload, env.SIGNING_KEY), licence: payload });
}

function refuseShop(shop: Shop) {
  const p = shopProblem(shop);
  if (p) throw new HttpError(403, PROBLEM_TEXT[p], p);
}

async function login(req: Request, env: Env): Promise<Response> {
  const b = await body<Record<string, unknown>>(req);
  const username = normaliseUsername(str(b.username, 40));
  const password = typeof b.password === "string" ? b.password : "";
  const device = str(b.deviceId, 64);
  const deviceName = str(b.deviceName, 100);
  if (!device) throw new HttpError(400, "Missing device id");

  const user = await env.DB.prepare("SELECT * FROM users WHERE username = ?")
    .bind(username)
    .first<User>();
  const ok = await checkPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, "Wrong username or password.", "login");

  const shop = await env.DB.prepare("SELECT * FROM shops WHERE id = ?")
    .bind(user.shop_id)
    .first<Shop>();
  if (!shop) throw new HttpError(401, "Wrong username or password.", "login");
  refuseShop(shop);

  const known = await env.DB.prepare("SELECT id FROM devices WHERE shop_id = ? AND device_id = ?")
    .bind(shop.id, device)
    .first<{ id: string }>();
  if (known) {
    await env.DB.prepare("UPDATE devices SET last_seen = ?, user_id = ?, name = ? WHERE id = ?")
      .bind(iso(), user.id, deviceName, known.id)
      .run();
  } else {
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM devices WHERE shop_id = ?")
      .bind(shop.id)
      .first<{ n: number }>();
    if ((n?.n ?? 0) >= shop.max_devices)
      throw new HttpError(
        403,
        `This shop already uses the planner on ${shop.max_devices} computer(s), the most allowed. ` +
          "Sign out on another computer, or ask us to allow more.",
        "devices",
      );
    await env.DB.prepare(
      "INSERT INTO devices (id, shop_id, device_id, name, user_id, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(crypto.randomUUID(), shop.id, device, deviceName, user.id, iso(), iso())
      .run();
  }
  return issue(env, shop, user, device);
}

/** The app sends its current licence (even an expired one); we answer with a fresh one. */
async function refresh(req: Request, env: Env): Promise<Response> {
  const b = await body<{ token?: unknown }>(req);
  const old = await readToken<LicencePayload>(str(b.token, 4000), env.SIGNING_KEY);
  if (!old) throw new HttpError(401, "Please sign in again.", "login");
  const user = await env.DB.prepare("SELECT * FROM users WHERE id = ?")
    .bind(old.userId)
    .first<User>();
  const shop = user
    ? await env.DB.prepare("SELECT * FROM shops WHERE id = ?").bind(user.shop_id).first<Shop>()
    : null;
  const dev = shop
    ? await env.DB.prepare("SELECT id FROM devices WHERE shop_id = ? AND device_id = ?")
        .bind(shop.id, old.device)
        .first<{ id: string }>()
    : null;
  if (!user || !shop || !dev) throw new HttpError(401, "Please sign in again.", "login");
  refuseShop(shop);
  await env.DB.prepare("UPDATE devices SET last_seen = ? WHERE id = ?").bind(iso(), dev.id).run();
  return issue(env, shop, user, old.device);
}

async function logout(req: Request, env: Env): Promise<Response> {
  const b = await body<{ token?: unknown }>(req);
  const old = await readToken<LicencePayload>(str(b.token, 4000), env.SIGNING_KEY);
  if (old)
    await env.DB.prepare("DELETE FROM devices WHERE shop_id = ? AND device_id = ?")
      .bind(old.shopId, old.device)
      .run();
  return json({ ok: true });
}

// ---------------- admin (you): shops, payments, logins ----------------

const COOKIE = "bp_admin";
const ADMIN_HOURS = 12;

async function adminCookie(env: Env): Promise<string> {
  const exp = String(Date.now() + ADMIN_HOURS * 3600_000);
  return `${exp}.${await hmac(env.SIGNING_KEY, exp)}`;
}

async function isAdmin(req: Request, env: Env): Promise<boolean> {
  const c = req.headers.get("cookie") ?? "";
  const v = c
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  if (!v) return false;
  const [exp, sig] = v.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return sameText(sig, await hmac(env.SIGNING_KEY, exp));
}

const cookieHeader = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

function checkNewUser(username: string, password: string) {
  if (!USERNAME.test(username))
    throw new HttpError(400, "Username: 3–40 small letters or digits (. - _ allowed)");
  if (password.length < MIN_PASSWORD)
    throw new HttpError(400, `Password: at least ${MIN_PASSWORD} characters`);
}

async function addUser(
  env: Env,
  shopId: string,
  b: Record<string, unknown>,
  role: "owner" | "staff",
) {
  const username = normaliseUsername(str(b.username, 40));
  const password = typeof b.password === "string" ? b.password : "";
  checkNewUser(username, password);
  if (await env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first())
    throw new HttpError(409, "That username is taken");
  await env.DB.prepare(
    "INSERT INTO users (id, shop_id, username, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      crypto.randomUUID(),
      shopId,
      username,
      str(b.name, 100),
      role,
      await hashPassword(password),
      iso(),
    )
    .run();
}

async function admin(req: Request, env: Env, path: string): Promise<Response> {
  const m = req.method;
  if (path === "/admin/api/login" && m === "POST") {
    const b = await body<{ password?: unknown }>(req);
    const pw = typeof b.password === "string" ? b.password : "";
    if (!env.ADMIN_PASSWORD || !(await sameText(pw, env.ADMIN_PASSWORD)))
      throw new HttpError(401, "Wrong admin password");
    return json({ ok: true }, 200, {
      "set-cookie": cookieHeader(await adminCookie(env), ADMIN_HOURS * 3600),
    });
  }
  if (path === "/admin/api/logout" && m === "POST")
    return json({ ok: true }, 200, { "set-cookie": cookieHeader("", 0) });
  if (!(await isAdmin(req, env))) throw new HttpError(401, "Please sign in", "admin");

  const pay = await payAdminRoutes(req, env, path);
  if (pay) return pay;

  // list everything for the admin page
  if (path === "/admin/api/shops" && m === "GET") {
    const [shops, users, devices, payments] = await Promise.all([
      env.DB.prepare("SELECT * FROM shops ORDER BY name").all<Shop>(),
      env.DB.prepare(
        "SELECT id, shop_id, username, name, role, created_at FROM users ORDER BY role, username",
      ).all(),
      env.DB.prepare("SELECT * FROM devices ORDER BY last_seen DESC").all(),
      env.DB.prepare("SELECT * FROM payments ORDER BY paid_on DESC, created_at DESC").all(),
    ]);
    return json({
      today: todayIST(),
      shops: shops.results,
      users: users.results,
      devices: devices.results,
      payments: payments.results,
    });
  }

  if (path === "/admin/api/shops" && m === "POST") {
    const b = await body<Record<string, unknown>>(req);
    const name = str(b.name, 120);
    const paidUntil = str(b.paidUntil, 10);
    if (!name) throw new HttpError(400, "Shop name is needed");
    if (!DATE.test(paidUntil)) throw new HttpError(400, "Paid until: a date like 2027-01-31");
    checkNewUser(
      normaliseUsername(str(b.username, 40)),
      typeof b.password === "string" ? b.password : "",
    );
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO shops (id, name, phone, city, active, paid_until, max_devices, notes, created_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)",
    )
      .bind(
        id,
        name,
        str(b.phone, 30),
        str(b.city, 60),
        paidUntil,
        Math.max(1, Math.min(50, Number(b.maxDevices) || 2)),
        str(b.notes, 1000),
        iso(),
      )
      .run();
    try {
      await addUser(
        env,
        id,
        { username: b.username, password: b.password, name: b.ownerName },
        "owner",
      );
    } catch (e) {
      await env.DB.prepare("DELETE FROM shops WHERE id = ?").bind(id).run();
      throw e;
    }
    return json({ id });
  }

  let r = path.match(/^\/admin\/api\/shops\/([\w-]+)$/);
  if (r && m === "PATCH") {
    const id = r[1]!;
    const b = await body<Record<string, unknown>>(req);
    const sets: string[] = [];
    const vals: unknown[] = [];
    const set = (col: string, v: unknown) => {
      sets.push(`${col} = ?`);
      vals.push(v);
    };
    if (typeof b.active === "boolean") set("active", b.active ? 1 : 0);
    if (b.paidUntil !== undefined) {
      if (!DATE.test(str(b.paidUntil, 10)))
        throw new HttpError(400, "Paid until: a date like 2027-01-31");
      set("paid_until", str(b.paidUntil, 10));
    }
    if (b.maxDevices !== undefined)
      set("max_devices", Math.max(1, Math.min(50, Number(b.maxDevices) || 1)));
    for (const [k, col, max] of [
      ["name", "name", 120],
      ["phone", "phone", 30],
      ["city", "city", 60],
      ["notes", "notes", 1000],
    ] as const)
      if (typeof b[k] === "string") set(col, str(b[k], max));
    if (!sets.length) throw new HttpError(400, "Nothing to change");
    const res = await env.DB.prepare(`UPDATE shops SET ${sets.join(", ")} WHERE id = ?`)
      .bind(...vals, id)
      .run();
    if (!res.meta.changes) throw new HttpError(404, "No such shop");
    return json({ ok: true });
  }

  r = path.match(/^\/admin\/api\/shops\/([\w-]+)\/payments$/);
  if (r && m === "POST") {
    const id = r[1]!;
    const b = await body<Record<string, unknown>>(req);
    const months = Math.round(Number(b.months));
    const amount = Math.round(Number(b.amount));
    if (!(months >= 1 && months <= 60)) throw new HttpError(400, "Months: 1 to 60");
    if (!(amount >= 0)) throw new HttpError(400, "Amount in rupees");
    const shop = await env.DB.prepare("SELECT * FROM shops WHERE id = ?").bind(id).first<Shop>();
    if (!shop) throw new HttpError(404, "No such shop");
    const paidUntil = extendPaidUntil(shop.paid_until, months);
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO payments (id, shop_id, amount, months, method, reference, note, paid_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        id,
        amount,
        months,
        str(b.method, 30),
        str(b.reference, 100),
        str(b.note, 300),
        DATE.test(str(b.paidOn, 10)) ? str(b.paidOn, 10) : todayIST(),
        iso(),
      ),
      env.DB.prepare("UPDATE shops SET paid_until = ?, active = 1 WHERE id = ?").bind(
        paidUntil,
        id,
      ),
    ]);
    return json({ paidUntil });
  }

  r = path.match(/^\/admin\/api\/shops\/([\w-]+)\/users$/);
  if (r && m === "POST") {
    const id = r[1]!;
    if (!(await env.DB.prepare("SELECT 1 FROM shops WHERE id = ?").bind(id).first()))
      throw new HttpError(404, "No such shop");
    const b = await body<Record<string, unknown>>(req);
    await addUser(env, id, b, b.role === "owner" ? "owner" : "staff");
    return json({ ok: true });
  }

  r = path.match(/^\/admin\/api\/users\/([\w-]+)\/password$/);
  if (r && m === "POST") {
    const b = await body<{ password?: unknown }>(req);
    const pw = typeof b.password === "string" ? b.password : "";
    if (pw.length < MIN_PASSWORD)
      throw new HttpError(400, `Password: at least ${MIN_PASSWORD} characters`);
    const res = await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?")
      .bind(await hashPassword(pw), r[1]!)
      .run();
    if (!res.meta.changes) throw new HttpError(404, "No such user");
    return json({ ok: true });
  }

  r = path.match(/^\/admin\/api\/users\/([\w-]+)$/);
  if (r && m === "DELETE") {
    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(r[1]!).run();
    return json({ ok: true });
  }

  r = path.match(/^\/admin\/api\/devices\/([\w-]+)$/);
  if (r && m === "DELETE") {
    await env.DB.prepare("DELETE FROM devices WHERE id = ?").bind(r[1]!).run();
    return json({ ok: true });
  }

  throw new HttpError(404, "Not found");
}

// ---------------- routing ----------------

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const path = new URL(req.url).pathname;
    try {
      if (req.method === "POST" && path === "/v1/login") return await login(req, env);
      if (req.method === "POST" && path === "/v1/refresh") return await refresh(req, env);
      if (req.method === "POST" && path === "/v1/logout") return await logout(req, env);
      if (path.startsWith("/v1/pay/")) {
        const r = await payRoutes(req, env, path);
        if (r) return r;
      }
      if (path === "/buy" || path === "/renew")
        return new Response(BUY_PAGE, {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "x-frame-options": "DENY",
            "referrer-policy": "same-origin",
          },
        });
      if (path === "/icon.png")
        return new Response(
          Uint8Array.from(atob(ICON_PNG_BASE64), (c) => c.charCodeAt(0)),
          {
            headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" },
          },
        );
      if (path === "/health") return json({ ok: true, service: "bp-licences" });
      if (path === "/") return Response.redirect(new URL("/buy", req.url).toString(), 302);
      if (path === "/admin" || path === "/admin/")
        return new Response(ADMIN_PAGE, {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "content-security-policy":
              "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'",
            "x-frame-options": "DENY",
          },
        });
      if (path.startsWith("/admin/api/")) return await admin(req, env, path);
      return json({ error: "Not found" }, 404);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, code: e.code }, e.status);
      console.error(e);
      return json({ error: "Server error" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
