import { authorize, checkPassword, COOKIE, failed, hashPassword, loadAuth, locked, sameOrigin } from "@/lib/server/auth";
import { helper, notify } from "@/lib/server/helper";
import { secondFactorOk } from "@/lib/server/totp";

/** Change the dashboard password: the current one (and an authenticator code when that's on) first. The helper stores
 *  the new hash and a new login secret, so every browser and phone must log in again; widget keys keep working. */
export async function POST(req: Request) {
  const who = authorize(req);
  if (!who) return Response.json({ error: "Log in first" }, { status: 401 });
  if (who === "cookie" && !sameOrigin(req)) return Response.json({ error: "Refused: request from another site" }, { status: 403 });
  const auth = loadAuth();
  const body = await req.json().catch(() => null);
  if (!auth || !body) return Response.json({ error: "Bad request" }, { status: 400 });
  const next = typeof body.next === "string" ? body.next : "";
  if (next.length < 10 || next.length > 200) return Response.json({ error: "The new password needs 10 characters or more" }, { status: 400 });
  if (locked()) return Response.json({ error: "Too many wrong tries. Wait five minutes." }, { status: 429 });
  // both checks run and fail alike, and count against the login limit
  const okPassword = typeof body.current === "string" && checkPassword(auth, body.current);
  const okCode = okPassword && (!auth.totp || secondFactorOk(auth, typeof body.code === "string" ? body.code : ""));
  if (!okPassword || !okCode) {
    failed();
    // 403, not 401: the phone app reads 401 as "signed out"
    return Response.json({ error: auth.totp ? "Wrong current password or code" : "Wrong current password" }, { status: 403 });
  }
  const { salt, hash } = hashPassword(next);
  try {
    await helper("auth.password", `${salt}:${hash}`);
    await notify("rekey").catch(() => {}); // phones that are signed out by this can't read later notifications
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
  return Response.json({}, { headers: { "set-cookie": `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` } });
}
