import { randomBytes, scryptSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { authorize, checkPassword, COOKIE, failed, hashPassword, LIVE_MS, loadAuth, locked, makeToken, makeWidgetKey, sameOrigin, sessionCookie, validToken, validWidgetKey } from "./auth";

const salt = randomBytes(16);
const auth = {
  salt: salt.toString("base64"),
  hash: scryptSync("correct horse battery", salt, 32, { N: 16384, r: 8, p: 1 }).toString("base64"),
  secret: randomBytes(32).toString("base64"),
};
const req = (headers: Record<string, string>) => new Request("http://pi/api", { headers });

describe("auth", () => {
  it("a file that can't be read is not a logout, a missing one is", () => {
    const dir = mkdtempSync(join(tmpdir(), "hd-"));
    const file = join(dir, "auth.json");
    expect(loadAuth(file)).toBe(null);
    expect(() => loadAuth(dir)).toThrow(); // a folder: any error but "not there"
    writeFileSync(file, JSON.stringify(auth));
    expect(loadAuth(file)).toEqual(auth);
    expect(loadAuth(dir)).toEqual(auth); // as it was last read
    writeFileSync(file, "\0\0");
    expect(loadAuth(file)).toEqual(auth);
    rmSync(dir, { recursive: true });
    expect(loadAuth(file)).toBe(null);
  });
  it("accepts only the right password", () => {
    expect(checkPassword(auth, "correct horse battery")).toBe(true);
    expect(checkPassword(auth, "correct horse")).toBe(false);
  });
  it("rejects expired, altered, foreign and missing tokens", () => {
    const t = makeToken(auth);
    expect(validToken(auth, t)).toBe(true);
    expect(validToken(auth, t, Date.now() + 31 * 86400_000)).toBe(false);
    expect(validToken(auth, `9${t}`)).toBe(false);
    expect(validToken(auth, `${t}x`)).toBe(false);
    expect(validToken(auth, `${t}.x`)).toBe(false);
    expect(validToken({ ...auth, secret: randomBytes(32).toString("base64") }, t)).toBe(false);
    expect(validToken(null, t)).toBe(false);
    expect(validToken(auth, undefined)).toBe(false);
  });
  it("ends a browser login minutes after the page stops renewing it, and when the browser quits", () => {
    const t = makeToken(auth, 1_000, LIVE_MS);
    expect(validToken(auth, t, 1_000 + LIVE_MS - 1)).toBe(true);
    expect(validToken(auth, t, 1_000 + LIVE_MS + 1)).toBe(false);
    expect(sessionCookie(t)).not.toMatch(/Max-Age|Expires/i);
  });
  it("reads the token from the cookie or the bearer header", () => {
    const t = makeToken(auth);
    expect(authorize(req({ cookie: `a=1; ${COOKIE}=${t}` }), auth)).toBe("cookie");
    expect(authorize(req({ authorization: `Bearer ${t}` }), auth)).toBe("bearer");
    expect(authorize(req({ cookie: `x${COOKIE}=${t}` }), auth)).toBe(null);
    expect(authorize(req({}), auth)).toBe(null);
  });
  it("only trusts its own origin", () => {
    expect(sameOrigin(req({ origin: "http://pi", host: "pi" }))).toBe(true);
    expect(sameOrigin(req({ origin: "http://evil.example", host: "pi" }))).toBe(false);
    expect(sameOrigin(req({ host: "pi" }))).toBe(false);
  });
  it("locks after five wrong passwords and unlocks later", () => {
    for (let i = 0; i < 5; i++) failed(1000);
    expect(locked(2000)).toBe(true);
    expect(locked(1000 + 300_001)).toBe(false);
  });

  it("a password change ends logins but keeps widget keys", () => {
    const old = { ...auth };
    const token = makeToken(old);
    const key = makeWidgetKey(old);
    const { salt, hash } = hashPassword("a brand new password");
    // what the helper writes: new salt, hash and login secret; the widget secret is the old login secret
    const changed = { salt, hash, secret: randomBytes(32).toString("base64"), wsecret: old.secret };
    expect(checkPassword(changed, "a brand new password")).toBe(true);
    expect(checkPassword(changed, "correct horse battery")).toBe(false);
    expect(validToken(changed, token)).toBe(false);
    expect(validWidgetKey(changed, key)).toBe(true);
    expect(validWidgetKey(changed, makeWidgetKey(changed))).toBe(true);
  });
});
