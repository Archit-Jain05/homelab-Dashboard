import { describe, expect, it } from "vitest";
import { claude, memory, type Snapshot } from "./homelab";
import { keepRead, notices, unread } from "./notices";

const snap = (over: Partial<Snapshot> = {}): Snapshot => ({
  totalMb: 4000, systemMb: 500, tempC: 40, diskUsedPct: 5, diskGb: 1000, diskErrors: 0,
  backup: { at: 1000, ok: true, running: false },
  apps: [
    { id: "n8n", name: "n8n", state: "running", running: true, memMb: 300, port: 5678, protected: false },
    { id: "mm", name: "MoneyMind", state: "stopped", running: false, memMb: 0, port: null, protected: false },
  ],
  sessions: [], alerts: [{ text: "Disk trend", at: 900, attention: true }, { text: "Backup done", at: 800, attention: false }],
  services: [{ name: "cloudflared", active: false }, { name: "smbd", active: false }],
  trends: { memory: [], temp: [], disk: [] }, ...over,
});

describe("notices", () => {
  it("lists problems now, then the Pi's alerts", () => {
    const list = notices(snap());
    expect(list.map((n) => n.text)).toEqual(["MoneyMind is stopped", "The Cloudflare tunnel is down", "Disk trend", "Backup done"]);
    expect(list[0]).toMatchObject({ now: true, tone: "bad", start: "mm" }); // a stopped app can be started from the drawer
    expect(list[2]).toMatchObject({ now: false, tone: "warn", at: 900 });
    expect(list[3].tone).toBe("info");
  });

  it("forgets read marks for things that went away, so they come back unread", () => {
    const before = notices(snap());
    const read = before.map((n) => n.id);
    expect(unread(before, read)).toBe(0);
    const after = notices(snap({ apps: snap().apps.map((a) => ({ ...a, state: "running", running: true })) }));
    const kept = keepRead(read, after);
    expect(kept).not.toContain("app:mm:stopped");
    expect(unread(notices(snap()), kept)).toBe(1); // MoneyMind stops again: unread
  });
});

describe("claude", () => {
  it("counts every open session once, and its memory once", () => {
    const live = (id: string, project: string | null, managed: boolean, memMb: number) => ({ id, name: id, where: project ?? "~", project, busy: false, startedAt: 1, memMb, managed });
    const d = snap({
      sessions: [{ name: "Kira", running: true, starting: false, memMb: 150 }, { name: "Shop", running: true, starting: false, memMb: 60 }, { name: "Off", running: false, starting: false, memMb: 0 }],
      liveSessions: [live("terminal", null, false, 200), live("in Kira", "Kira", true, 90)],
    });
    expect(claude(d)).toEqual({ count: 3, memMb: 410 }); // the terminal, the one inside Kira's server, and Shop's server waiting
    expect(memory(d).segments.at(-1)?.mb).toBe(410);
    expect(claude(snap())).toEqual({ count: 0, memMb: 0 }); // an older helper
  });
});
