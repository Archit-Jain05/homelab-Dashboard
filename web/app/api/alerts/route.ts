import { authorize, sameOrigin } from "@/lib/server/auth";
import { notify } from "@/lib/server/helper";
import { toAlerts, type Event } from "@/lib/homelab";

export const dynamic = "force-dynamic";
const fail = (e: unknown) => Response.json({ error: (e as Error).message }, { status: 500 });

/** Alert history: everything the Pi kept (60 days, up to 500), newest first, cleared or not. */
export async function GET(req: Request) {
  if (!authorize(req)) return Response.json({ error: "Log in first" }, { status: 401 });
  try {
    const { events, cleared } = await notify<{ events: Event[]; cleared?: number }>("events");
    return Response.json({ alerts: toAlerts(events, 0, events.length), cleared: cleared ?? 0 }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return fail(e);
  }
}

/** {"clear": true}: Alerts starts over on every phone and browser. The history keeps what was there. */
export async function POST(req: Request) {
  const who = authorize(req);
  if (!who) return Response.json({ error: "Log in first" }, { status: 401 });
  if (who === "cookie" && !sameOrigin(req)) return Response.json({ error: "Refused: request from another site" }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (body?.clear !== true) return Response.json({ error: "Unknown request" }, { status: 400 });
  try {
    return Response.json((await notify("clear")) ?? {});
  } catch (e) {
    return fail(e);
  }
}
