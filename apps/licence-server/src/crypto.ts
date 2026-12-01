/** Passwords, signed licences and the admin cookie, with the Web Crypto built into Workers. */

const enc = new TextEncoder();

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Workers allow at most 100 000 PBKDF2 rounds. */
const ROUNDS = 100_000;

async function pbkdf2(password: string, salt: Uint8Array, rounds: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds },
    key,
    256,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ROUNDS}$${b64url(salt)}$${b64url(await pbkdf2(password, salt, ROUNDS))}`;
}

/** Same time whether or not the bytes match. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [kind, rounds, salt, hash] = stored.split("$");
  if (kind !== "pbkdf2" || !rounds || !salt || !hash) return false;
  return sameBytes(await pbkdf2(password, fromB64url(salt), Number(rounds)), fromB64url(hash));
}

/** A hash that never matches: checked for unknown usernames so they take as long as real ones. */
export const DUMMY_HASH = `pbkdf2$${ROUNDS}$${"A".repeat(22)}$${"A".repeat(43)}`;

/** SIGNING_KEY = Ed25519 private key, PKCS#8, base64. The app holds the matching public key. */
async function signingKey(pkcs8b64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("pkcs8", fromB64(pkcs8b64), { name: "Ed25519" }, false, ["sign"]);
}

async function verifyKey(pkcs8b64: string): Promise<CryptoKey> {
  // public half: re-import as JWK and drop the private part
  const k = await crypto.subtle.importKey("pkcs8", fromB64(pkcs8b64), { name: "Ed25519" }, true, [
    "sign",
  ]);
  const jwk = (await crypto.subtle.exportKey("jwk", k)) as JsonWebKey;
  return crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x },
    { name: "Ed25519" },
    false,
    ["verify"],
  );
}

/** token = base64url(JSON) + "." + base64url(Ed25519 signature of that first part) */
export async function signToken(payload: unknown, pkcs8b64: string): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("Ed25519", await signingKey(pkcs8b64), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}

/** The payload if the token was signed by us (expiry is checked by the caller). */
export async function readToken<T>(token: string, pkcs8b64: string): Promise<T | null> {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify(
      "Ed25519",
      await verifyKey(pkcs8b64),
      fromB64url(sig),
      enc.encode(body),
    );
    return ok ? (JSON.parse(new TextDecoder().decode(fromB64url(body))) as T) : null;
  } catch {
    return null;
  }
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    enc.encode(`admin-cookie:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function hmac(secret: string, text: string): Promise<string> {
  return b64url(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(text)));
}

/** Compare two strings without leaking where they differ. */
export async function sameText(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  return sameBytes(new Uint8Array(x), new Uint8Array(y));
}
