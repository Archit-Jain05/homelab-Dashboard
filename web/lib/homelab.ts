// What /api/snapshot returns (built by pi/helper.py). mobile/lib/homelab.dart mirrors it.
export type App = { id: string; name: string; state: "running" | "stopped" | "unhealthy"; running: boolean; memMb: number; port: number | null; url?: string | null; protected: boolean }; // url: its public address (the Pi's proxy), if any
export type Session = { name: string; running: boolean; starting: boolean; memMb: number };
export type Alert = { text: string; at: number; attention: boolean };
/** The Claude "hi" sender: the daily time (or null), the last run (unix time, all accounts answered, "said/accounts"), running now. */
export type ClaudeHi = { at: string | null; lastAt: number | null; lastOk: boolean | null; lastText: string; running: boolean };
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
  sessions: Session[];
  alerts: Alert[];
  claudeHi?: ClaudeHi; // older helpers leave it out
  trends: { memory: number[]; temp: number[]; disk: number[] }; // one reading a minute, oldest first
};

export const LOW_MEMORY_MB = 900;
/** App series colours (DESIGN.md). An app keeps its colour: it is picked by the app's place in the id order, not by size. */
const COLORS = ["#8b8cf6", "#4fd6cf", "#d58cf0", "#5ab8ff"];
const SYSTEM = "#6c6c7c";
const SESSIONS = "#f9a53f";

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
    { id: "sessions", name: "Claude sessions", mb: s.sessions.filter((c) => c.running).reduce((sum, c) => sum + c.memMb, 0), color: SESSIONS },
  ];
  const freeMb = Math.max(0, s.totalMb - segments.reduce((sum, p) => sum + p.mb, 0));
  return { segments, freeMb, low: freeMb < LOW_MEMORY_MB };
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
