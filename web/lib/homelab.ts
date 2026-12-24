// What /api/snapshot returns (built by pi/helper.py). mobile/lib/homelab.dart mirrors it.
/** One container of an app, with its own state. */
export type Container = { name: string; state: "running" | "stopped" | "unhealthy"; memMb: number };
export type App = { id: string; name: string; state: "running" | "stopped" | "unhealthy"; running: boolean; memMb: number; port: number | null; url?: string | null; protected: boolean; containers?: Container[] }; // url: its public address (the Pi's proxy), if any; containers: older helpers leave them out
export type Session = { name: string; running: boolean; starting: boolean; memMb: number };
/** A Claude Code session open on the Pi now, wherever it was started. managed: it runs inside a project's server, which already counts its memory. */
export type LiveSession = { id: string; name: string; where: string; project: string | null; busy: boolean; startedAt: number; memMb: number; managed: boolean };
/** A Claude Code session that is not open now, whatever folder it was started in. Starting it goes on where it left off. gone: its folder is no longer there. */
export type PastSession = { id: string; name: string; where: string; lastAt: number; gone: boolean };
export type Alert = { text: string; at: number; attention: boolean; detail?: string };
/** One notification as pi/notifyd.py keeps it. */
export type Event = { id: string; type: string; level: "bad" | "warn" | "ok" | "info"; title: string; text: string; tag: string; at: number };
/** What the notification service offers: a switch per kind, and what a phone needs to receive them (ready: the outside watcher answers). */
export type NotifyInfo = { types: { id: string; name: string; about: string; on: boolean }[]; push: { ready: boolean; topic: string; key: string } };

/** The history as the alert lists show it, newest first: only what came after `since` (unix time), at most `limit`.
 *  A problem needs attention only while nothing newer settled it (the same tag). */
export function toAlerts(events: Event[], since = 0, limit = 60): Alert[] {
  const settled = new Set<string>();
  return events.filter((e) => e.at > since).slice(0, limit).map((e) => {
    const attention = (e.level === "bad" || e.level === "warn") && !settled.has(e.tag);
    settled.add(e.tag);
    return { text: e.title, at: e.at, attention, ...(e.text ? { detail: e.text } : {}) };
  });
}
/** One Claude account the sender says hi from, with its own daily time (null: off) and its own last run. */
export type HiAccount = { number: number; label: string; at: string | null; lastAt: number | null; lastOk: boolean | null };
/**
 * The Claude "hi" sender: each account's daily time (accounts; older helpers leave it out), the earliest of them (at, or null),
 * the last run (unix time, all accounts answered, "said/accounts"), running now.
 */
export type ClaudeHi = { at: string | null; accounts?: HiAccount[]; lastAt: number | null; lastOk: boolean | null; lastText: string; running: boolean };

