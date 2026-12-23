import { afterEach, expect, it, vi } from "vitest";
import { openLink } from "./shellLink";

const text = new TextDecoder();
const bytes = (s: string) => new TextEncoder().encode(s);
const stop = new AbortController();
afterEach(() => vi.restoreAllMocks());

/** A Pi that keeps the output and takes numbered keys, as userd does. */
function pi(over: Partial<{ stream: boolean; holds: boolean; loseReply: number }> = {}) {
  const asked: string[] = [];
  const keys: string[] = [];
  let output = "";
  let say: (() => void) | null = null;
  let dead = false;
  let told = 0;
  const ask = async (path: string, init: RequestInit): Promise<Response | null> => {
    asked.push(path);
    const query = new URLSearchParams(path.split("?")[1]);
    if (path.includes("/input")) {
      const n = query.get("n");
      const typed = await (init.body as Blob).text();
      if (n === null) keys.push(typed);
      else keys[Number(n)] = typed;
      return over.loseReply!-- === 0 ? null : new Response("{}");
    }
    if (dead) return new Response("{}", { status: 410 });
    let at = Number(query.get("from") ?? told); // an older service only knows what it has already told
    if (query.get("stream") && over.holds) return new Promise((r) => init.signal!.addEventListener("abort", () => r(null)));
    if (!query.get("stream")) {
      while (output.length <= at && !dead) await new Promise((r) => setTimeout(r, 2));
      told = output.length;
      return dead ? new Response("{}", { status: 410 }) : new Response(output.slice(at));
    }
    return new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new Uint8Array([0]));
          say = () => {
            if (output.length > at) c.enqueue(bytes(output.slice(at) + "\0"));
            at = output.length;
          };
          say();
          cut = () => {
            say = null;
            cut = () => {};
            c.error(new Error("gone"));
          };
        },
      }),
    );
  };
  let cut = () => {};
  over.loseReply ??= -1;
  return { ask: ask as never, asked, keys, print: (s: string) => ((output += s), say?.()), cut: () => cut(), die: () => ((dead = true), cut()) };
}

function link(p: ReturnType<typeof pi>, stream = true) {
  const seen = { text: "", ended: 0, lost: 0 };
  const l = openLink({ id: "v", stream, ask: p.ask, signal: stop.signal, write: (b) => (seen.text += text.decode(b)), lost: () => seen.lost++, ended: () => seen.ended++, patience: { first: 30, silent: 500, pause: 5 } });
  return { ...l, seen };
}

it("shows output from one request, without the signs of life, and goes on after a cut", async () => {
  const p = pi();
  const { seen } = link(p);
  p.print("one ");
  await vi.waitFor(() => expect(seen.text).toBe("one "));
  p.print("two ");
  await vi.waitFor(() => expect(seen.text).toBe("one two "));
  expect(p.asked).toEqual(["term/v/output?from=0&stream=1"]);
  p.cut();
  p.print("three");
  await vi.waitFor(() => expect(seen.text).toBe("one two three"));
  expect(p.asked.at(-1)).toBe("term/v/output?from=8&stream=1");
  p.die();
  await vi.waitFor(() => expect(seen.ended).toBe(1));
});

it("asks for complete replies when something on the way holds the stream back", async () => {
  const p = pi({ holds: true });
  const { seen } = link(p);
  p.print("a");
  await vi.waitFor(() => expect(seen.text).toBe("a"));
  p.print("b");
  await vi.waitFor(() => expect(seen.text).toBe("ab"));
  expect(p.asked.slice(0, 3)).toEqual(["term/v/output?from=0&stream=1", "term/v/output?from=0", "term/v/output?from=1"]);
  p.die();
});

it("sends keys without waiting, numbered, and again when a reply is lost", async () => {
  const p = pi({ loseReply: 1 });
  const { type } = link(p);
  for (const c of "abcdef") type(bytes(c));
  expect(p.asked.filter((a) => a.includes("input"))).toHaveLength(3); // three on their way; the rest goes together
  await vi.waitFor(() => expect(p.keys.join("")).toBe("abcdef"));
  await vi.waitFor(() => expect(p.asked.filter((a) => a.endsWith("?n=1"))).toHaveLength(2));
  p.die();
});

it("goes one request at a time with an older service", async () => {
  const p = pi();
  const { type, seen } = link(p, false);
  p.print("x");
  for (const c of "abc") type(bytes(c));
  await vi.waitFor(() => expect(p.keys).toEqual(["a", "bc"]));
  await vi.waitFor(() => expect(seen.text).toContain("x"));
  expect(p.asked.every((a) => !a.includes("?"))).toBe(true);
  p.die();
});
