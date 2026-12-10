"use client";

import Link from "next/link";
import { useState } from "react";
import { DatabaseBackup, LoaderCircle, Play, Square, TriangleAlert } from "lucide-react";
import { ago, memory, size, when } from "@/lib/homelab";
import { useHomelab } from "@/components/panel/Data";
import { Ready } from "@/components/panel/Frame";
import { appTone, Control, Dot, headline, Section, Spark, stateWord, Ticker } from "@/components/panel/ui";

export default function Overview() {
  return (
    <Ready>
      <Home />
    </Ready>
  );
}

let firstPaint = true; // the staggered entrance plays once per visit, not on every return to this page

function Home() {
  const { data, error, busy, act, live } = useHomelab();
  const [stagger] = useState(() => {
    const first = firstPaint;
    firstPaint = false;
    return first;
  });
  const d = data!;
  const mem = memory(d);
  const status = headline(d, error);
  const up = d.apps.filter((a) => a.state === "running").length;
  const sessionsUp = d.sessions.filter((s) => s.running).length;
  const stopped = d.apps.filter((a) => a.state === "stopped");
  const backingUp = d.backup.running || busy === "backup.run ";
  const trend = live.length > 2 ? live : d.trends.memory;

  // The legend names the three biggest running apps; the rest are summed into one line.
  const named = mem.segments.filter((s) => s.mb > 0 && s.id !== "system" && s.id !== "sessions").sort((a, b) => b.mb - a.mb);
  const rest = named.slice(3);
  const legend = [...named.slice(0, 3), ...mem.segments.filter((s) => (s.id === "system" || s.id === "sessions") && s.mb > 0)];

  return (
    <div className={`page ${stagger ? "stagger" : ""}`}>
      <header className="flex flex-col gap-1.5">
        <h1 className="flex flex-wrap items-center gap-x-3 gap-y-2 text-2xl font-semibold tracking-tight">
          <Dot tone={status.tone} pulse={!!error} />
          <span role="status">
            <Ticker value={status.text} />
          </span>
          {!error && stopped.length > 0 && stopped.length <= 2 && (
            <span className="flex gap-1.5 text-[13px] font-normal tracking-normal">
              {stopped.map((a) => (
                <button key={a.id} type="button" disabled={!!busy} onClick={() => act("app.start", a.id)} className="btn">
                  {busy === `app.start ${a.id}` ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Play size={14} strokeWidth={1.8} aria-hidden />}
                  {stopped.length > 1 ? `Start ${a.name}` : "Start it"}
                </button>
              ))}
            </span>
          )}
        </h1>
        <p className="pl-5 text-muted">{error ? `${error}. Retrying every 5 seconds.` : `${up} of ${d.apps.length} apps up, ${sessionsUp} Claude ${sessionsUp === 1 ? "session" : "sessions"} running`}</p>
      </header>

      <section aria-label="Readings" className="readings">
        <div className="reading">
          <h2 className="text-xs text-muted">Memory free</h2>
          <div className="flex items-end justify-between gap-3">
            <Ticker value={size(mem.freeMb)} className="reading-value" />
            <Spark values={trend} color="#8b8cf6" className="mb-2 hidden h-6 w-20 shrink-0 sm:block" />
          </div>
          <p className={`text-xs ${mem.low ? "text-bad" : "text-muted"}`}>{mem.low ? "Low: stop a session" : `of ${size(d.totalMb)}`}</p>
        </div>
        <div className="reading">
          <h2 className="text-xs text-muted">Temperature</h2>
          <Ticker value={`${d.tempC} °C`} className="reading-value" />
          <p className={`text-xs ${d.tempC >= 60 ? "text-bad" : "text-muted"}`}>{d.tempC >= 60 ? "Hot: check the fan" : "Cool"}</p>
        </div>
        <div className="reading">
          <h2 className="text-xs text-muted">Storage used</h2>
          <Ticker value={`${d.diskUsedPct}%`} className="reading-value" />
          <p className={`text-xs ${d.diskErrors ? "text-bad" : "text-muted"}`}>{d.diskErrors ? `${d.diskErrors} disk errors` : `of ${d.diskGb} GB, no errors`}</p>
        </div>
        <div className="reading">
          <h2 className="text-xs text-muted">Last backup</h2>
          <div className="flex items-center justify-between gap-2">
            <span title={when(d.backup.at)}>
              <Ticker value={backingUp ? "Running" : ago(d.backup.at)} className="reading-value" />
            </span>
            <button type="button" disabled={backingUp || !!busy} onClick={() => act("backup.run")} className="btn btn-icon" aria-label="Run a backup now" title="Run a backup now">
              {backingUp ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <DatabaseBackup size={14} strokeWidth={1.8} aria-hidden />}
            </button>
          </div>
          <p className={`text-xs ${d.backup.at && !d.backup.ok ? "text-bad" : "text-muted"}`}>
            {backingUp ? "In progress" : !d.backup.at ? "No backup yet" : d.backup.ok ? "Completed" : "Finished with errors"}
          </p>
        </div>
      </section>

      <section aria-label="Memory use" className="flex flex-col gap-2.5">
        <div aria-hidden className="flex h-1.5 overflow-hidden rounded-full bg-raised">
          {mem.segments.map((s) => (
            <div key={s.id} className="mem-segment h-full min-w-0 grow-0" title={s.mb ? `${s.name}: ${size(s.mb)}` : undefined} style={{ flexBasis: `${(s.mb / d.totalMb) * 100}%`, marginRight: s.mb ? 2 : 0, background: s.color }} />
          ))}
        </div>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
          {legend.map((s) => (
            <li key={s.id} className="flex items-center gap-1.5">
              <span aria-hidden className="size-1.5 rounded-full" style={{ background: s.color }} />
              {s.name}
              <span className="text-muted">{size(s.mb)}</span>
            </li>
          ))}
          {rest.length > 0 && (
            <li className="text-muted">
              {rest.length} more {rest.length === 1 ? "app" : "apps"}, {size(rest.reduce((sum, s) => sum + s.mb, 0))}
            </li>
          )}
          <li className="flex items-center gap-1.5 text-muted">
            <span aria-hidden className="size-1.5 rounded-full bg-edge" />
            Free {size(mem.freeMb)}
          </li>
        </ul>
      </section>

      <div className="grid grid-cols-1 gap-x-12 gap-y-8 xl:grid-cols-[minmax(0,3fr)_minmax(280px,2fr)]">
        <Section title="Apps" href="/apps" more="Manage apps">
          <ul className="rows">
            {d.apps.map((a) => (
              <li key={a.id} className="row">
                <Dot tone={appTone(a.state)} />
                <span className="min-w-0 flex-1 truncate font-medium">{a.name}</span>
                <span className={`text-xs ${a.state === "running" ? "text-muted" : a.state === "unhealthy" ? "text-warm" : "text-bad"}`}>{stateWord(a.state)}</span>
                <span className="w-16 text-right text-xs text-muted tabular-nums">{a.running ? size(a.memMb) : ""}</span>
                <span className="slot">{a.state === "stopped" && <Control action="app.start" target={a.id} verb="Start" name={a.name} icon={Play} />}</span>
              </li>
            ))}
          </ul>
        </Section>

        <div className="flex min-w-0 flex-col gap-8">
          <Section title="Claude sessions" href="/sessions" more="All sessions">
            <ul className="rows">
              {d.sessions.map((s) => (
                <li key={s.name} className="row">
                  <Dot tone={s.starting ? "warn" : s.running ? "ok" : "idle"} pulse={s.starting} />
                  <span className="min-w-0 flex-1 truncate font-medium" title={s.name}>
                    {s.name}
                  </span>
                  <span className={`text-xs ${s.starting ? "text-warm" : "text-muted"}`}>{s.starting ? "Starting" : s.running ? size(s.memMb) : "Stopped"}</span>
                  <span className="slot">
                    {s.running ? <Control action="session.stop" target={s.name} verb="Stop" name={s.name} icon={Square} /> : <Control action="session.start" target={s.name} verb="Start" name={s.name} icon={Play} />}
                  </span>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Latest alerts" href="/alerts" more={d.alerts.length > 3 ? `All ${d.alerts.length} alerts` : "Alerts"}>
            {d.alerts.length ? (
              <ul className="rows">
                {d.alerts.slice(0, 3).map((a) => (
                  <li key={`${a.at} ${a.text}`} className="row">
                    <span className="flex w-4 shrink-0 justify-center">{a.attention && <TriangleAlert size={13} strokeWidth={2} className="text-warm" role="img" aria-label="Needs attention" />}</span>
                    <span className={`min-w-0 flex-1 ${a.attention ? "text-warm" : ""}`}>{a.text}</span>
                    <span className="shrink-0 text-xs text-muted" title={when(a.at)}>
                      {ago(a.at)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-2 text-muted">No alerts in the last 14 days.</p>
            )}
          </Section>
        </div>
      </div>

      <p className="text-xs text-muted">
        Need a shell or a file?{" "}
        <Link href="/terminal" className="link-quiet">
          Terminal
        </Link>{" "}
        and{" "}
        <Link href="/files" className="link-quiet">
          Files
        </Link>{" "}
        ask for your password again. Want this on your desktop or home screen?{" "}
        <Link href="/widgets" className="link-quiet">
          Widgets
        </Link>
        .
      </p>
    </div>
  );
}
