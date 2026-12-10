import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// RFC 6238 test secret "12345678901234567890" in base32
const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("authenticator", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.STATE_DIR = mkdtempSync(join(tmpdir(), "2fa-"));
  });

  it("matches the RFC 6238 test vectors (last 6 digits)", async () => {
    const { totpCode } = await import("./totp");
    expect(totpCode(SECRET, Math.floor(59 / 30))).toBe("287082");
    expect(totpCode(SECRET, Math.floor(1111111109 / 30))).toBe("081804");
    expect(totpCode(SECRET, Math.floor(1234567890 / 30))).toBe("005924");
  });

  it("takes the current code once, allows 30 s of clock drift, refuses older ones", async () => {
    const { secondFactorOk, totpCode } = await import("./totp");
    const now = 1_800_000_000_000, step = Math.floor(now / 30_000), auth = { totp: SECRET };
    expect(secondFactorOk(auth, totpCode(SECRET, step - 1), now)).toBe(true);
    expect(secondFactorOk(auth, totpCode(SECRET, step - 1), now)).toBe(false); // used
    expect(secondFactorOk(auth, totpCode(SECRET, step), now)).toBe(true);
    expect(secondFactorOk(auth, totpCode(SECRET, step - 2), now + 30_000)).toBe(false); // too old
    expect(secondFactorOk(auth, "000000x", now)).toBe(false);
    expect(secondFactorOk({}, "", now)).toBe(true); // no authenticator set up
  });

  it("takes each backup code once", async () => {
    const { secondFactorOk, backupHash } = await import("./totp");
    const auth = { totp: SECRET, backup: [backupHash("a1b2c-3d4e5")] };
    expect(secondFactorOk(auth, "A1B2C-3D4E5")).toBe(true);
    expect(secondFactorOk(auth, "a1b2c3d4e5")).toBe(false);
    expect(secondFactorOk(auth, "ffffff-fffff")).toBe(false);
  });

  it("locks the password login after 5 wrong passwords in a row, until a code unlocks it", async () => {
    const { passwordFailed, passwordLocked, clearFails } = await import("./totp");
    const auth = { totp: SECRET };
    for (let i = 1; i < 5; i++) expect(passwordFailed(auth)).toBe(false);
    expect(passwordLocked(auth)).toBe(false);
    expect(passwordFailed(auth)).toBe(true);
    expect(passwordLocked(auth)).toBe(true);
    vi.resetModules(); // survives a restart: the count is on disk
    const again = await import("./totp");
    expect(again.passwordLocked(auth)).toBe(true);
    again.clearFails();
    expect(again.passwordLocked(auth)).toBe(false);
    expect(passwordLocked({})).toBe(false); // no authenticator: never locked this way
    expect(passwordFailed({})).toBe(false);
    clearFails();
  });
});
