"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { memory, type App, type Snapshot } from "@/lib/homelab";

type Logs = { id: string; name: string; text: string } | null;
type Value = {
  data: Snapshot | null;
  error: string;
  notice: string;
  busy: string; // "action target" while it runs
  armed: string; // a stop or restart waiting for the second click
  host: string;
  logs: Logs;
  /** Free memory (MB, like the Pi's own minute history) at every 5-second reading this page has seen, oldest first: a live graph between the Pi's minute readings. */
  live: number[];
  /** Counts fresh readings, so the Live light can send out one ring per reading (the Pi's heartbeat). */
  beat: number;
  act: (action: string, target?: string) => Promise<void>;
  /** Read the Pi again now, after a change made outside act(). */
  refresh: () => Promise<void>;
  showLogs: (app: App | null) => Promise<void>;
  clearNotice: () => void;
  logout: () => Promise<void>;
};

const Ctx = createContext<Value | null>(null);
const KEEP = 72; // six minutes of 5-second readings

export const useHomelab = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useHomelab outside HomelabProvider");
  return v;
};

const send = (action: string, target?: string) =>
  fetch("/api/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, target }) });

/** One poll of the Pi shared by every page, so moving between pages never refetches or flashes. */
export function HomelabProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [armed, setArmed] = useState("");
  const [host, setHost] = useState("");
  const [logs, setLogs] = useState<Logs>(null);
  const [live, setLive] = useState<number[]>([]);
  const [beat, setBeat] = useState(0);
  const polling = useRef(false);

  const refresh = useCallback(async () => {
    if (polling.current) return;
    polling.current = true;
    const res = await fetch("/api/snapshot").catch(() => null);
    polling.current = false;
    if (res?.status === 401) return location.assign("/login");
    const body = await res?.json().catch(() => null);
    if (res?.ok) {
      setData(body);
      setError("");
      const m = memory(body);
      setLive((l) => [...l, m.freeMb].slice(-KEEP));
      setBeat((b) => b + 1);
    } else setError(body?.error ?? "Cannot reach the dashboard server");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only known in the browser
    setHost(location.hostname);
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!document.hidden) await refresh(); // a hidden tab costs the Pi nothing
      if (!stop) timer = setTimeout(poll, 5000);
    };
    poll();
    const back = () => !document.hidden && refresh();
    document.addEventListener("visibilitychange", back);
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [refresh]);

  // A pending confirmation can be cancelled with Escape, and lapses after 4 s, but not while its button has focus.
  useEffect(() => {
    if (!armed) return;
    const cancel = () => setArmed("");
    const timer = setInterval(() => document.activeElement?.getAttribute("data-armed") !== "true" && cancel(), 4000);
    const key = (e: KeyboardEvent) => e.key === "Escape" && cancel();
    addEventListener("keydown", key);
    return () => {
      clearInterval(timer);
      removeEventListener("keydown", key);
    };
  }, [armed]);

  const act = useCallback(
    async (action: string, target?: string) => {
      const key = `${action} ${target ?? ""}`;
      // stopping and restarting interrupt something: ask for a second click
      if (/\.(stop|restart|reboot|shutdown)$/.test(action) && armed !== key) return setArmed(key);
      setArmed("");
      setBusy(key);
      setNotice("");
      const res = await send(action, target).catch(() => null);
      if (!res?.ok) setNotice((await res?.json().catch(() => null))?.error ?? "The action did not reach the server");
      await refresh();
      setBusy("");
    },
    [armed, refresh],
  );

  const showLogs = useCallback(async (app: App | null) => {
    if (!app) return setLogs(null);
    setLogs({ id: app.id, name: app.name, text: "Loading" });
    const res = await send("app.logs", app.id).catch(() => null);
    const body = await res?.json().catch(() => null);
    setLogs({ id: app.id, name: app.name, text: res?.ok ? body.logs || "No log lines." : (body?.error ?? "Could not read the logs") });
  }, []);

  const logout = useCallback(async () => {
    await fetch("/api/logout", { method: "POST" }).catch(() => {});
    location.assign("/login");
  }, []);

  return (
    <Ctx.Provider value={{ data, error, notice, busy, armed, host, logs, live, beat, act, refresh, showLogs, clearNotice: () => setNotice(""), logout }}>
      {children}
    </Ctx.Provider>
  );
}
