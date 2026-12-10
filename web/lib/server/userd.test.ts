import { describe, expect, it } from "vitest";
import { allowed, unlockToken } from "./userd";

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
});
