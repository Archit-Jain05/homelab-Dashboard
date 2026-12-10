"use client";

import { useState } from "react";
import { ExternalLink, Play, RotateCw, ScrollText, Search, Square, X } from "lucide-react";
import { size } from "@/lib/homelab";
import { useHomelab } from "@/components/panel/Data";
import { Ready } from "@/components/panel/Frame";
import { appTone, Control, Dot, stateWord } from "@/components/panel/ui";

const FILTERS = ["All", "Running", "Stopped"] as const;

export default function AppsPage() {
  return (
    <Ready>
      <Apps />
    </Ready>
  );
}

function Apps() {
  const { data, host, logs, showLogs } = useHomelab();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [query, setQuery] = useState("");
  const d = data!;
  const apps = d.apps.filter((a) => a.name.toLowerCase().includes(query.trim().toLowerCase()) && (filter === "All" || (filter === "Running") === a.running));
  const up = d.apps.filter((a) => a.state === "running").length;

  return (
    <div className="page">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Apps</h1>
          <p className="mt-1.5 text-muted">
            {up} of {d.apps.length} running. Stop and restart ask you to confirm.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="field">
            <Search size={14} strokeWidth={1.8} aria-hidden />
            <span className="sr-only">Search apps</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="w-28 bg-transparent text-ink placeholder:text-muted" />
          </label>
          <div className="segmented" role="group" aria-label="Show">
            {FILTERS.map((f) => (
              <button key={f} type="button" aria-pressed={f === filter} onClick={() => setFilter(f)}>
                {f}
              </button>
            ))}
          </div>
        </div>
      </header>

      <ul className="rows">
        {apps.map((a) => {
          const open = logs?.id === a.id;
          return (
            <li key={a.id} className="flex flex-col">
              <div className="row">
                <Dot tone={appTone(a.state)} />
                <span className="min-w-0 flex-1 truncate font-medium">{a.name}</span>
                {a.protected && (
                  <span className="hidden text-xs text-muted sm:inline" title="Stopping it would cut off this dashboard">
                    Always on
                  </span>
                )}
                <span className={`w-20 text-xs ${a.state === "running" ? "text-muted" : a.state === "unhealthy" ? "text-warm" : "text-bad"}`}>{stateWord(a.state)}</span>
                <span className="hidden w-16 text-right text-xs text-muted tabular-nums sm:inline">{a.running ? size(a.memMb) : ""}</span>
                <span className="actions">
                  {a.running && (a.url || (a.port && host)) && (
                    // its public address when it has one, else the port on the Pi (Tailscale)
                    <a href={a.url ?? `http://${host}:${a.port}`} target="_blank" rel="noreferrer" className="btn btn-icon" aria-label={`Open ${a.name}`} title={`Open ${a.name}${a.url ? ` (${a.url.replace("https://", "")})` : ""}`}>
                      <ExternalLink size={14} strokeWidth={1.8} aria-hidden />
                    </a>
                  )}
                  <button type="button" onClick={() => showLogs(open ? null : a)} aria-label={`Logs of ${a.name}`} aria-expanded={open} title={`Logs of ${a.name}`} className={`btn btn-icon ${open ? "!text-ink" : ""}`}>
                    <ScrollText size={14} strokeWidth={1.8} aria-hidden />
                  </button>
                  {a.state === "stopped" && <Control action="app.start" target={a.id} verb="Start" name={a.name} icon={Play} />}
                  {a.state !== "stopped" && !a.protected && <Control action="app.restart" target={a.id} verb="Restart" name={a.name} icon={RotateCw} />}
                  {a.running && !a.protected && <Control action="app.stop" target={a.id} verb="Stop" name={a.name} icon={Square} />}
                </span>
              </div>
              {open && (
                <section aria-label={`Logs of ${a.name}`} className="reveal mb-3 ml-[18px] rounded-lg bg-panel p-3">
                  <div className="flex items-center justify-between gap-3 pb-2">
                    <h2 className="text-xs text-muted">Last log lines of {a.name}</h2>
                    <button type="button" onClick={() => showLogs(null)} className="btn btn-icon" aria-label="Close logs">
                      <X size={14} aria-hidden />
                    </button>
                  </div>
                  <pre tabIndex={0} className="max-h-72 overflow-auto text-[11px] leading-relaxed text-muted">
                    {logs.text}
                  </pre>
                </section>
              )}
            </li>
          );
        })}
        {!apps.length && <li className="py-3 text-muted">No app matches. Clear the search or pick All.</li>}
      </ul>
    </div>
  );
}
