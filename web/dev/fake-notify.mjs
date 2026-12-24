// Stands in for pi/notifyd.py on this PC:  node dev/fake-notify.mjs   then run the web app with NOTIFY_SOCKET=8797
import net from "node:net";

const now = Math.floor(Date.now() / 1000);
const names = [["server", "Server started or back", "After a restart, a power cut or an outage"], ["offline", "Server offline or not responding", "Noticed from outside, about 3 minutes after it goes silent"], ["apps", "Apps", "An app stops, turns unhealthy, keeps restarting or disappears, and when it's back"], ["disk", "Disk and power", "Disk errors, a nearly full disk, a weak power supply"], ["heat", "Heat and memory", "The Pi stays too hot (the fan may have stopped) or runs out of memory"], ["backup", "Backups", "Each night's result, and when a backup is missing"], ["heal", "Self-repair", "What the Pi fixed by itself, and what it could not"], ["claude", "Claude", "A daily hi that failed, or a session server that is down"], ["security", "Sign-ins", "Someone signs in to the dashboard, or too many wrong passwords"]];
const mute = new Set(["security"]);
let cleared = 0;
const e = (min, type, level, title, text, tag) => ({ id: `${min}`, type, level, title, text, tag: tag ?? type, at: now - min * 60 });
const events = [e(2, "apps", "bad", "Nextcloud is not healthy", "Affected: redis-nextcloud.", "app:nextcloud"), e(40, "apps", "ok", "n8n is running again", "It was down for 6 min.", "app:n8n"), e(46, "apps", "bad", "n8n is down", "", "app:n8n"), e(300, "server", "ok", "Server started", "7 apps are coming up. It had been unreachable for 14 min.", "server"), e(900, "backup", "info", "Backup finished", "")];
net.createServer((s) => s.once("data", (d) => {
  const { action, target } = JSON.parse(d);
  if (action === "clear") cleared = Math.floor(Date.now() / 1000);
  if (action === "set") target.endsWith("=off") ? mute.add(target.split("=")[0]) : mute.delete(target.split("=")[0]);
  if (action !== "events" && action !== "info") console.log(action, target ?? "");
  const data = action === "events" ? { events, cleared } : action === "info" ? { types: names.map(([id, name, about]) => ({ id, name, about, on: !mute.has(id) })), push: { ready: !process.argv.includes("--unset"), topic: "h" + "0".repeat(40), key: "AAAA" } } : {};
  s.end(JSON.stringify({ ok: true, data }) + "\n");
})).listen(8797, "127.0.0.1", () => console.log("fake notify on 8797"));
