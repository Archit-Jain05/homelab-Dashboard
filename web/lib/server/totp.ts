// The dashboard's second step: a 6-digit code from an authenticator app (RFC 6238: HMAC-SHA1, 30-second steps), or a
// one-time backup code. Set up on the Pi with `sudo homelab-dash totp` (pi/homelab-dash, which uses the same maths).
// Each accepted code is remembered in STATE_DIR, so a code (or a backup code) works once.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32(text: string): Buffer {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of text.replace(/=+$/, "").toUpperCase()) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("bad base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function totpCode(secret: string, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", base32(secret)).update(msg).digest();
  const off = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(off) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export const backupHash = (code: string) => createHash("sha256").update(code.replace(/-/g, "").trim().toLowerCase()).digest("hex");

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// fails: wrong passwords in a row since the last good login or unlock (kept on disk, so a restart doesn't clear a lock)
type State = { last: number; used: string[]; fails?: number }; // the newest step a code was accepted for; backup codes already used
const DIR = process.env.STATE_DIR ?? "/var/lib/homelab-dash-web";
let memory: State = { last: 0, used: [], fails: 0 }; // when the state folder can't be written (development), memory only
function load(): State {
  try {
    return { ...memory, ...JSON.parse(readFileSync(/*turbopackIgnore: true*/ `${DIR}/2fa.json`, "utf8")) };
  } catch {
    return memory;
  }
}
function store(s: State) {
  memory = s;
  try {
    mkdirSync(DIR, { recursive: true });
    writeFileSync(`${DIR}/2fa.json.tmp`, JSON.stringify(s), { mode: 0o600 });
    renameSync(`${DIR}/2fa.json.tmp`, `${DIR}/2fa.json`);
  } catch {}
}

/** Backup codes not used yet. */
export const backupLeft = (auth: { backup?: string[] }) => {
  const used = load().used;
  return (auth.backup ?? []).filter((h) => !used.includes(h)).length;
};

/** With the authenticator on, this many wrong passwords in a row lock the password login until a code unlocks it. */
export const LOCK_AFTER = 5;
export const passwordLocked = (auth: { totp?: string }) => !!auth.totp && (load().fails ?? 0) >= LOCK_AFTER;
/** Counts a wrong password; true when that locked the login. */
export function passwordFailed(auth: { totp?: string }): boolean {
  if (!auth.totp) return false;
  const s = load();
  store({ ...s, fails: (s.fails ?? 0) + 1 });
  return (s.fails ?? 0) + 1 >= LOCK_AFTER;
}
export const clearFails = () => {
  const s = load();
  if (s.fails) store({ ...s, fails: 0 });
};

/** True when `code` is the current authenticator code (one step either side for clock drift) not used before, or an
 *  unused backup code. Either way it is then used up. */
export function secondFactorOk(auth: { totp?: string; backup?: string[] }, code: string, now = Date.now()): boolean {
  if (!auth.totp) return true;
  const c = code.replace(/\s/g, "");
  const state = load();
  if (/^\d{6}$/.test(c)) {
    const step = Math.floor(now / 30_000);
    for (const d of [-1, 0, 1]) {
      if (step + d > state.last && same(totpCode(auth.totp, step + d), c)) {
        store({ ...state, last: step + d });
        return true;
      }
    }
    return false;
  }
  const h = backupHash(c);
  if (c.length >= 10 && (auth.backup ?? []).some((b) => same(b, h)) && !state.used.includes(h)) {
    store({ ...state, used: [...state.used, h] });
    return true;
  }
  return false;
}
