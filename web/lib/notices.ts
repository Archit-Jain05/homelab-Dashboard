import { memory, type Snapshot } from "./homelab";
import { CRITICAL } from "./format";

/** One line in the notification drawer: something wrong right now (`now`), or an alert the Pi sent. */
export type Notice = { id: string; text: string; at: number | null; tone: "warn" | "bad" | "info"; now: boolean; start?: string; detail?: string };

/** Problems now (newest state of the Pi) first, then the Pi's alerts as they come (newest first). The id names the
 *  problem, so marking "X is stopped" read lasts while it stays stopped; if it clears and comes back, it's unread again. */
export function notices(d: Snapshot): Notice[] {
  const now: Notice[] = [];
  for (const a of d.apps)
    if (a.state !== "running") now.push({ id: `app:${a.id}:${a.state}`, text: `${a.name} is ${a.state}`, at: null, tone: a.state === "stopped" ? "bad" : "warn", now: true, start: a.state === "stopped" ? a.id : undefined });
  for (const s of d.services ?? []) if (!s.active && CRITICAL[s.name]) now.push({ id: `svc:${s.name}`, text: `${CRITICAL[s.name][0].toUpperCase()}${CRITICAL[s.name].slice(1)} is down`, at: null, tone: "bad", now: true });
  if (memory(d).low) now.push({ id: "mem:low", text: "Memory is low", at: null, tone: "warn", now: true });
  if (d.tempC >= 60) now.push({ id: "temp:hot", text: `The Pi is hot (${d.tempC} °C)`, at: null, tone: "warn", now: true });
  if (d.diskErrors) now.push({ id: `disk:${d.diskErrors}`, text: `${d.diskErrors} disk ${d.diskErrors === 1 ? "error" : "errors"} since the last restart`, at: null, tone: "bad", now: true });
  if (d.backup.at && !d.backup.ok && !d.backup.running) now.push({ id: `backup:${d.backup.at}`, text: "The last backup failed", at: d.backup.at, tone: "bad", now: true });
  const sent = d.alerts.map((a): Notice => ({ id: `alert:${a.at}:${a.text}`, text: a.text, at: a.at, tone: a.attention ? "warn" : "info", now: false, ...(a.detail ? { detail: a.detail } : {}) }));
  return [...now, ...sent];
}

/** Read marks for notices that still exist (so a problem that comes back is unread again). */
export const keepRead = (read: string[], list: Notice[]) => read.filter((id) => list.some((n) => n.id === id));
export const unread = (list: Notice[], read: string[]) => list.filter((n) => !read.includes(n.id)).length;
