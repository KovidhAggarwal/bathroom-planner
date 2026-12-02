/**
 * The shop's licence on this PC. The shop signs in once (online); the licence server answers with
 * a signed licence that this server checks by itself, so the planner works offline for up to
 * 7 days at a time. It renews quietly whenever the internet is there.
 *
 * Only active when BP_LICENCE_URL is set (the desktop app sets it). `pnpm dev` runs without.
 */
import { createPublicKey, randomUUID, verify } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";

/** Public half of the key the licence server signs with (the private half never leaves it). */
export const LICENCE_PUBLIC_KEY = "MCowBQYDK2VwAyEAIcda2sg7/wu41s/x7bsE6JErOwYmiFuGGvmbaLQVjDE=";

export interface Licence {
  v: 1;
  shopId: string;
  shop: string;
  userId: string;
  user: string;
  name: string;
  role: "owner" | "staff";
  device: string;
  paidUntil: string;
  issuedAt: string;
  expiresAt: string;
}

export type LicenceState =
  | { required: false }
  | { required: true; ok: true; licence: Licence; lastChecked: string | null }
  | {
      required: true;
      ok: false;
      reason: "signed-out" | "expired" | "refused";
      message: string;
      /** The username of the last licence on this PC, when there was one (for the renew page). */
      user?: string;
    };

const REFRESH_EVERY_MS = 6 * 3600_000;

/** Reads and checks a licence token: our signature, and not past its expiry. */
export function readLicence(token: string, publicKeyB64: string, now = new Date()) {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const key = createPublicKey({
      key: Buffer.from(publicKeyB64, "base64"),
      format: "der",
      type: "spki",
    });
    if (!verify(null, Buffer.from(body), key, Buffer.from(sig, "base64url"))) return null;
    const lic = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Licence;
    return { licence: lic, expired: Date.parse(lic.expiresAt) < now.getTime() };
  } catch {
    return null;
  }
}

interface Saved {
  token: string;
  lastChecked: string | null;
  /** Set when the server said no (switched off / not paid): shown on the sign-in screen. */
  refused?: string;
}

export class LicenceKeeper {
  private readonly file: string;
  private readonly deviceFile: string;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly dataDir: string,
    readonly serverUrl: string | undefined,
    private readonly publicKey = LICENCE_PUBLIC_KEY,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    this.file = join(dataDir, "licence.json");
    this.deviceFile = join(dataDir, "device.json");
  }

  get required() {
    return !!this.serverUrl;
  }

  /** A random id for this PC, made once (counts towards the shop's computer limit). */
  deviceId(): string {
    try {
      const d = JSON.parse(readFileSync(this.deviceFile, "utf8")) as { id?: string };
      if (d.id) return d.id;
    } catch {
      /* first time */
    }
    const id = randomUUID();
    writeFileSync(this.deviceFile, JSON.stringify({ id }));
    return id;
  }

  private load(): Saved | null {
    if (!existsSync(this.file)) return null;
    try {
      return JSON.parse(readFileSync(this.file, "utf8")) as Saved;
    } catch {
      return null;
    }
  }

  private save(s: Saved | null) {
    if (s) writeFileSync(this.file, JSON.stringify(s));
    else rmSync(this.file, { force: true });
  }

  state(now = new Date()): LicenceState {
    if (!this.required) return { required: false };
    const s = this.load();
    const r = s ? readLicence(s.token, this.publicKey, now) : null;
    const user = r?.licence.user;
    if (s?.refused)
      return { required: true, ok: false, reason: "refused", message: s.refused, user };
    if (!s || !r) return { required: true, ok: false, reason: "signed-out", message: "" };
    if (r.expired)
      return {
        required: true,
        ok: false,
        reason: "expired",
        user,
        message:
          Date.parse(r.licence.expiresAt) >= Date.parse(`${r.licence.paidUntil}T18:00:00Z`)
            ? "Your subscription has ended. Please pay to continue, then sign in again."
            : "The planner needs the internet once every 7 days to check your subscription. " +
              "Please connect and sign in again.",
      };
    return { required: true, ok: true, licence: r.licence, lastChecked: s.lastChecked };
  }

  isValid(): boolean {
    const st = this.state();
    return !st.required || st.ok;
  }

  private async call(
    path: string,
    body: unknown,
  ): Promise<{ status: number; data: { error?: string; token?: unknown } }> {
    const r = await this.fetchFn(new URL(path, this.serverUrl), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    return {
      status: r.status,
      data: (await r.json().catch(() => ({}))) as { error?: string; token?: unknown },
    };
  }

  private accept(token: unknown): Licence {
    const r = typeof token === "string" ? readLicence(token, this.publicKey) : null;
    if (!r) throw new Error("The licence server sent a licence this app cannot check.");
    this.save({ token: token as string, lastChecked: new Date().toISOString() });
    return r.licence;
  }

  async signIn(username: string, password: string): Promise<Licence> {
    if (!this.required) throw new Error("Sign-in is not needed here");
    let res;
    try {
      res = await this.call("/v1/login", {
        username,
        password,
        deviceId: this.deviceId(),
        deviceName: hostname(),
      });
    } catch {
      throw new Error("Cannot reach the licence server. Please check the internet and try again.");
    }
    if (res.status !== 200) throw new Error(res.data?.error ?? `Sign-in failed (${res.status})`);
    return this.accept(res.data.token);
  }

  /**
   * Renew quietly. No internet: keep the licence we have. Server says no: lock.
   * `force` asks again even after a "no" (the shop says it has paid now).
   */
  async refresh(force = false): Promise<"ok" | "offline" | "no" | "skipped"> {
    const s = this.load();
    if (!this.required || !s || (s.refused && !force)) return "skipped";
    let res;
    try {
      res = await this.call("/v1/refresh", { token: s.token });
    } catch {
      return "offline"; // fine until the licence expires
    }
    if (res.status === 200) {
      this.accept(res.data.token);
      return "ok";
    }
    if (res.status === 401) this.save(null);
    else if (res.status === 403)
      this.save({ ...s, refused: res.data?.error ?? "Your account is not active." });
    return "no";
  }

  /** Our buy page (new shop) or renew page (with this PC's username filled in). */
  payUrl(page: "buy" | "renew"): string | null {
    if (!this.serverUrl) return null;
    const url = new URL(`/${page}`, this.serverUrl);
    const s = this.load();
    const user = s ? readLicence(s.token, this.publicKey)?.licence.user : undefined;
    if (page === "renew" && user) url.searchParams.set("u", user);
    return url.toString();
  }

  async signOut(): Promise<void> {
    const s = this.load();
    this.save(null);
    if (s && this.required) await this.call("/v1/logout", { token: s.token }).catch(() => {});
  }

  /** Renew now and every 6 hours while the app is open. */
  start() {
    if (!this.required || this.timer) return;
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), REFRESH_EVERY_MS);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
