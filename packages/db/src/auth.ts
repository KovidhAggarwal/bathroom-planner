import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { count, eq, lt } from "drizzle-orm";
import type { Db } from "./index";
import { sessions, users } from "./schema";

/** What the web app may know about the signed-in person (never the password hash). */
export interface User {
  id: string;
  username: string;
  name: string;
  role: "owner" | "staff";
}

export const SESSION_DAYS = 30;
const KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEYLEN);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function checkPassword(password: string, stored: string): boolean {
  const [kind, saltHex, hashHex] = stored.split("$");
  if (kind !== "scrypt" || !saltHex || !hashHex) return false;
  const want = Buffer.from(hashHex, "hex");
  const got = scryptSync(password, Buffer.from(saltHex, "hex"), want.length);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Usernames: 3–40 letters, digits, dot, dash, underscore; stored lower-case. */
export const USERNAME = /^[a-z0-9._-]{3,40}$/;
export const MIN_PASSWORD = 8;

export function normaliseUsername(u: string): string {
  return u.trim().toLowerCase();
}

export function countUsers(db: Db): number {
  return db.select({ n: count() }).from(users).get()?.n ?? 0;
}

export function createUser(
  db: Db,
  input: { username: string; password: string; name?: string; role: User["role"] },
): User {
  const username = normaliseUsername(input.username);
  if (!USERNAME.test(username))
    throw new Error("Username: 3–40 letters or digits (dot, dash, underscore allowed)");
  if (input.password.length < MIN_PASSWORD)
    throw new Error(`Password must be at least ${MIN_PASSWORD} characters`);
  if (db.select().from(users).where(eq(users.username, username)).get())
    throw new Error("That username is taken");
  const user: User = {
    id: randomUUID(),
    username,
    name: (input.name ?? "").trim().slice(0, 100),
    role: input.role,
  };
  db.insert(users)
    .values({
      ...user,
      passwordHash: hashPassword(input.password),
      createdAt: new Date().toISOString(),
    })
    .run();
  return user;
}

const toUser = (r: typeof users.$inferSelect): User => ({
  id: r.id,
  username: r.username,
  name: r.name,
  role: r.role,
});

/** The user if the username and password match, else null. */
export function verifyLogin(db: Db, username: string, password: string): User | null {
  const row = db
    .select()
    .from(users)
    .where(eq(users.username, normaliseUsername(username)))
    .get();
  if (!row) {
    // same work as a real check, so a wrong username takes as long as a wrong password
    checkPassword(password, `scrypt$${"0".repeat(32)}$${"0".repeat(KEYLEN * 2)}`);
    return null;
  }
  return checkPassword(password, row.passwordHash) ? toUser(row) : null;
}

export function setPassword(db: Db, userId: string, password: string): void {
  if (password.length < MIN_PASSWORD)
    throw new Error(`Password must be at least ${MIN_PASSWORD} characters`);
  db.update(users)
    .set({ passwordHash: hashPassword(password) })
    .where(eq(users.id, userId))
    .run();
  // signing out everywhere else is the point of changing a password
  db.delete(sessions).where(eq(sessions.userId, userId)).run();
}

const sha = (token: string) => createHash("sha256").update(token).digest("hex");

/** Start a session; returns the secret token for the cookie. */
export function createSession(db: Db, userId: string, now = new Date()): string {
  const token = randomBytes(32).toString("base64url");
  db.insert(sessions)
    .values({
      tokenHash: sha(token),
      userId,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + SESSION_DAYS * 86400_000).toISOString(),
    })
    .run();
  // tidy up old ones now and then
  db.delete(sessions).where(lt(sessions.expiresAt, now.toISOString())).run();
  return token;
}

export function userForSession(db: Db, token: string, now = new Date()): User | null {
  const row = db
    .select({ u: users, expiresAt: sessions.expiresAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, sha(token)))
    .get();
  if (!row || row.expiresAt < now.toISOString()) return null;
  return toUser(row.u);
}

export function deleteSession(db: Db, token: string): void {
  db.delete(sessions)
    .where(eq(sessions.tokenHash, sha(token)))
    .run();
}
