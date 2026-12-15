import { describe, expect, it } from "vitest";
import { hostOf, loadPct, rate } from "./format";
import { groupPortals, PORTALS } from "./portals";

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
