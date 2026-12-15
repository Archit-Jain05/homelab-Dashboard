import { authorize, LIVE_MS, loadAuth, makeToken, sameOrigin, sessionCookie } from "@/lib/server/auth";

/** An open dashboard page calls this every 30 seconds (components/KeepLogin.tsx); each call gives 3 more minutes. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return new Response(null, { status: 403 });
  const auth = loadAuth();
  if (!auth || authorize(req, auth) !== "cookie") return Response.json({ error: "Log in first" }, { status: 401 });
  return Response.json({}, { headers: { "set-cookie": sessionCookie(makeToken(auth, Date.now(), LIVE_MS)) } });
}
