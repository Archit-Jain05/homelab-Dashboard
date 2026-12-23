// Stand-in for pi/helper.py while developing on a PC:  node dev/fake-helper.mjs
// then run the app with HELPER_SOCKET=8799 and AUTH_FILE=<a test file>.
import net from "node:net";

const now = Math.floor(Date.now() / 1000);
const part = (name, memMb, state = "running") => ({ name, state, memMb });
const app = (id, name, state, memMb, port = null, isProtected = false, containers = [part(id, memMb, state)]) => ({ containers, id, name, state, running: state !== "stopped", memMb, port, url: port ? `https://${name.toLowerCase()}.example.com` : null, protected: isProtected });
const data = {
  totalMb: 3777, systemMb: 600, tempC: 41, diskUsedPct: 5, diskGb: 984, diskErrors: 0, uptimeS: 45_060,
  backup: { at: now - 3600, ok: true, running: false },
  apps: [
    app("big-bear-immich", "Immich", "running", 760, 2283, false, [part("immich-machine-learning", 210), part("immich-postgres", 96), part("immich-redis", 12), part("immich-server", 442)]),
    app("big-bear-nextcloud", "Nextcloud", "unhealthy", 240, 7580, false, [part("big-bear-nextcloud-cron-1", 0, "stopped"), part("db-nextcloud", 48), part("nextcloud", 180), part("redis-nextcloud", 12)]),
    app("n8n", "n8n", "running", 300, 5678),
    app("tailscale", "Tailscale", "running", 40, null, true),
    app("moneymind", "MoneyMind", "stopped", 0),
    app("brave_montalcini", "brave_montalcini", "stopped", 0),
    app("proxy", "proxy", "running", 6, null, false, [part("homelab-proxy", 6)]),
  ],
  sessions: ["demo-app", "developer-profile", "drinks-site", "gold-retail", "kira", "peak-theme", "shopswap", "web-shop"].map((name, i) => ({ name, running: i === 1 || i === 4, starting: i === 4, memMb: i === 1 ? 150 : 0 })),
  liveSessions: [
    { id: "266031", name: "Homelab scripts", where: "~", project: null, busy: true, startedAt: now - 3700, memMb: 214, managed: false },
    { id: "4121", name: "Fix the featured blog card", where: "developer-profile", project: "developer-profile", busy: false, startedAt: now - 9 * 3600, memMb: 120, managed: true },
  ],
  pastSessions: Array.from({ length: 11 }, (_, i) => ({ id: `${i.toString(16)}0000000-0000-4000-8000-000000000000`, name: i ? `Older session ${i}` : "Projecto", where: i % 3 ? "kira" : "~", lastAt: now - (i + 1) * 40_000, gone: i === 4 })),
  fan: { on: false, mode: "auto", high: 65, low: 40 },
  alerts: [
    { text: "Disk trend: disk usb reset", at: now - 7200, attention: true },
    { text: "App heal: nextcloud recovered", at: now - 3 * 3600, attention: false },
    { text: "Disk trend: disk Start Stop Count", at: now - 26 * 3600, attention: true },
    { text: "Claude update: updated", at: now - 34 * 3600, attention: false },
  ],
  claudeHi: { at: "08:00", lastAt: now - 3 * 3600, lastOk: true, lastText: "2/2", running: false },
  host: { name: "homelab", kernel: "7.0.0-1024-raspi", os: "Ubuntu 26.04 LTS", model: "Raspberry Pi 4 Model B Rev 1.5", cpus: 4, load: [0.42, 0.55, 0.61] },
  services: [{ name: "cloudflared", active: true }, { name: "docker", active: true }, { name: "ssh", active: true }, { name: "smbd", active: false }],
  net: { rxBps: 182000, txBps: 46000 },
  trends: { memory: [1500, 1550, 1490, 1600, 1580], temp: [42, 44, 41, 40, 41], disk: [5, 5, 5, 5, 5], load: [0.3, 0.5, 0.8, 0.6, 0.42], rx: [90000, 120000, 400000, 150000, 182000], tx: [20000, 30000, 90000, 40000, 46000] },
};

net
  .createServer((socket) => {
    socket.once("data", (line) => {
      const { action, target } = JSON.parse(line);
      const verb = action.split(".")[1];
      const a = data.apps.find((x) => x.id === target);
      const s = data.sessions.find((x) => x.name === target);
      if (action.startsWith("app.") && a && verb !== "logs") Object.assign(a, { state: verb === "stop" ? "stopped" : "running", running: verb !== "stop", memMb: verb === "stop" ? 0 : 100 });
      if (action.startsWith("session.") && s) Object.assign(s, { running: verb === "start", memMb: verb === "start" ? 150 : 0 });
      if (action === "fan.set") Object.assign(data.fan, { mode: target, on: target === "on" });
      if (action === "backup.run") data.backup.at = Math.floor(Date.now() / 1000);
      if (action === "claude.hi") Object.assign(data.claudeHi, { lastAt: Math.floor(Date.now() / 1000), lastOk: true, lastText: "2/2" });
      if (action === "claude.schedule") data.claudeHi.at = target === "off" ? null : target;
      socket.end(JSON.stringify({ ok: true, data: action === "snapshot" ? data : verb === "logs" ? { logs: "fake log line 1\nfake log line 2" } : {} }) + "\n");
    });
  })
  .listen(8799, "127.0.0.1", () => console.log("fake helper on 127.0.0.1:8799"));
