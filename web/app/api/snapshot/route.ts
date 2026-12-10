import { authorize } from "@/lib/server/auth";
import { helper } from "@/lib/server/helper";
import { PORTALS } from "@/lib/portals";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!authorize(req)) return Response.json({ error: "Log in first" }, { status: 401 });
  try {
    return Response.json({ ...((await helper("snapshot", undefined, 40_000)) as object), portals: PORTALS });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
