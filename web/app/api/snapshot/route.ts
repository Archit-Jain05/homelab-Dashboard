import { authorize } from "@/lib/server/auth";
import { helper, notify } from "@/lib/server/helper";
import { PORTALS } from "@/lib/portals";
import { toAlerts, type Event } from "@/lib/homelab";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!authorize(req)) return Response.json({ error: "Log in first" }, { status: 401 });
  try {
    const [snap, history] = await Promise.all([helper<object>("snapshot", undefined, 40_000), notify<{ events: Event[] }>("events", undefined, 5000).catch(() => null)]);
    // the notification history has the whole story; without it (service down, first hours) the watchers' own stamps stay
    return Response.json({ ...snap, ...(history?.events.length ? { alerts: toAlerts(history.events) } : {}), portals: PORTALS });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
