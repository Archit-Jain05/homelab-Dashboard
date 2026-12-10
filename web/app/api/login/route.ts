import { checkPassword, failed, IDLE_MS, loadAuth, locked, makeToken, sessionCookie } from "@/lib/server/auth";

export async function POST(req: Request) {
  const auth = loadAuth();
  if (!auth) return Response.json({ error: "No password is set yet. On the Pi run: sudo homelab-dash password" }, { status: 503 });
  const body = await req.json().catch(() => null);
  // Checked after the await and right before the (synchronous) password check, so a burst of parallel requests
  // cannot all slip past the limiter while the counter is still zero.
  if (locked()) return Response.json({ error: "Too many wrong passwords. Wait five minutes." }, { status: 429 });
  if (typeof body?.password !== "string" || !checkPassword(auth, body.password)) {
    failed();
    return Response.json({ error: "Wrong password" }, { status: 401 });
  }
  // No Secure flag: the dashboard is plain HTTP inside the encrypted Tailscale network.
  const headers = { "set-cookie": sessionCookie(makeToken(auth, Date.now(), IDLE_MS)) };
  // The web page keeps nothing but the 10-minute cookie; only the phone app gets a 30-day token.
  return Response.json(body.client === "web" ? {} : { token: makeToken(auth) }, { headers });
}
