// Talks to pi/helper.py: one JSON line out, one JSON line back. HELPER_SOCKET may be a unix socket path or a TCP port (dev fake).
import net from "node:net";

export function helper<T>(action: string, target?: string, timeoutMs = 320_000): Promise<T> {
  const where = process.env.HELPER_SOCKET ?? "/run/homelab-dash/helper.sock";
  return new Promise((resolve, reject) => {
    const socket = /^\d+$/.test(where) ? net.connect(Number(where), "127.0.0.1") : net.connect(where);
    const chunks: Buffer[] = [];
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error("the Pi helper did not answer in time")));
    socket.on("connect", () => socket.write(JSON.stringify({ action, target }) + "\n"));
    socket.on("data", (d) => chunks.push(Buffer.from(d)));
    socket.on("error", () => reject(new Error("cannot reach the Pi helper")));
    socket.on("end", () => {
      try {
        const reply = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (reply.ok) resolve(reply.data as T);
        else reject(new Error(reply.error));
      } catch {
        reject(new Error("the Pi helper sent an unreadable reply"));
      }
    });
  });
}
