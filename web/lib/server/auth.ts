// Single-user login. The password hash and signing secret live in AUTH_FILE (written by pi/homelab-dash password).
import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

export const COOKIE = "hd";
export const DAYS = 30;
type Auth = { salt: string; hash: string; secret: string };

export function loadAuth(file = process.env.AUTH_FILE ?? "/etc/homelab-dash/auth.json"): Auth | null {
  try {
    return JSON.parse(readFileSync(/*turbopackIgnore: true*/ file, "utf8"));
  } catch {
    return null; // no password set yet: nobody can log in
  }
}

const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

export function checkPassword(auth: Auth, password: string): boolean {
  const given = scryptSync(password, Buffer.from(auth.salt, "base64"), 32, { N: 16384, r: 8, p: 1 });
  return same(given, Buffer.from(auth.hash, "base64"));
}

const sign = (auth: Auth, text: string) => createHmac("sha256", Buffer.from(auth.secret, "base64")).update(text).digest("base64url");

export function makeToken(auth: Auth, now = Date.now()): string {
  const expires = String(now + DAYS * 86400_000);
  return `${expires}.${sign(auth, expires)}`;
}

export function validToken(auth: Auth | null, token: string | undefined, now = Date.now()): boolean {
  if (!auth || !token) return false;
  const [expires, mac, extra] = token.split(".");
  if (!expires || !mac || extra !== undefined || !(Number(expires) > now)) return false;
  return same(Buffer.from(mac), Buffer.from(sign(auth, expires)));
}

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
