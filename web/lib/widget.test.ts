import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { makeToken, makeWidgetKey, validToken, validWidgetKey } from "./server/auth";
import { widgetSummary } from "./widget";
import type { Snapshot } from "./homelab";

const auth = { salt: "", hash: "", secret: randomBytes(32).toString("base64") };
const app = (id: string, state: "running" | "stopped" | "unhealthy", memMb: number) => ({ id, name: id, state, running: state !== "stopped", memMb, port: null, protected: false });
const snap: Snapshot = {
  totalMb: 4000, systemMb: 1000, tempC: 41, diskUsedPct: 5, diskGb: 900, diskErrors: 0,
  backup: { at: 1_800_000_000 - 3600, ok: true, running: false },
  apps: [app("immich", "unhealthy", 700), app("n8n", "running", 300)],
  sessions: [{ name: "a", running: true, starting: false, memMb: 200 }],
  alerts: [{ text: "Disk trend", at: 1, attention: true }],
  trends: { memory: [1900, 1800], temp: [41], disk: [5] },
};

describe("widgets", () => {
  it("summarises a snapshot in flat values", () => {
    const w = widgetSummary(snap, 1_800_000_000 * 1000);
    expect(w).toMatchObject({ status: "immich is unhealthy", ok: false, appsUp: 1, appsTotal: 2, sessions: 1, freeMb: 1800, usedPct: 55, backupAgo: "1 h ago", attention: 1, alert: "Disk trend", trend: "1900,1800" });
    expect(Object.values(w).every((v) => typeof v !== "object")).toBe(true);
    expect(w.apps).toBe("immich=unhealthy;n8n=running");
    expect(w.alerts).toBe("!Disk trend=" + w.alerts.split("=")[1]);
    expect(widgetSummary({ ...snap, uptimeS: 45_060 }).uptime).toBe("12 h 31 min");
    expect(widgetSummary({ ...snap, uptimeS: 3 * 86400 + 4 * 3600 }).uptime).toBe("3 days 4 h");
    expect(widgetSummary(snap).uptimeS).toBe(-1);
  });
  it("keeps widget keys and login tokens apart", () => {
    const key = makeWidgetKey(auth);
    expect(validWidgetKey(auth, key)).toBe(true);
    expect(validToken(auth, key)).toBe(false); // a widget key cannot act
    expect(validWidgetKey(auth, makeToken(auth))).toBe(false);
    expect(validWidgetKey(auth, key.replace("w.", "w.9"))).toBe(false);
    expect(validWidgetKey(auth, key, Date.now() + 366 * 86400_000)).toBe(false);
    expect(validWidgetKey({ ...auth, secret: randomBytes(32).toString("base64") }, key)).toBe(false);
  });
});
