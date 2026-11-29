// What /api/snapshot returns (built by pi/helper.py). mobile/lib/homelab.dart mirrors it.
export type App = { id: string; name: string; state: "running" | "stopped" | "unhealthy"; running: boolean; memMb: number; port: number | null; protected: boolean };
export type Session = { name: string; running: boolean; starting: boolean; memMb: number };
export type Alert = { text: string; at: number; attention: boolean };
export type Snapshot = {
  totalMb: number;
  systemMb: number; // used memory that belongs to no listed app or session
  tempC: number;
  diskUsedPct: number;
  diskGb: number;
  diskErrors: number; // kernel disk and USB errors since the last restart
  backup: { at: number | null; ok: boolean; running: boolean };
  apps: App[];
  sessions: Session[];
  alerts: Alert[];
  trends: { memory: number[]; temp: number[]; disk: number[] }; // one reading a minute, oldest first
};

export const LOW_MEMORY_MB = 900;
const COLORS = ["#8b8cf6", "#d58cf0", "#5ab8ff"];
const OTHER = "#6c6c7c";
const SESSIONS = "#f9a53f";

export type Segment = { name: string; mb: number; color: string };

/** Who holds the Pi's memory right now, and what is left. The three biggest apps are named, the rest is grouped. */
export function memory(s: Snapshot): { segments: Segment[]; freeMb: number; low: boolean } {
  const apps = s.apps.filter((a) => a.running).sort((a, b) => b.memMb - a.memMb);
  const segments = [
    ...apps.slice(0, 3).map((a, i) => ({ name: a.name, mb: a.memMb, color: COLORS[i] })),
    { name: "System and others", mb: apps.slice(3).reduce((sum, a) => sum + a.memMb, s.systemMb), color: OTHER },
    { name: "Claude sessions", mb: s.sessions.filter((c) => c.running).reduce((sum, c) => sum + c.memMb, 0), color: SESSIONS },
  ].filter((p) => p.mb > 0);
  const freeMb = Math.max(0, s.totalMb - segments.reduce((sum, p) => sum + p.mb, 0));
  return { segments, freeMb, low: freeMb < LOW_MEMORY_MB };
}

export const size = (mb: number) => (mb >= 1000 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

export const when = (unix: number | null) =>
  unix ? new Date(unix * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never";
