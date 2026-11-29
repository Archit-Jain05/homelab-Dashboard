"use client";

import { useCallback, useEffect, useState } from "react";
import { HardDrive, House, MemoryStick, Thermometer } from "lucide-react";
import { memory, size, when, type App, type Snapshot } from "@/lib/homelab";
import MetricCard from "./MetricCard";
import Sidebar from "./Sidebar";

const FILTERS = ["All", "Running", "Stopped"] as const;
const btn = "min-h-11 rounded-[10px] border border-edge px-3.5";
const panel = "rounded-[18px] border border-line bg-panel";
const pill = { running: "bg-ok-bg text-ok", stopped: "bg-bad-bg text-bad", unhealthy: "bg-[#33210d] text-warm" };

export default function Dashboard() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(""); // "action target" while it runs
  const [armed, setArmed] = useState(""); // a stop or restart waiting for the second click
  const [logs, setLogs] = useState<{ name: string; text: string } | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [query, setQuery] = useState("");
  const [host, setHost] = useState("");

  const refresh = useCallback(async () => {
    const res = await fetch("/api/snapshot").catch(() => null);
    if (res?.status === 401) return location.assign("/login");
    const body = await res?.json().catch(() => null);
    if (res?.ok) {
      setData(body);
      setError("");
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
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [refresh]);

  const send = (action: string, target?: string) =>
    fetch("/api/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, target }) });

  async function act(action: string, target?: string) {
    const key = `${action} ${target ?? ""}`;
    // stopping and restarting interrupt something: ask for a second click
    if (/\.(stop|restart)$/.test(action) && armed !== key) return setArmed(key);
    setArmed("");
    setBusy(key);
    setNotice("");
    const res = await send(action, target).catch(() => null);
    if (!res?.ok) setNotice((await res?.json().catch(() => null))?.error ?? "The action did not reach the server");
    await refresh();
    setBusy("");
  }

  async function showLogs(app: App) {
    setLogs({ name: app.name, text: "Loading" });
    const res = await send("app.logs", app.id).catch(() => null);
    const body = await res?.json().catch(() => null);
    setLogs({ name: app.name, text: res?.ok ? body.logs || "No log lines." : (body?.error ?? "Could not read the logs") });
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    location.assign("/login");
  }

  if (!data)
    return (
      <main className="flex min-h-screen items-center justify-center p-6 text-muted" role="status">
        {error || "Reading the Pi"}
      </main>
    );

  const mem = memory(data);
  const match = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase());
  const apps = data.apps.filter((a) => match(a.name) && (filter === "All" || (filter === "Running") === a.running));
  const sessions = data.sessions.filter((s) => match(s.name));
  const up = data.apps.filter((a) => a.state === "running").length;
  const wrong = data.apps.filter((a) => a.state !== "running");
  const status = error
    ? `Showing the last reading. ${error}`
    : wrong.length
      ? wrong.map((a) => `${a.name} is ${a.state}`).join(", ")
      : "All apps are running";
  const links = data.apps.filter((a) => a.port && host).map((a) => ({ label: a.name, href: `http://${host}:${a.port}` }));
  const backup = data.backup.running ? "Running" : `${when(data.backup.at)}${data.backup.at && !data.backup.ok ? " (with errors)" : ""}`;
  const strip = [
    ["Temperature", `${data.tempC} °C`],
    ["Memory free", size(mem.freeMb)],
    ["Apps", `${up} of ${data.apps.length}`],
    ["Disk errors", String(data.diskErrors)],
    ["Last backup", backup],
  ];
  const label = (action: string, target: string, idle: string) =>
    busy === `${action} ${target}` ? "Working" : armed === `${action} ${target}` ? `Confirm ${idle.toLowerCase()}` : idle;

  return (
    <div className="flex min-h-screen flex-wrap">
      <Sidebar apps={data.apps.length} alerts={data.alerts.length} links={links} onLogout={logout} />
      <main id="top" className="flex min-w-0 grow-[999] basis-[660px] flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3.5 border-b border-line px-7 py-4">
          <div className="flex items-center gap-2.5 text-muted">
            <House size={20} strokeWidth={1.7} aria-hidden />
            <span>Overview</span>
            <span aria-hidden>/</span>
            <span className="text-ink">Dashboard</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex min-h-11 items-center gap-2 rounded-xl border border-edge bg-panel px-3.5 text-muted">
              Search
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="apps, sessions" className="w-36 bg-transparent text-ink" />
            </label>
            <button id="backup" type="button" disabled={data.backup.running || !!busy} onClick={() => act("backup.run")} className="min-h-11 rounded-xl bg-ink px-4 font-semibold text-ground">
              {data.backup.running || busy === "backup.run " ? "Backing up" : "Run backup"}
            </button>
          </div>
        </header>

        <dl className="flex overflow-x-auto border-b border-line bg-side whitespace-nowrap">
          {strip.map(([k, v]) => (
            <div key={k} className="flex gap-2.5 border-r border-line px-6 py-3 last:border-r-0">
              <dt className="text-muted">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-col gap-6 px-7 pt-6 pb-9">
          <div className="flex flex-col gap-2">
            <p className="flex items-center gap-2 text-[13px] text-muted" role="status">
              <span aria-hidden className={`size-2 shrink-0 rounded-full ${error || wrong.length ? "bg-warm" : "bg-ok"}`} />
              {status}
            </p>
            <h1 className="text-4xl leading-tight font-semibold text-[#a9a9b6]">
              Live server
              <br />
              <span className="text-ink">status</span>
            </h1>
            {notice && <p role="alert" className="text-bad">{notice}</p>}
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(250px,1fr))] gap-[18px]">
            <MetricCard title="Memory" note={`${size(data.totalMb)} total`} label="Free now" value={size(mem.freeMb)} pill={mem.low ? "Low, stop a session" : "Room for more"} tone={mem.low ? "bad" : "ok"} color="#8b8cf6" icon={MemoryStick} trend={data.trends.memory} />
            <MetricCard title="Processor" note="Fan on above 58 °C" label="Temperature" value={`${data.tempC} °C`} pill={data.tempC >= 60 ? "Hot" : "Cool"} tone={data.tempC >= 60 ? "bad" : "ok"} color="#f9a53f" icon={Thermometer} trend={data.trends.temp} />
            <MetricCard title="Storage" note={`USB disk, ${data.diskGb} GB`} label="Used" value={`${data.diskUsedPct}%`} pill={data.diskErrors ? `${data.diskErrors} disk errors` : "No disk errors"} tone={data.diskErrors ? "bad" : "ok"} color="#4fd6cf" icon={HardDrive} trend={data.trends.disk} />
          </div>

          <section aria-label="Memory use by app" className={`${panel} flex flex-col gap-3 px-5 py-4`}>
            <div aria-hidden className="flex h-3.5 gap-[3px] overflow-hidden rounded-[10px] bg-raised p-[3px]">
              {mem.segments.map((s) => (
                <div key={s.name} className="rounded" style={{ width: `${(s.mb / data.totalMb) * 100}%`, background: s.color }} />
              ))}
            </div>
            <ul className="flex flex-wrap gap-x-6 gap-y-2">
              {mem.segments.map((s) => (
                <li key={s.name} className="flex items-center gap-2">
                  <span aria-hidden className="size-[9px] rounded-[3px]" style={{ background: s.color }} />
                  {s.name}
                  <span className="text-muted">{size(s.mb)}</span>
                </li>
              ))}
            </ul>
          </section>

          <div className="flex flex-wrap items-start gap-[18px]">
            <section id="apps" aria-label="Apps" className="flex min-w-0 flex-[3_1_520px] flex-col gap-3.5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <h2 className="text-lg font-semibold">App overview</h2>
                <div className="flex gap-1.5">
                  {FILTERS.map((f) => (
                    <button key={f} type="button" aria-pressed={f === filter} onClick={() => setFilter(f)} className={`${btn} ${f === filter ? "border-[#5253a8] bg-[#23234a]" : ""}`}>
                      {f}
                    </button>
                  ))}
                </div>
              </div>
              <div className={`${panel} overflow-x-auto`}>
                <table className="w-full min-w-[600px] text-left">
                  <thead className="bg-[#141419] text-xs text-muted">
                    <tr>
                      <th className="px-4 py-3 font-medium">App</th>
                      <th className="font-medium">State</th>
                      <th className="font-medium">Memory</th>
                      <th className="pr-4 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {apps.map((a) => (
                      <tr key={a.id} className="border-t border-line">
                        <td className="px-4 py-2.5">
                          <span className="inline-flex items-center gap-2.5 font-medium">
                            <span aria-hidden className="inline-flex size-7 items-center justify-center rounded-full bg-raised text-xs">{a.name[0].toUpperCase()}</span>
                            {a.name}
                          </span>
                        </td>
                        <td>
                          <span className={`rounded-full px-2.5 py-0.5 text-xs capitalize ${pill[a.state]}`}>{a.state}</span>
                        </td>
                        <td>{a.running ? size(a.memMb) : "none"}</td>
                        <td className="py-2 pr-4">
                          <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => showLogs(a)} aria-label={`Logs of ${a.name}`} className={btn}>Logs</button>
                            {a.running && !a.protected && (
                              <button type="button" disabled={!!busy} onClick={() => act("app.stop", a.id)} className={btn}>{label("app.stop", a.id, "Stop")}</button>
                            )}
                            {a.state === "stopped" ? (
                              <button type="button" disabled={!!busy} onClick={() => act("app.start", a.id)} className={`${btn} min-w-24 bg-raised`}>{label("app.start", a.id, "Start")}</button>
                            ) : (
                              <button type="button" disabled={!!busy || a.protected} title={a.protected ? "Keeps this dashboard reachable" : undefined} onClick={() => act("app.restart", a.id)} className={`${btn} min-w-24 bg-raised`}>
                                {label("app.restart", a.id, "Restart")}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {!apps.length && (
                      <tr className="border-t border-line">
                        <td colSpan={4} className="px-4 py-4 text-muted">No app matches this filter.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {logs && (
                <div className={`${panel} flex flex-col gap-2 p-4`}>
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-semibold">Logs of {logs.name}, last lines</h3>
                    <button type="button" onClick={() => setLogs(null)} className={btn}>Close</button>
                  </div>
                  <pre tabIndex={0} className="max-h-96 overflow-auto rounded-[10px] bg-ground p-3 text-xs leading-relaxed text-muted">{logs.text}</pre>
                </div>
              )}
            </section>

            <div className="flex min-w-0 flex-[2_1_320px] flex-col gap-[18px]">
              <section id="sessions" aria-label="Claude sessions" className={`${panel} px-5 pt-4 pb-2`}>
                <h2 className="mb-2 text-lg font-semibold">Claude sessions</h2>
                {sessions.map((s) => {
                  const action = s.running ? "session.stop" : "session.start";
                  return (
                    <div key={s.name} className="flex items-center justify-between gap-3 border-t border-line py-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{s.name}</div>
                        <div className={`text-xs ${s.starting ? "text-warm" : s.running ? "text-ok" : "text-muted"}`}>
                          {s.starting ? "Starting or retrying" : s.running ? `Running, ${size(s.memMb)}` : "Stopped"}
                        </div>
                      </div>
                      <button type="button" disabled={!!busy} aria-label={`${s.running ? "Stop" : "Start"} ${s.name}`} onClick={() => act(action, s.name)} className={`${btn} min-w-20 shrink-0 ${s.running ? "" : "bg-raised"}`}>
                        {label(action, s.name, s.running ? "Stop" : "Start")}
                      </button>
                    </div>
                  );
                })}
                {!sessions.length && <p className="border-t border-line py-3 text-muted">No session matches the search.</p>}
              </section>
              <section id="alerts" aria-label="Recent alerts" className={`${panel} px-5 pt-4 pb-2`}>
                <h2 className="mb-2 text-lg font-semibold">Recent alerts</h2>
                {data.alerts.map((a) => (
                  <div key={`${a.at} ${a.text}`} className="border-t border-line py-2.5">
                    <div className={a.attention ? "text-warm" : ""}>{a.text}</div>
                    <div className="text-xs text-muted">{when(a.at)}</div>
                  </div>
                ))}
                {!data.alerts.length && <p className="border-t border-line py-3 text-muted">No alerts in the last 14 days.</p>}
              </section>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
