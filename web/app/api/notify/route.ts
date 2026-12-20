import { authorize, sameOrigin } from "@/lib/server/auth";
import { notify } from "@/lib/server/helper";
import type { NotifyInfo } from "@/lib/homelab";

export const dynamic = "force-dynamic";
const fail = (e: unknown) => Response.json({ error: (e as Error).message }, { status: 502 });

/** The switches, and for the phone app (a token, not the browser's cookie) the channel and the key that opens the sealed texts. */
export async function GET(req: Request) {
  const who = authorize(req);
  if (!who) return Response.json({ error: "Log in first" }, { status: 401 });
  try {
    const { types, push } = await notify<NotifyInfo>("info");
    return Response.json({ types, push: who === "cookie" ? { ready: push.ready } : push }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return fail(e);
  }
}

/** {"set": "backup=off"} turns one kind on or off for every phone; {"test": true} sends a test notification. */
export async function POST(req: Request) {
  const who = authorize(req);
  if (!who) return Response.json({ error: "Log in first" }, { status: 401 });
  if (who === "cookie" && !sameOrigin(req)) return Response.json({ error: "Refused: request from another site" }, { status: 403 });
  const body = await req.json().catch(() => null);
  const change = typeof body?.set === "string" && /^[a-z]{1,20}=(on|off)$/.test(body.set) ? body.set : null;
  if (!change && body?.test !== true) return Response.json({ error: "Unknown setting" }, { status: 400 });
  try {
    return Response.json((await (change ? notify("set", change) : notify("test"))) ?? {});
  } catch (e) {
    return fail(e);
  }
}
