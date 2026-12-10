import { authorize, loadAuth, validWidgetKey } from "@/lib/server/auth";
import { helper } from "@/lib/server/helper";
import { widgetSummary } from "@/lib/widget";
import type { Snapshot } from "@/lib/homelab";

export const dynamic = "force-dynamic";

/** Read-only summary for the widgets. A widget key (Bearer w.…) works here and nowhere else; a login works too. */
export async function GET(req: Request) {
  const auth = loadAuth();
  const bearer = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!validWidgetKey(auth, bearer) && !authorize(req, auth)) return Response.json({ error: "Widget key missing or expired" }, { status: 401 });
  try {
    const snap = (await helper("snapshot", undefined, 40_000)) as Snapshot;
    return Response.json(widgetSummary(snap), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
