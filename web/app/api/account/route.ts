import { authorize, loadAuth } from "@/lib/server/auth";
import { backupLeft } from "@/lib/server/totp";

/** What the account panel shows: whether the authenticator is on and how many backup codes are left. */
export async function GET(req: Request) {
  if (!authorize(req)) return Response.json({ error: "Log in first" }, { status: 401 });
  const auth = loadAuth();
  return Response.json({ totp: !!auth?.totp, backupLeft: auth ? backupLeft(auth) : 0 }, { headers: { "cache-control": "no-store" } });
}
