import { checkPassword, failed, IDLE_MS, loadAuth, locked, makeToken, sessionCookie } from "@/lib/server/auth";
import { secondFactorOk } from "@/lib/server/totp";

/** Whether the login asks for an authenticator code too (the page shows the field). Says nothing about the password. */
export async function GET() {
  return Response.json({ totp: !!loadAuth()?.totp }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const auth = loadAuth();
  if (!auth) return Response.json({ error: "No password is set yet. On the Pi run: sudo homelab-dash password" }, { status: 503 });
  const body = await req.json().catch(() => null);
  // Checked after the await and right before the (synchronous) password check, so a burst of parallel requests
  // cannot all slip past the limiter while the counter is still zero.
  if (locked()) return Response.json({ error: "Too many wrong passwords. Wait five minutes." }, { status: 429 });
  // Both checks always run and fail with one message, so an answer never tells the password was right. A wrong code
  // counts against the same limit as a wrong password.
  const passwordOk = typeof body?.password === "string" && checkPassword(auth, body.password);
  const codeOk = passwordOk && secondFactorOk(auth, typeof body?.code === "string" ? body.code : "");
  if (!passwordOk || !codeOk) {
    failed();
    return Response.json({ error: auth.totp ? "Wrong password or code" : "Wrong password" }, { status: 401 });
  }
  // No Secure flag: the dashboard is plain HTTP inside the encrypted Tailscale network.
  const headers = { "set-cookie": sessionCookie(makeToken(auth, Date.now(), IDLE_MS)) };
  // The web page keeps nothing but the 10-minute cookie; only the phone app gets a 30-day token.
  return Response.json(body.client === "web" ? {} : { token: makeToken(auth) }, { headers });
}
