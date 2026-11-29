import { checkPassword, COOKIE, DAYS, failed, loadAuth, locked, makeToken } from "@/lib/server/auth";

export async function POST(req: Request) {
  const auth = loadAuth();
  if (!auth) return Response.json({ error: "No password is set yet. On the Pi run: sudo homelab-dash password" }, { status: 503 });
  if (locked()) return Response.json({ error: "Too many wrong passwords. Wait five minutes." }, { status: 429 });
  const body = await req.json().catch(() => null);
  if (typeof body?.password !== "string" || !checkPassword(auth, body.password)) {
    failed();
    return Response.json({ error: "Wrong password" }, { status: 401 });
  }
  const token = makeToken(auth);
  // No Secure flag: the dashboard is plain HTTP inside the encrypted Tailscale network.
  return Response.json({ token }, { headers: { "set-cookie": `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${DAYS * 86400}` } });
}
