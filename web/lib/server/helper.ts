// Talks to pi/helper.py and pi/notifyd.py: one JSON line out, one back. Each *_SOCKET may be a unix socket path or a TCP port (dev fake).
import net from "node:net";

export const helper = <T>(action: string, target?: string, timeoutMs = 320_000) => ask<T>(process.env.HELPER_SOCKET ?? "/run/homelab-dash/helper.sock", "the Pi helper", action, target, timeoutMs);

// When one of these fails, the routes (but the shell) answer 500, not 502: on the public address Cloudflare swaps a 502 for its own page,
// and the reason would be lost.
/** pi/notifyd.py: the notification history, its switches and what a phone needs to receive them. Same one-line protocol. */
export const notify = <T>(action: string, target?: string, timeoutMs = 20_000) => ask<T>(process.env.NOTIFY_SOCKET ?? "/run/homelab-dash-notify/notify.sock", "the notification service", action, target, timeoutMs);

function ask<T>(where: string, who: string, action: string, target: string | undefined, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const socket = /^\d+$/.test(where) ? net.connect(Number(where), "127.0.0.1") : net.connect(where);
    const chunks: Buffer[] = [];
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error(`${who} did not answer in time`)));
    socket.on("connect", () => socket.write(JSON.stringify({ action, target }) + "\n"));
    socket.on("data", (d) => chunks.push(Buffer.from(d)));
    socket.on("error", () => reject(new Error(`cannot reach ${who}`)));
    socket.on("end", () => {
      try {
        const reply = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (reply.ok) resolve(reply.data as T);
        else reject(new Error(reply.error));
      } catch {
        reject(new Error(`${who} sent an unreadable reply`));
      }
    });
  });
}
