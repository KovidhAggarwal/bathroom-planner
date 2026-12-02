/**
 * Online payments with Razorpay.
 *
 *  - New shop: the buy page (/buy) sends the shop's details, we make a Razorpay order, the shop pays
 *    in Razorpay's window, and we make the shop and its owner login straight away.
 *  - Renew: the renew page (/renew) takes a username and adds the months to that shop.
 *
 * A payment counts once Razorpay's signature checks out: either the page sends it back right after
 * paying (/v1/pay/verify), or Razorpay tells us itself (/v1/pay/webhook), in case the page was
 * closed. Both lead to `fulfil`, which runs only once per order.
 */
import { hashPassword, sameText } from "./crypto";
import { HttpError, body, iso, json, str } from "./http";
import {
  MIN_PASSWORD,
  USERNAME,
  addMonths,
  extendPaidUntil,
  normaliseUsername,
  todayIST,
} from "./logic";

export interface PayEnv {
  DB: D1Database;
  /** From the Razorpay dashboard (Account & Settings → API keys). Cloudflare secrets. */
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  /** The secret you type when adding the webhook in Razorpay. */
  RAZORPAY_WEBHOOK_SECRET?: string;
  /** Only for local tests (a pretend Razorpay). Normally unset. */
  RAZORPAY_API?: string;
}

export const PLANS = {
  month: { months: 1, label: "1 month", setting: "price_month" },
  year: { months: 12, label: "1 year", setting: "price_year" },
} as const;
export type PlanId = keyof typeof PLANS;

/** Where shops download the app after buying. */
export const APP_DOWNLOAD =
  "https://github.com/KovidhAggarwal/bathroom-planner-releases/releases/latest";

const SETTING_KEYS = ["price_month", "price_year", "new_shop_devices", "contact"] as const;

interface Order {
  id: string;
  kind: "new" | "renew";
  shop_id: string | null;
  username: string;
  plan: PlanId;
  months: number;
  amount: number;
  details: string;
  status: "created" | "paid";
  payment_id: string | null;
  created_at: string;
  paid_at: string | null;
}

export const payEnabled = (env: PayEnv) => !!(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);

export async function getSettings(env: PayEnv): Promise<Record<string, string>> {
  const rows = await env.DB.prepare("SELECT key, value FROM settings").all<{
    key: string;
    value: string;
  }>();
  return Object.fromEntries(rows.results.map((r) => [r.key, r.value]));
}

export async function planList(env: PayEnv) {
  const s = await getSettings(env);
  return (Object.keys(PLANS) as PlanId[]).map((id) => ({
    id,
    label: PLANS[id].label,
    months: PLANS[id].months,
    price: Number(s[PLANS[id].setting]) || 0,
  }));
}

