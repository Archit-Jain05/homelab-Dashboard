// The small, read-only summary the desktop and phone widgets show (/api/widget). Flat keys in a fixed order, so even a
// regex-based reader (Rainmeter's WebParser) can pick values out without a JSON parser.
import { ago, memory, type Snapshot } from "./homelab";

/** "3 days 4 h", "12 h 31 min", "8 min": how long the Pi has been up. */
export function uptime(seconds?: number) {
  if (seconds === undefined) return "";
  const d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600), m = Math.floor((seconds % 3600) / 60);
  return d ? `${d} ${d === 1 ? "day" : "days"} ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}
// list fields: entries joined by ";" with "=" inside, and those two characters kept out of the text
const clean = (t: string) => t.replace(/[;=]/g, ",");

export function widgetSummary(s: Snapshot, now = Date.now()) {
  const wrong = s.apps.filter((a) => a.state !== "running");
  const free = memory(s).freeMb;
  const attention = s.alerts.filter((a) => a.attention);
  return {
    v: 1,
    status: wrong.length > 2 ? `${wrong.length} apps are not running` : wrong.length ? wrong.map((a) => `${a.name} is ${a.state}`).join(", ") : "Everything is running",
    ok: wrong.length === 0 && s.diskErrors === 0,
    appsUp: s.apps.length - wrong.length,
    appsTotal: s.apps.length,
    sessions: s.sessions.filter((c) => c.running).length,
    freeMb: free,
    totalMb: s.totalMb,
    usedPct: Math.round((100 * (s.totalMb - free)) / s.totalMb),
    tempC: s.tempC,
    diskUsedPct: s.diskUsedPct,
    diskErrors: s.diskErrors,
    backupAgo: s.backup.running ? "running" : ago(s.backup.at, now),
    backupOk: s.backup.at === null || s.backup.ok,
    attention: attention.length,
    alert: attention[0]?.text ?? s.alerts[0]?.text ?? "",
    uptime: uptime(s.uptimeS),
    uptimeS: s.uptimeS ?? -1,
    apps: s.apps.map((a) => `${clean(a.name)}=${a.state}`).join(";"), // "Immich=unhealthy;n8n=running"
    alerts: s.alerts.slice(0, 4).map((a) => `${a.attention ? "!" : ""}${clean(a.text)}=${ago(a.at, now)}`).join(";"), // "!Disk trend=2 h ago"
    trend: s.trends.memory.join(","), // free memory in MB, one reading a minute, oldest first
    at: Math.floor(now / 1000),
  };
}
