// Stand-in for pi/helper.py while developing on a PC:  node dev/fake-helper.mjs
// then run the app with HELPER_SOCKET=8799 and AUTH_FILE=<a test file>.
import net from "node:net";

const now = Math.floor(Date.now() / 1000);
const app = (id, name, state, memMb, port = null, isProtected = false) => ({ id, name, state, running: state !== "stopped", memMb, port, url: port ? `https://${name.toLowerCase()}.example.com` : null, protected: isProtected });
const data = {
  totalMb: 3777, systemMb: 600, tempC: 41, diskUsedPct: 5, diskGb: 984, diskErrors: 0, uptimeS: 45_060,
  backup: { at: now - 3600, ok: true, running: false },
  apps: [app("big-bear-immich", "Immich", "running", 760, 2283), app("big-bear-nextcloud", "Nextcloud", "running", 240, 7580), app("n8n", "n8n", "running", 300, 5678), app("tailscale", "Tailscale", "running", 40, null, true), app("moneymind", "MoneyMind", "stopped", 0)],
  sessions: ["developer-profile", "web-shop", "demo-app"].map((name, i) => ({ name, running: i === 0, starting: false, memMb: i === 0 ? 150 : 0 })),
  alerts: [{ text: "Disk trend: disk usb reset", at: now - 7200, attention: true }],
  claudeHi: { at: "08:00", lastAt: now - 3 * 3600, lastOk: true, lastText: "2/2", running: false },
  trends: { memory: [1500, 1550, 1490, 1600, 1580], temp: [42, 44, 41, 40, 41], disk: [5, 5, 5, 5, 5] },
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
      if (action === "backup.run") data.backup.at = Math.floor(Date.now() / 1000);
      if (action === "claude.hi") Object.assign(data.claudeHi, { lastAt: Math.floor(Date.now() / 1000), lastOk: true, lastText: "2/2" });
      if (action === "claude.schedule") data.claudeHi.at = target === "off" ? null : target;
      socket.end(JSON.stringify({ ok: true, data: action === "snapshot" ? data : verb === "logs" ? { logs: "fake log line 1\nfake log line 2" } : {} }) + "\n");
    });
  })
  .listen(8799, "127.0.0.1", () => console.log("fake helper on 127.0.0.1:8799"));
