import { authorize } from "@/lib/server/auth";
import { helper, notify } from "@/lib/server/helper";
import { PORTALS } from "@/lib/portals";
import { toAlerts, type Alert, type Event } from "@/lib/homelab";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!authorize(req)) return Response.json({ error: "Log in first" }, { status: 401 });
  try {
    const [snap, history] = await Promise.all([helper<{ alerts: Alert[] }>("snapshot", undefined, 40_000), notify<{ events: Event[]; cleared?: number }>("events", undefined, 5000).catch(() => null)]);
    const cleared = history?.cleared ?? 0;
    // the notification history has the whole story; without it (service down, first hours) the watchers' own stamps stay
    const alerts = history?.events.length ? toAlerts(history.events, Math.max(cleared, Date.now() / 1000 - 14 * 86400)) : snap.alerts.filter((a) => a.at > cleared);
    return Response.json({ ...snap, alerts, alertsCleared: cleared, portals: PORTALS });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
