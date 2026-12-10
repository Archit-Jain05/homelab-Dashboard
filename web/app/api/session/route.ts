import { authorize, IDLE_MS, loadAuth, makeToken, sameOrigin, sessionCookie } from "@/lib/server/auth";

/** The page calls this while someone is using it; each call restarts the 10-minute clock. Polling must never call it. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return new Response(null, { status: 403 });
  const auth = loadAuth();
  if (!auth || authorize(req, auth) !== "cookie") return Response.json({ error: "Log in first" }, { status: 401 });
  return Response.json({}, { headers: { "set-cookie": sessionCookie(makeToken(auth, Date.now(), IDLE_MS)) } });
}
