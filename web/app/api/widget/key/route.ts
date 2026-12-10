import { authorize, loadAuth, makeWidgetKey, sameOrigin } from "@/lib/server/auth";

/** Makes a read-only widget key. Needs a real login: the browser (from this site only) or the phone app. */
export async function POST(req: Request) {
  const auth = loadAuth();
  const who = authorize(req, auth);
  if (!auth || !who) return Response.json({ error: "Log in first" }, { status: 401 });
  if (who === "cookie" && !sameOrigin(req)) return new Response(null, { status: 403 });
  return Response.json({ key: makeWidgetKey(auth) }, { headers: { "cache-control": "no-store" } });
}