/** The daily times in a few words: "Off", "Every day 08:00", "Every day 08:00 and 09:30". */
export function hiTimes(hi: ClaudeHi): string {
  const times = [...new Set((hi.accounts ?? []).map((a) => a.at).filter((t): t is string => !!t))].sort();
  if (!times.length) return hi.at ? `Every day ${hi.at}` : "Off";
  return `Every day ${times.join(" and ")}`;
}
export type Snapshot = {
  totalMb: number;
  systemMb: number; // used memory that belongs to no listed app or session
  tempC: number;
  diskUsedPct: number;
  diskGb: number;
  diskErrors: number; // kernel disk and USB errors since the last restart
  uptimeS?: number; // seconds since the Pi started (older helpers leave it out)
  backup: { at: number | null; ok: boolean; running: boolean };
  apps: App[];
  sessions: Session[]; // the projects in ~/repos, each with a session server that can be started
  liveSessions?: LiveSession[]; // older helpers leave it out
  pastSessions?: PastSession[]; // every other session ever started on the Pi, the latest first; older helpers leave it out
  alerts: Alert[]; // the last 14 days, since Alerts was last cleared
  alertsCleared?: number; // when Alerts was last cleared (unix time, 0: never); added by the web server; the rest is in /api/alerts
  claudeHi?: ClaudeHi; // older helpers leave it out
  host?: Host; // older helpers leave out host, services and net
  services?: Service[];
  fan?: Fan | null; // null: no fan service; older helpers leave it out
  net?: { rxBps: number; txBps: number }; // bytes a second over the LAN/Wi-Fi, now
  portals?: Portal[]; // added by the web server (lib/portals.ts), not the helper
  trends: { memory: number[]; temp: number[]; disk: number[]; load?: number[]; rx?: number[]; tx?: number[] }; // one reading a minute, oldest first
};
export type Host = { name: string; kernel: string; os: string; model: string; cpus: number; load: [number, number, number] };
/** The Pi's fan: running now, how it is set, and the temperatures auto switches at. A fan held off still comes on at `high`. */
export type Fan = { on: boolean; mode: FanMode; high: number; low: number };
export type FanMode = "auto" | "on" | "off";
export const fanNote = (f: Fan) => (f.mode === "on" ? "Kept on until you change it" : f.mode === "off" ? `Kept off, but comes on at ${f.high} °C` : `On at ${f.high} °C, off at ${f.low} °C`);
export type Service = { name: string; active: boolean }; // a systemd unit on the Pi (cloudflared, docker, ssh, smbd)
export type Portal = { id: string; name: string; url: string; group: string }; // a management site (Cloudflare, Vercel, ...)

export const LOW_MEMORY_MB = 900;
/** App series colours (DESIGN.md). An app keeps its colour: it is picked by the app's place in the id order, not by size. */
const COLORS = ["#33dbf5", "#7b8cff", "#c08bff", "#9fb3c8", "#f07fc4", "#2f9e94", "#b9c46a", "#4a78c8"];
const SYSTEM = "#55555c";
const SESSIONS = "#d7c49e";

export type Segment = { id: string; name: string; mb: number; color: string };

/**
 * Who holds the Pi's memory right now, and what is left. Every app has a segment, in a fixed order and colour, so a
 * stopped app's segment shrinks to nothing instead of the others changing colour. Stopped apps count as 0 MB.
 */
export function memory(s: Snapshot): { segments: Segment[]; freeMb: number; low: boolean } {
  const apps = [...s.apps].sort((a, b) => a.id.localeCompare(b.id));
  const segments = [
    ...apps.map((a, i) => ({ id: a.id, name: a.name, mb: a.running ? a.memMb : 0, color: COLORS[i % COLORS.length] })),
    { id: "system", name: "System", mb: s.systemMb, color: SYSTEM },
    { id: "sessions", name: "Claude sessions", mb: claude(s).memMb, color: SESSIONS },
  ];
  const freeMb = Math.max(0, s.totalMb - segments.reduce((sum, p) => sum + p.mb, 0));
  return { segments, freeMb, low: freeMb < LOW_MEMORY_MB };
}

/** Claude on the Pi: how many sessions run (open ones, and project servers with none open yet) and the memory they hold. */
export function claude(s: Snapshot): { count: number; memMb: number } {
  const live = s.liveSessions ?? [];
  const servers = s.sessions.filter((p) => p.running);
  return {
    count: live.length + servers.filter((p) => !live.some((l) => l.managed && l.project === p.name)).length,
    memMb: servers.reduce((sum, p) => sum + p.memMb, 0) + live.reduce((sum, l) => sum + (l.managed ? 0 : l.memMb), 0),
  };
}

export const size = (mb: number) => (mb >= 1000 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

/** How long ago, in words: "just now", "12 min ago", "9 h ago", "3 days ago". */
export function ago(unix: number | null, now = Date.now()) {
  if (!unix) return "never";
  const min = Math.max(0, Math.round((now / 1000 - unix) / 60));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export const when = (unix: number | null) =>
  unix ? new Date(unix * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never";