/** HMAC-SHA256 as hex, the way Razorpay signs things. */
export async function hmacHex(secret: string, text: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function signedBy(secret: string, text: string, signature: string): Promise<boolean> {
  return !!signature && sameText(await hmacHex(secret, text), signature.toLowerCase());
}

// ---------------- making an order ----------------

async function createOrder(req: Request, env: PayEnv): Promise<Response> {
  if (!payEnabled(env))
    throw new HttpError(503, "Online payment is not set up yet. Please contact us.", "off");
  const b = await body<Record<string, unknown>>(req);
  const kind = b.kind === "renew" ? "renew" : "new";
  const plan = str(b.plan, 10) as PlanId;
  if (!PLANS[plan]) throw new HttpError(400, "Please choose a plan");
  const username = normaliseUsername(str(b.username, 40));
  const price = (await planList(env)).find((p) => p.id === plan)!.price;
  if (!(price >= 1)) throw new HttpError(503, "This plan has no price yet. Please contact us.");

  let shopId: string | null = null;
  let shopName = "";
  let details: Record<string, string> = {};
  if (kind === "renew") {
    const row = await env.DB.prepare(
      "SELECT s.id, s.name FROM users u JOIN shops s ON s.id = u.shop_id WHERE u.username = ?",
    )
      .bind(username)
      .first<{ id: string; name: string }>();
    if (!row) throw new HttpError(404, "No shop has that username. Please check it.");
    shopId = row.id;
    shopName = row.name;
  } else {
    shopName = str(b.shopName, 120);
    const phone = str(b.phone, 30);
    const password = typeof b.password === "string" ? b.password : "";
    if (!shopName) throw new HttpError(400, "Please type the shop's name");
    if (phone.replace(/\D/g, "").length < 10)
      throw new HttpError(400, "Please type a phone number (10 digits)");
    if (!USERNAME.test(username))
      throw new HttpError(400, "Username: 3–40 small letters or digits (. - _ allowed), no spaces");
    if (password.length < MIN_PASSWORD)
      throw new HttpError(400, `Password: at least ${MIN_PASSWORD} characters`);
    if (await env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first())
      throw new HttpError(409, "That username is taken. Please pick another.");
    details = {
      name: shopName,
      phone,
      city: str(b.city, 60),
      ownerName: str(b.ownerName, 100),
      passwordHash: await hashPassword(password),
    };
  }

  const api = env.RAZORPAY_API || "https://api.razorpay.com";
  const r = await fetch(`${api}/v1/orders`, {
    method: "POST",
    headers: {
      authorization: `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      amount: price * 100, // paise
      currency: "INR",
      receipt: `bp-${Date.now().toString(36)}`,
      notes: { kind, username, plan, shop: shopName.slice(0, 200) },
    }),
  });
  const rz = (await r.json().catch(() => ({}))) as { id?: string };
  if (!r.ok || !rz.id) {
    console.error("razorpay order failed", r.status, JSON.stringify(rz).slice(0, 500));
    throw new HttpError(502, "Could not start the payment. Please try again in a minute.");
  }
  await env.DB.prepare(
    "INSERT INTO orders (id, kind, shop_id, username, plan, months, amount, details, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'created', ?)",
  )
    .bind(
      rz.id,
      kind,
      shopId,
      username,
      plan,
      PLANS[plan].months,
      price,
      JSON.stringify(details),
      iso(),
    )
    .run();
  return json({
    orderId: rz.id,
    keyId: env.RAZORPAY_KEY_ID,
    amount: price * 100,
    currency: "INR",
    shop: shopName,
    description: `Bathroom Planner, ${PLANS[plan].label}`,
    prefill: kind === "new" ? { name: details.ownerName, contact: details.phone } : {},
  });
}

// ---------------- after paying ----------------

export interface PayResult {
  kind: "new" | "renew";
  username: string;
  shop: string;
  paidUntil: string;
}

async function resultOf(env: PayEnv, orderId: string): Promise<PayResult> {
  const row = await env.DB.prepare(
    "SELECT o.kind, o.username, s.name AS shop, s.paid_until AS paidUntil FROM orders o JOIN shops s ON s.id = o.shop_id WHERE o.id = ?",
  )
    .bind(orderId)
    .first<PayResult>();
  if (!row)
    throw new HttpError(500, "Payment received, but something went wrong. Please contact us.");
  return row;
}

/** Gives the shop what it paid for. Safe to call twice for the same order. */
export async function fulfil(env: PayEnv, orderId: string, paymentId: string): Promise<PayResult> {
  const o = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(orderId).first<Order>();
  if (!o) throw new HttpError(404, "Unknown payment");
  const claimed = await env.DB.prepare(
    "UPDATE orders SET status = 'paid', payment_id = ?, paid_at = ? WHERE id = ? AND status = 'created'",
  )
    .bind(paymentId, iso(), orderId)
    .run();
  if (!claimed.meta.changes) return resultOf(env, orderId); // done already

  try {
    const payment = (shopId: string) =>
      env.DB.prepare(
        "INSERT INTO payments (id, shop_id, amount, months, method, reference, note, paid_on, created_at) VALUES (?, ?, ?, ?, 'Razorpay', ?, ?, ?, ?)",
      ).bind(
        crypto.randomUUID(),
        shopId,
        o.amount,
        o.months,
        paymentId,
        `${PLANS[o.plan]?.label ?? o.plan}, paid online`,
        todayIST(),
        iso(),
      );

    if (o.kind === "renew") {
      const shop = await env.DB.prepare("SELECT paid_until FROM shops WHERE id = ?")
        .bind(o.shop_id)
        .first<{ paid_until: string }>();
      if (!shop) throw new Error("shop gone");
      // the months are added; a shop you switched off stays off
      await env.DB.batch([
        payment(o.shop_id!),
        env.DB.prepare("UPDATE shops SET paid_until = ? WHERE id = ?").bind(
          extendPaidUntil(shop.paid_until, o.months),
          o.shop_id,
        ),
      ]);
    } else {
      const d = JSON.parse(o.details) as Record<string, string>;
      // the username could have been taken while they were paying: add a number then
      let username = o.username;
      while (await env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first())
        username = `${o.username}${Math.floor(10 + Math.random() * 90)}`;
      const devices = Number((await getSettings(env)).new_shop_devices) || 2;
      const shopId = crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO shops (id, name, phone, city, active, paid_until, max_devices, notes, created_at) VALUES (?, ?, ?, ?, 1, ?, ?, 'Bought online', ?)",
        ).bind(
          shopId,
          d.name ?? "Shop",
          d.phone ?? "",
          d.city ?? "",
          addMonths(todayIST(), o.months),
          devices,
          iso(),
        ),
        env.DB.prepare(
          "INSERT INTO users (id, shop_id, username, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, 'owner', ?, ?)",
        ).bind(crypto.randomUUID(), shopId, username, d.ownerName ?? "", d.passwordHash, iso()),
        payment(shopId),
        // keep the details for your records, but not the password
        env.DB.prepare(
          "UPDATE orders SET shop_id = ?, username = ?, details = ? WHERE id = ?",
        ).bind(shopId, username, JSON.stringify({ ...d, passwordHash: undefined }), orderId),
      ]);
    }
  } catch (e) {
    await env.DB.prepare("UPDATE orders SET status = 'created', payment_id = NULL WHERE id = ?")
      .bind(orderId)
      .run();
    throw e;
  }
  return resultOf(env, orderId);
}

async function verify(req: Request, env: PayEnv): Promise<Response> {
  const b = await body<Record<string, unknown>>(req);
  const orderId = str(b.orderId, 60);
  const paymentId = str(b.paymentId, 60);
  if (
    !payEnabled(env) ||
    !(await signedBy(env.RAZORPAY_KEY_SECRET!, `${orderId}|${paymentId}`, str(b.signature, 200)))
  )
    throw new HttpError(
      400,
      "We could not confirm this payment. If money was taken, please contact us with the payment id.",
    );
  return json(await fulfil(env, orderId, paymentId));
}

async function webhook(req: Request, env: PayEnv): Promise<Response> {
  const raw = await req.text();
  if (!env.RAZORPAY_WEBHOOK_SECRET) return json({ error: "Webhook not set up" }, 503);
  if (
    !(await signedBy(
      env.RAZORPAY_WEBHOOK_SECRET,
      raw,
      req.headers.get("x-razorpay-signature") ?? "",
    ))
  )
    return json({ error: "Bad signature" }, 400);
  const ev = JSON.parse(raw) as {
    event?: string;
    payload?: { payment?: { entity?: { id?: string; order_id?: string } } };
  };
  const p = ev.payload?.payment?.entity;
  if ((ev.event === "payment.captured" || ev.event === "order.paid") && p?.id && p.order_id) {
    const known = await env.DB.prepare("SELECT 1 FROM orders WHERE id = ?")
      .bind(p.order_id)
      .first();
    if (known) await fulfil(env, p.order_id, p.id);
  }
  return json({ ok: true });
}

/** Public payment routes. null = not a payment route. */
export async function payRoutes(req: Request, env: PayEnv, path: string): Promise<Response | null> {
  if (path === "/v1/pay/plans" && req.method === "GET") {
    const s = await getSettings(env);
    return json({
      enabled: payEnabled(env),
      test: (env.RAZORPAY_KEY_ID ?? "").startsWith("rzp_test_"),
      plans: await planList(env),
      contact: s.contact ?? "",
      download: APP_DOWNLOAD,
    });
  }
  if (req.method !== "POST") return null;
  if (path === "/v1/pay/order") return createOrder(req, env);
  if (path === "/v1/pay/verify") return verify(req, env);
  if (path === "/v1/pay/webhook") return webhook(req, env);
  return null;
}

/** Admin: prices and recent online payments. null = not one of these routes. */
export async function payAdminRoutes(
  req: Request,
  env: PayEnv,
  path: string,
): Promise<Response | null> {
  if (path !== "/admin/api/settings") return null;
  if (req.method === "PUT") {
    const b = await body<Record<string, unknown>>(req);
    const stmts = [];
    for (const k of SETTING_KEYS) {
      if (b[k] === undefined) continue;
      let v = str(String(b[k]), 200);
      if (k !== "contact") {
        const n = Math.round(Number(v));
        if (!(n >= 0 && n <= 10_000_000)) throw new HttpError(400, "Prices must be whole rupees");
        if (k === "new_shop_devices" && !(n >= 1 && n <= 50))
          throw new HttpError(400, "Computers: 1 to 50");
        v = String(n);
      }
      stmts.push(
        env.DB.prepare(
          "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ).bind(k, v),
      );
    }
    if (stmts.length) await env.DB.batch(stmts);
  } else if (req.method !== "GET") return null;
  const orders = await env.DB.prepare(
    "SELECT id, kind, username, plan, amount, status, payment_id, created_at, paid_at, details FROM orders ORDER BY created_at DESC LIMIT 30",
  ).all<Order>();
  return json({
    settings: await getSettings(env),
    razorpay: !payEnabled(env)
      ? "not set"
      : (env.RAZORPAY_KEY_ID ?? "").startsWith("rzp_test_")
        ? "test"
        : "live",
    webhook: !!env.RAZORPAY_WEBHOOK_SECRET,
    orders: orders.results.map((o) => {
      const d = JSON.parse(o.details || "{}") as Record<string, string>;
      return { ...o, details: undefined, shop: d.name ?? "", phone: d.phone ?? "" };
    }),
  });
}
