import { checkPassword, failed, LIVE_MS, loadAuth, locked, makeToken, sessionCookie } from "@/lib/server/auth";
import { notify } from "@/lib/server/helper";
import { device } from "@/lib/format";
import { clearFails, LOCK_AFTER, passwordFailed, passwordLocked, secondFactorOk } from "@/lib/server/totp";

/** Whether the login is locked (the authenticator is on and the last LOCK_AFTER passwords were wrong), so the page asks
 *  for a code too. Says nothing about the password. */
export async function GET() {
  const auth = loadAuth();
  return Response.json({ totp: !!auth?.totp, locked: !!auth && passwordLocked(auth) }, { headers: { "cache-control": "no-store" } });
}

const LOCKED = `${LOCK_AFTER} wrong passwords in a row locked the login. Enter the code from your authenticator app with your password.`;

export async function POST(req: Request) {
  const auth = loadAuth();
  if (!auth) return Response.json({ error: "No password is set yet. On the Pi run: sudo homelab-dash password" }, { status: 503 });
  const body = await req.json().catch(() => null);
  const password = typeof body?.password === "string" ? body.password : "";
  if (auth.totp) {
    // Password only, until LOCK_AFTER wrong ones in a row lock it. Then a code (authenticator or backup) must come first:
    // a wrong code is all an attacker learns, the password isn't checked, and wrong codes are limited to 5 in 5 minutes.
    if (passwordLocked(auth)) {
      // Checked after the await and right before the (synchronous) code check, so a burst of parallel requests
      // cannot all slip past the limiter while the counter is still zero.
      if (locked()) return Response.json({ error: "Too many wrong codes. Wait five minutes.", locked: true }, { status: 429 });
      if (!secondFactorOk(auth, typeof body?.code === "string" ? body.code : "")) {
        failed();
        return Response.json({ error: `Wrong code. ${LOCKED}`, locked: true }, { status: 401 });
      }
      clearFails(); // unlocked: the password below decides
    }
    if (!checkPassword(auth, password)) {
      const nowLocked = passwordFailed(auth);
      if (nowLocked) void notify("lockout").catch(() => {});
      return Response.json({ error: nowLocked ? LOCKED : "Wrong password", locked: nowLocked }, { status: 401 });
    }
    clearFails();
  } else {
    if (locked()) return Response.json({ error: "Too many wrong passwords. Wait five minutes." }, { status: 429 });
    if (!checkPassword(auth, password)) {
      failed();
      return Response.json({ error: "Wrong password" }, { status: 401 });
    }
  }
  void notify("login", device(body?.client === "web", req.headers.get("user-agent") ?? "")).catch(() => {}); // never holds up or fails a login
  // No Secure flag: the dashboard is plain HTTP inside the encrypted Tailscale network.
  const headers = { "set-cookie": sessionCookie(makeToken(auth, Date.now(), LIVE_MS)) };
  // The web page keeps only the short cookie its open page renews; the phone app gets a 30-day token.
  return Response.json(body?.client === "web" ? {} : { token: makeToken(auth) }, { headers });
}
