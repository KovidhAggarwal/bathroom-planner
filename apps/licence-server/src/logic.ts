/**
 * Pure rules (no database, no network), so they can be tested on their own.
 * Dates are Indian dates: a shop paid "until 2027-01-31" can use the app all of that day in India.
 */

/** Licence the app keeps on the PC. It works offline until `expiresAt`. */
export interface LicencePayload {
  v: 1;
  shopId: string;
  shop: string;
  userId: string;
  user: string;
  name: string;
  role: "owner" | "staff";
  device: string;
  /** Last paid day, YYYY-MM-DD. */
  paidUntil: string;
  issuedAt: string;
  expiresAt: string;
}

/** How long the app may run without reaching the server. */
export const OFFLINE_DAYS = 7;

export const USERNAME = /^[a-z0-9._-]{3,40}$/;
export const MIN_PASSWORD = 8;
export const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const normaliseUsername = (u: string) => u.trim().toLowerCase();

const IST_MS = 5.5 * 3600_000;

/** Today's date in India, YYYY-MM-DD. */
export function todayIST(now = new Date()): string {
  return new Date(now.getTime() + IST_MS).toISOString().slice(0, 10);
}

/** The last moment of an Indian date (23:59:59 IST) as a real time. */
export function endOfDayIST(date: string): Date {
  return new Date(Date.parse(`${date}T23:59:59.999Z`) - IST_MS);
}

/** date + n months, keeping the day where possible (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

/** A payment of n months starts from today if the shop had run out, else from its paid date. */
export function extendPaidUntil(paidUntil: string, months: number, now = new Date()): string {
  const today = todayIST(now);
  return addMonths(paidUntil < today ? today : paidUntil, months);
}

export type ShopProblem = "suspended" | "expired" | null;

export function shopProblem(
  shop: { active: number | boolean; paid_until: string },
  now = new Date(),
): ShopProblem {
  if (!shop.active) return "suspended";
  if (shop.paid_until < todayIST(now)) return "expired";
  return null;
}

export const PROBLEM_TEXT: Record<Exclude<ShopProblem, null>, string> = {
  suspended: "This shop's account is switched off. Please contact us.",
  expired: "Your subscription has ended. Please pay to continue, then sign in again.",
};

/** When a licence issued now stops working: 7 days offline at most, never past the paid date. */
export function licenceExpiry(paidUntil: string, now = new Date()): Date {
  const offline = new Date(now.getTime() + OFFLINE_DAYS * 86400_000);
  const paid = endOfDayIST(paidUntil);
  return offline < paid ? offline : paid;
}
