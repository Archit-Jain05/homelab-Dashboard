import { describe, expect, it } from "vitest";
import { memory, size, type App, type Snapshot } from "./homelab";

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
  it("names the three biggest running apps and groups the rest", () => {
    expect(memory(snap).segments.map((s) => [s.name, s.mb])).toEqual([["immich", 800], ["n8n", 300], ["nextcloud", 200], ["System and others", 640], ["Claude sessions", 150]]);
  });
  it("flags low memory and never goes negative", () => {
    expect(memory(snap).low).toBe(false);
    expect(memory({ ...snap, systemMb: 99999 })).toMatchObject({ freeMb: 0, low: true });
  });
  it("formats sizes", () => {
    expect(size(880)).toBe("880 MB");
    expect(size(1727)).toBe("1.7 GB");
  });
});
