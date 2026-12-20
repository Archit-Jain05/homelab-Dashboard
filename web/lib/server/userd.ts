// Passes requests to pi/userd.py (terminal and file manager). USER_SOCKET may be a unix socket path or a TCP port (dev fake).
import http from "node:http";

/** The unlock token lives in its own HttpOnly cookie, so page scripts never see it. */
export const UNLOCK = "hdu";
export const unlockCookie = (token: string) => `${UNLOCK}=${token}; Path=/api; HttpOnly; SameSite=Strict${token ? "" : "; Max-Age=0"}`;
export const unlockToken = (req: Request) => req.headers.get("cookie")?.match(/(?:^|;\s*)hdu=([\w-]+)/)?.[1] ?? "";
/** The phone app has no cookies: it keeps the unlock token in memory and sends it in this header. */
export const unlockHeader = (req: Request) => req.headers.get("x-homelab-unlock")?.match(/^[\w-]{20,100}$/)?.[0] ?? "";

const ALLOWED = /^(POST (unlock|challenge|key|lock|folder|rename|trash|term|term\/tab|term\/[\w-]+\/(input|size))|GET (status|files|file|term|term\/[\w-]+\/output)|PUT file|DELETE (term\/[\w-]+|term\/tab\/[1-9]\d{0,2}))$/;
export const allowed = (method: string, path: string) => ALLOWED.test(`${method} ${path}`);

export function userd(method: string, path: string, headers: Record<string, string>, body?: NodeJS.ReadableStream | string): Promise<http.IncomingMessage> {
  const where = process.env.USER_SOCKET ?? "/run/homelab-dash-user/user.sock";
  const target = /^\d+$/.test(where) ? { host: "127.0.0.1", port: Number(where) } : { socketPath: where };
  return new Promise((resolve, reject) => {
    const req = http.request({ ...target, method, path, headers, agent: false }, resolve);
    req.on("error", () => reject(new Error("The terminal and files service is not answering. On the Pi, run: sudo systemctl restart homelab-dash-user")));
    if (typeof body === "object") body.on("error", (e) => req.destroy(e)).pipe(req);
    else req.end(body);
  });
}
