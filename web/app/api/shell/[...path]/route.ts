import { Readable } from "node:stream";
import { authorize, sameOrigin } from "@/lib/server/auth";
import { allowed, unlockCookie, unlockHeader, unlockToken, userd } from "@/lib/server/userd";

const refuse = (error: string, status: number) => Response.json({ error }, { status });

async function handle(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  // the browser (its cookie, and a same-origin check on anything that changes something) or the phone app (its token)
  const who = authorize(req);
  if (!who) return refuse("Log in first", 401);
  if (who === "cookie" && req.method !== "GET" && !sameOrigin(req)) return refuse("Refused: request from another site", 403);
  const path = (await params).path.join("/");
  if (!allowed(req.method, path)) return refuse("Unknown request", 404);

  const url = new URL(req.url);
  const headers: Record<string, string> = { "x-unlock": who === "cookie" ? unlockToken(req) : unlockHeader(req) };
  const length = req.headers.get("content-length");
  if (length) headers["content-length"] = length;
  const body = req.body ? Readable.fromWeb(req.body as Parameters<typeof Readable.fromWeb>[0]) : undefined;

  const reply = await userd(req.method, `/${path}${url.search}`, headers, body).catch((e: Error) => e);
  if (reply instanceof Error) return refuse(reply.message, 502); // the terminal pages retry on this one
  req.signal.addEventListener("abort", () => reply.destroy()); // closing the tab closes the shell

  const status = reply.statusCode ?? 502;
  const out = new Headers({ "cache-control": "no-store, no-transform", "x-content-type-options": "nosniff", "x-accel-buffering": "no" }); // no-transform: pass bytes through uncompressed, so lengths stay true; x-accel-buffering: the proxy (nginx) passes the terminal's stream on as it comes

  if (path === "unlock" && status === 200) {
    const chunks: Buffer[] = [];
    for await (const chunk of reply) chunks.push(Buffer.from(chunk));
    const token = JSON.parse(Buffer.concat(chunks).toString("utf8")).token;
    if (who === "bearer") return Response.json({ token }, { headers: out }); // the app keeps it in memory only
    out.set("set-cookie", unlockCookie(token)); // the page never sees it
    return Response.json({}, { headers: out });
  }
  if (path === "lock" && who === "cookie") out.set("set-cookie", unlockCookie(""));

  out.set("content-type", reply.headers["content-type"] ?? "application/json");
  if (path === "file" && req.method === "GET" && status === 200) {
    const name = (url.searchParams.get("path") ?? "").split("/").pop() || "download";
    out.set("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/'/g, "%27")}`); // never shown in the page
  }
  if (reply.headers["content-length"]) out.set("content-length", reply.headers["content-length"]);
  return new Response(Readable.toWeb(reply) as ReadableStream, { status, headers: out });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
