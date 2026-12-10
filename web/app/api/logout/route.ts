import { COOKIE, sameOrigin } from "@/lib/server/auth";
import { unlockCookie, unlockToken, userd } from "@/lib/server/userd";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return new Response(null, { status: 403 });
  const token = unlockToken(req);
  if (token) await userd("POST", "/lock", { "x-unlock": token }).then((r) => r.resume()).catch(() => {});
  const headers = new Headers([["set-cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`], ["set-cookie", unlockCookie("")]]);
  return Response.json({}, { headers });
}
