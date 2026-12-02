import { useEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { AppName } from "./AppName";

interface Licence {
  shop: string;
  user: string;
  name: string;
  role: "owner" | "staff";
  paidUntil: string;
  expiresAt: string;
}
type LicenceState =
  | { required: false }
  | { required: true; ok: true; licence: Licence; lastChecked: string | null }
  | {
      required: true;
      ok: false;
      reason: "signed-out" | "expired" | "refused";
      message: string;
      user?: string;
    };

const useLicence = create<{ st: LicenceState | null; load: () => Promise<void> }>((set) => ({
  st: null,
  load: async () => {
    try {
      const r = await fetch("/api/licence");
      if (r.ok) set({ st: (await r.json()) as LicenceState });
    } catch {
      /* local server not up yet: try again on the next check */
    }
  },
}));

async function post(path: string, body?: unknown): Promise<LicenceState> {
  const r = await fetch(path, {
    method: "POST",
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(j.error ?? `Error ${r.status}`);
  return j as LicenceState;
}

/** Opens our buy / renew page (Razorpay) in the PC's normal browser. */
const openPay = (page: "buy" | "renew") => post("/api/licence/pay", { page });

/** Days from today (India) to a YYYY-MM-DD date. */
function daysUntil(date: string): number {
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  return Math.round((Date.parse(date) - Date.parse(today)) / 86400_000);
}
const niceDate = (d: string) =>
  new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** Shows the planner only to a signed-in shop (when this copy needs a licence). */
export function LicenceGate({ children }: { children: ReactNode }) {
  const { st, load } = useLicence();
  useEffect(() => {
    void load();
    // the licence can run out while the app is open; look again now and then
    const t = setInterval(() => void load(), 5 * 60_000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  if (!st) return <div className="p-6 text-sm text-neutral-500">Starting…</div>;
  if (st.required && !st.ok) return <SignIn st={st} />;
  return <>{children}</>;
}

function SignIn({ st }: { st: Extract<LicenceState, { ok: false }> }) {
  const [username, setUsername] = useState(st.user ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const canRenew = st.reason !== "signed-out" && !!st.user;

  async function checkAgain() {
    setChecking(true);
    setError(null);
    try {
      const r = (await post("/api/licence/check")) as LicenceState & { offline?: boolean };
      useLicence.setState({ st: r });
      if (r.offline) setError("Cannot reach the licence server. Please check the internet.");
      else if (r.required && !r.ok)
        setError("Not paid yet. If you just paid, wait a minute and check again.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="flex h-full items-center justify-center p-6">
      <form
        className="w-full max-w-sm space-y-4 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            useLicence.setState({ st: await post("/api/licence/sign-in", { username, password }) });
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <div className="mb-3 flex flex-col items-center gap-1">
            <img src="/fitkari-icon.png" alt="" className="h-20 w-20" />
            <h1>
              <AppName className="text-3xl" />
            </h1>
          </div>
          <p className="text-sm text-neutral-500">
            Sign in with your shop&apos;s username. This is needed once; after that the planner also
            works without internet.
          </p>
        </div>
        {st.message && !error && (
          <p className="rounded-md bg-amber-50 p-2.5 text-sm text-amber-900">{st.message}</p>
        )}
        {error && <p className="rounded-md bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
        {canRenew && (
          <div className="space-y-2 rounded-md border border-blue-200 bg-blue-50 p-3 text-sm">
            <div className="text-blue-900">
              Pay online to continue (UPI, card or net banking). It opens in your browser.
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className="flex-1 rounded-md bg-blue-600 py-1.5 font-semibold text-white hover:bg-blue-700"
                onClick={() => openPay("renew").catch((e: Error) => setError(e.message))}
              >
                Pay &amp; renew
              </button>
              <button
                type="button"
                disabled={checking}
                className="flex-1 rounded-md border border-blue-200 bg-white py-1.5 hover:bg-blue-50 disabled:opacity-60"
                onClick={checkAgain}
              >
                {checking ? "Checking…" : "I've paid, check again"}
              </button>
            </div>
          </div>
        )}
        <label className="block text-sm">
          <span className="text-neutral-600">Username</span>
          <input
            ref={first}
            className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        </label>
        <label className="block text-sm">
          <span className="text-neutral-600">Password</span>
          <input
            type="password"
            className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <button
          disabled={busy}
          className="w-full rounded-md bg-blue-600 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <p className="text-center text-sm text-neutral-500">
          New shop?{" "}
          <button
            type="button"
            className="text-blue-700 underline"
            onClick={() => openPay("buy").catch((e: Error) => setError(e.message))}
          >
            Buy the planner
          </button>
          {!canRenew && (
            <>
              {" · "}Subscription ended?{" "}
              <button
                type="button"
                className="text-blue-700 underline"
                onClick={() => openPay("renew").catch((e: Error) => setError(e.message))}
              >
                Renew
              </button>
            </>
          )}
        </p>
      </form>
    </div>
  );
}

/** Header: which shop is signed in, when it is paid until, and sign out. */
export function AccountMenu() {
  const st = useLicence((s) => s.st);
  const [open, setOpen] = useState(false);
  if (!st?.required || !st.ok) return null;
  const lic = st.licence;
  const left = daysUntil(lic.paidUntil);
  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm hover:bg-neutral-100"
        title="Your shop's account"
      >
        {left <= 7 && <span className="text-amber-600">⚠</span>}
        <span className="max-w-48 truncate">{lic.shop}</span>
        <span className="text-xs text-neutral-500">▾</span>
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-1 w-64 space-y-2 rounded-md border border-neutral-200 bg-white p-3 text-sm shadow-lg">
          <div>
            <div className="font-semibold">{lic.shop}</div>
            <div className="text-xs text-neutral-500">
              Signed in as {lic.name || lic.user} ({lic.role === "owner" ? "owner" : "staff"})
            </div>
          </div>
          <div className={left <= 7 ? "text-amber-700" : "text-neutral-600"}>
            Paid until {niceDate(lic.paidUntil)}
            {left <= 7 && (
              <div className="text-xs">
                {left <= 0 ? "Ends today." : `Ends in ${left} day${left === 1 ? "" : "s"}.`} Please
                renew so the planner keeps working.
              </div>
            )}
          </div>
          <button
            className={
              left <= 7
                ? "w-full rounded-md bg-blue-600 py-1.5 font-semibold text-white hover:bg-blue-700"
                : "w-full rounded-md border border-neutral-300 py-1.5 hover:bg-neutral-100"
            }
            onClick={() => {
              void openPay("renew");
              setOpen(false);
            }}
          >
            Pay &amp; renew online
          </button>
          <button
            className="w-full rounded-md border border-neutral-300 py-1.5 hover:bg-neutral-100"
            onClick={async () => {
              if (!confirm("Sign out on this computer? You'll need the internet to sign in again."))
                return;
              useLicence.setState({ st: await post("/api/licence/sign-out") });
              setOpen(false);
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
