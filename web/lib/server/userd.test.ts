import { describe, expect, it } from "vitest";
import { allowed, unlockHeader, unlockToken } from "./userd";

describe("terminal and files proxy", () => {
  it("passes on only the requests the service has", () => {
    expect(allowed("GET", "files")).toBe(true);
    expect(allowed("POST", "term/ab_-1/input")).toBe(true);
    expect(allowed("PUT", "file")).toBe(true);
    for (const [m, p] of [["GET", "unlock"], ["GET", "trash"], ["POST", "file"], ["GET", "files/../x"], ["POST", "term/a/b/input"], ["DELETE", "file"]]) expect(allowed(m, p)).toBe(false);
  });
  it("reads only its own cookie", () => {
    const req = (cookie: string) => new Request("http://x", { headers: { cookie } });
    expect(unlockToken(req("hd=1.2; hdu=tok_-9"))).toBe("tok_-9");
    expect(unlockToken(req("xhdu=no"))).toBe("");
  });
  it("lets the tabs be listed and closed by number only, and reads the app's unlock header", () => {
    expect(allowed("GET", "term")).toBe(true);
    expect(allowed("POST", "term/tab")).toBe(true);
    expect(allowed("DELETE", "term/tab/3")).toBe(true);
    for (const p of ["term/tab/0", "term/tab/x", "term/tab/1/2", "term/tab/../1"]) expect(allowed("DELETE", p)).toBe(false);
    const req = (h: Record<string, string>) => new Request("http://pi/api", { headers: h });
    expect(unlockHeader(req({ "x-homelab-unlock": "a".repeat(43) }))).toBe("a".repeat(43));
    expect(unlockHeader(req({ "x-homelab-unlock": "short" }))).toBe("");
    expect(unlockHeader(req({ "x-homelab-unlock": "a".repeat(43) + ";x" }))).toBe("");
  });
});
