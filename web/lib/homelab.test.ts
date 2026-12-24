import { describe, expect, it } from "vitest";
import { ago, hiTimes, memory, size, type App, type ClaudeHi, type Snapshot, toAlerts } from "./homelab";

const app = (id: string, memMb: number, running = true): App => ({ id, name: id, state: running ? "running" : "stopped", running, memMb, port: null, protected: false });
const snap: Snapshot = {
  totalMb: 3777, systemMb: 600, tempC: 40, diskUsedPct: 5, diskGb: 984, diskErrors: 0,
  backup: { at: null, ok: false, running: false },
  apps: [app("immich", 800), app("nextcloud", 200), app("n8n", 300), app("tailscale", 40), app("money", 999, false)],
  sessions: [{ name: "a", running: true, starting: false, memMb: 150 }, { name: "b", running: false, starting: false, memMb: 0 }],
  alerts: [], trends: { memory: [], temp: [], disk: [] },
};

describe("memory", () => {
  it("adds up to the Pi's total", () => {
    const m = memory(snap);
    expect(m.segments.reduce((s, p) => s + p.mb, 0) + m.freeMb).toBe(snap.totalMb);
  });
  it("gives every app a segment in id order, stopped apps at 0 MB", () => {
    expect(memory(snap).segments.map((s) => [s.id, s.mb])).toEqual([["immich", 800], ["money", 0], ["n8n", 300], ["nextcloud", 200], ["tailscale", 40], ["system", 600], ["sessions", 150]]);
  });
  it("keeps an app's colour when another app stops", () => {
    const colour = (s: Snapshot, id: string) => memory(s).segments.find((x) => x.id === id)!.color;
    const stopped = { ...snap, apps: snap.apps.map((a) => (a.id === "immich" ? { ...a, running: false, state: "stopped" as const, memMb: 0 } : a)) };
    for (const id of ["n8n", "nextcloud", "tailscale"]) expect(colour(stopped, id)).toBe(colour(snap, id));
  });
  it("flags low memory and never goes negative", () => {
    expect(memory(snap).low).toBe(false);
    expect(memory({ ...snap, systemMb: 99999 })).toMatchObject({ freeMb: 0, low: true });
  });
  it("says how long ago in words", () => {
    const now = 1_000_000_000_000;
    expect(ago(null, now)).toBe("never");
    expect(ago(now / 1000 - 20, now)).toBe("just now");
    expect(ago(now / 1000 - 12 * 60, now)).toBe("12 min ago");
    expect(ago(now / 1000 - 9 * 3600, now)).toBe("9 h ago");
    expect(ago(now / 1000 - 3 * 86400, now)).toBe("3 days ago");
  });
  it("formats sizes", () => {
    expect(size(880)).toBe("880 MB");
    expect(size(1727)).toBe("1.7 GB");
  });
});

describe("hiTimes", () => {
  const base: ClaudeHi = { at: null, lastAt: null, lastOk: null, lastText: "", running: false };
  const acct = (number: number, at: string | null) => ({ number, label: `a${number}@example.test`, at, lastAt: null, lastOk: null });

  it("says off when no account has a time", () => {
    expect(hiTimes(base)).toBe("Off");
    expect(hiTimes({ ...base, accounts: [acct(1, null), acct(2, null)] })).toBe("Off");
  });
  it("names one shared time once, and different times in order", () => {
    expect(hiTimes({ ...base, at: "08:00", accounts: [acct(1, "08:00"), acct(2, "08:00")] })).toBe("Every day 08:00");
    expect(hiTimes({ ...base, at: "08:00", accounts: [acct(2, "09:30"), acct(1, "08:00")] })).toBe("Every day 08:00 and 09:30");
  });
  it("still reads the single time of a helper from before per-account times", () => {
    expect(hiTimes({ ...base, at: "07:00" })).toBe("Every day 07:00");
  });
});

describe("toAlerts", () => {
  const e = (title: string, level: "bad" | "ok" | "info", tag: string, at: number) => ({ id: title, type: "apps", level, title, text: level === "bad" ? "why" : "", tag, at });
  it("keeps a problem marked only until something newer settles it", () => {
    const list = toAlerts([e("n8n is running again", "ok", "app:n8n", 3), e("Immich is down", "bad", "app:immich", 2), e("n8n is down", "bad", "app:n8n", 1)]);
    expect(list.map((a) => [a.text, a.attention])).toEqual([["n8n is running again", false], ["Immich is down", true], ["n8n is down", false]]);
    expect(list[1]).toEqual({ text: "Immich is down", at: 2, attention: true, detail: "why" });
    expect("detail" in list[0]).toBe(false);
  });
  it("leaves out what came before a clear, and keeps a problem settled by something after it", () => {
    const list = toAlerts([e("n8n is running again", "ok", "app:n8n", 30), e("n8n is down", "bad", "app:n8n", 20), e("Immich is down", "bad", "app:immich", 10)], 15);
    expect(list.map((a) => [a.text, a.attention])).toEqual([["n8n is running again", false], ["n8n is down", false]]);
    expect(toAlerts([e("a", "ok", "a", 3), e("b", "ok", "b", 2)], 0, 1).map((a) => a.text)).toEqual(["a"]);
  });
});
