// Single-user login. The password hash and signing secret live in AUTH_FILE (written by pi/homelab-dash password).
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

export const COOKIE = "hd";
export const DAYS = 30; // the phone app's token
// A browser login lasts while a dashboard page is open: the page renews it every 30 s (components/KeepLogin.tsx), so it
// ends a few minutes after the last window closes, and the next visit asks for the password.
export const LIVE_MS = 3 * 60_000;
// totp, backup: the authenticator (homelab-dash totp). wsecret signs widget keys, so changing the password (a new
// `secret`: every login ends) leaves the desktop, lock-screen and phone widgets working; older files use `secret`.
type Auth = { salt: string; hash: string; secret: string; wsecret?: string; totp?: string; backup?: string[] };

let known: Auth | null = null; // as last read
export function loadAuth(file = process.env.AUTH_FILE ?? "/etc/homelab-dash/auth.json"): Auth | null {
  try {
    return (known = JSON.parse(readFileSync(/*turbopackIgnore: true*/ file, "utf8")));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return (known = null); // no password set yet: nobody can log in
    // The disk is failing. That says nothing about who is logged in: a "no" here once signed every phone out.
    if (known) return known;
    throw e;
  }
}

const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

export function checkPassword(auth: Auth, password: string): boolean {
  const given = scryptSync(password, Buffer.from(auth.salt, "base64"), 32, { N: 16384, r: 8, p: 1 });
  return same(given, Buffer.from(auth.hash, "base64"));
}

const hmac = (key: string, text: string) => createHmac("sha256", Buffer.from(key, "base64")).update(text).digest("base64url");
const sign = (auth: Auth, text: string) => hmac(auth.secret, text);
const signWidget = (auth: Auth, text: string) => hmac(auth.wsecret ?? auth.secret, text);

/** A new password's salt and scrypt hash, as pi/homelab-dash writes them (the helper stores them as "salt:hash"). */
export function hashPassword(password: string) {
  const salt = randomBytes(16);
  return { salt: salt.toString("base64"), hash: scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 }).toString("base64") };
}

export function makeToken(auth: Auth, now = Date.now(), lifetime = DAYS * 86400_000): string {
  const expires = String(now + lifetime);
  return `${expires}.${sign(auth, expires)}`;
}

export function validToken(auth: Auth | null, token: string | undefined, now = Date.now()): boolean {
  if (!auth || !token) return false;
  const [expires, mac, extra] = token.split(".");
  if (!expires || !mac || extra !== undefined || !(Number(expires) > now)) return false;
  return same(Buffer.from(mac), Buffer.from(sign(auth, expires)));
}

/**
 * A widget key can only read the small summary at /api/widget: "w.<expires>.<mac>". It is signed over a different text
 * than a login token, so neither can stand in for the other. It lasts a year; changing the password ends it.
 */
export const WIDGET_DAYS = 365;
export function makeWidgetKey(auth: Auth, now = Date.now()): string {
  const expires = String(now + WIDGET_DAYS * 86400_000);
  return `w.${expires}.${signWidget(auth, `w.${expires}`)}`;
}
export function validWidgetKey(auth: Auth | null, key: string | undefined, now = Date.now()): boolean {
  if (!auth || !key) return false;
  const [w, expires, mac, extra] = key.split(".");
  if (w !== "w" || !expires || !mac || extra !== undefined || !(Number(expires) > now)) return false;
  return same(Buffer.from(mac), Buffer.from(signWidget(auth, `w.${expires}`)));
}

/** The browser's cookie: no Max-Age, so the browser drops it when it quits; the token inside runs out on its own anyway. */
export const sessionCookie = (token: string) => `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict`;

/** Who is asking: a browser (cookie), the phone app (bearer token), or nobody. */
export function authorize(req: Request, auth = loadAuth()): "cookie" | "bearer" | null {
  const bearer = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (bearer) return validToken(auth, bearer) ? "bearer" : null;
  const cookie = req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1];
  return validToken(auth, cookie) ? "cookie" : null;
}

/** A cookie is sent by the browser on its own, so a state-changing request must also come from our own page. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  try {
    return !!origin && new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

// Brute-force brake: after 5 wrong passwords, refuse for 5 minutes. ponytail: one global counter, fine for one user.
const fails: number[] = [];
export function locked(now = Date.now()): boolean {
  while (fails.length && now - fails[0] > 300_000) fails.shift();
  return fails.length >= 5;
}
export const failed = (now = Date.now()) => fails.push(now);
