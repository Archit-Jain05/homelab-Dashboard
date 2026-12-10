import { describe, expect, it } from "vitest";
import { hostOf, loadPct, problems, rate, sentence } from "./format";
import { groupPortals, PORTALS } from "./portals";
import type { App, Snapshot } from "./homelab";

const app = (name: string, state: App["state"] = "running"): App => ({ id: name, name, state, running: state !== "stopped", memMb: 100, port: null, protected: false });
const snap: Snapshot = {
  totalMb: 3777, systemMb: 600, tempC: 40, diskUsedPct: 5, diskGb: 984, diskErrors: 0,
  backup: { at: 1, ok: true, running: false },
  apps: [app("Immich"), app("n8n")],
  sessions: [], alerts: [], trends: { memory: [], temp: [], disk: [] },
};

describe("format", () => {
  it("writes bytes a second", () => {
    expect(rate(0)).toBe("0 B/s");
    expect(rate(820)).toBe("820 B/s");
    expect(rate(999.6)).toBe("1 kB/s");
    expect(rate(182_000)).toBe("182 kB/s");
    expect(rate(999_600)).toBe("1.0 MB/s");
    expect(rate(1_400_000)).toBe("1.4 MB/s");
    expect(rate(18_200_000)).toBe("18 MB/s");
  });
  it("turns load into a share of the cores", () => {
    expect(loadPct(0.42, 4)).toBe(11);
    expect(loadPct(6, 4)).toBe(150);
    expect(loadPct(1, 0)).toBe(100);
  });
  it("shortens addresses to their host", () => {
    expect(hostOf("https://dash.cloudflare.com/x?y=1")).toBe("dash.cloudflare.com");
    expect(hostOf("not a url")).toBe("not a url");
  });
  it("groups portals in first-seen order", () => {
    const g = groupPortals(PORTALS);
    expect(g.map((x) => x.group)).toEqual(["Network", "Cloud", "Code"]);
    expect(g.flatMap((x) => x.items)).toHaveLength(PORTALS.length);
    expect(groupPortals([])).toEqual([]);
  });
});

describe("problems", () => {
  it("is empty when all is well", () => {
    expect(problems(snap)).toEqual([]);
    expect(sentence(problems(snap))).toBe("Everything is running");
  });
  it("names one or two problems and counts more", () => {
    const one = { ...snap, apps: [app("Immich"), app("MoneyMind", "stopped")] };
    expect(sentence(problems(one))).toBe("MoneyMind is stopped");
    const two = { ...one, tempC: 65 };
    expect(sentence(problems(two))).toBe("MoneyMind is stopped, and the Pi is hot");
    const many = { ...two, diskErrors: 2, services: [{ name: "cloudflared", active: false }, { name: "smbd", active: false }] };
    expect(problems(many)).toEqual(["MoneyMind is stopped", "the Cloudflare tunnel is down", "the Pi is hot", "2 disk errors"]);
    expect(sentence(problems(many))).toBe("4 things need a look");
  });
  it("sums apps when more than two are down, and flags a failed backup and low memory", () => {
    const d = { ...snap, systemMb: 3500, apps: [app("a", "stopped"), app("b", "stopped"), app("c", "unhealthy")], backup: { at: 5, ok: false, running: false } };
    expect(problems(d)).toEqual(["3 apps are not running", "memory is low", "the last backup failed"]);
  });
});
