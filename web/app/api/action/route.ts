import { authorize, sameOrigin } from "@/lib/server/auth";
import { helper, notify } from "@/lib/server/helper";

const ACTIONS = ["app.start", "app.stop", "app.restart", "app.logs", "session.start", "session.stop", "live.stop", "past.start", "backup.run", "claude.hi", "claude.schedule", "pi.reboot", "pi.shutdown", "fan.set"];
const SCHEDULE = /^([0-9]{1,3}=)?(([01][0-9]|2[0-3]):[0-5][0-9]|off)$/; // "08:00" or "off" for every account, "2=08:00" or "2=off" for one; the helper checks it again

export async function POST(req: Request) {
  const who = authorize(req);
  if (!who) return Response.json({ error: "Log in first" }, { status: 401 });
  if (who === "cookie" && !sameOrigin(req)) return Response.json({ error: "Refused: request from another site" }, { status: 403 });
  const body = req.headers.get("content-type")?.startsWith("application/json") ? await req.json().catch(() => null) : null;
  if (!body || !ACTIONS.includes(body.action) || (body.target !== undefined && typeof body.target !== "string"))
    return Response.json({ error: "Unknown action" }, { status: 400 });
  if (body.action === "claude.schedule" && !SCHEDULE.test(body.target ?? "")) return Response.json({ error: "The time must be HH:MM (24-hour) or off" }, { status: 400 });
  // say goodbye first: the phones hear it was meant, and the outside watcher doesn't call it an outage
  if (body.action === "pi.reboot" || body.action === "pi.shutdown") await notify("leaving", body.action.slice(3), 10_000).catch(() => {});
  try {
    return Response.json((await helper(body.action, body.target)) ?? {});
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
