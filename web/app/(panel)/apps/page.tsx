"use client";

import { useState } from "react";
import { ExternalLink, Play, RotateCw, ScrollText, Search, Square, X } from "lucide-react";
import { size } from "@/lib/homelab";
import { hostOf } from "@/lib/format";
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
  const boxes = d.apps.flatMap((a) => a.containers ?? []);

  return (
    <div className="page">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <p className="text-muted">
          {up} of {d.apps.length} apps running{boxes.length > 0 && `, ${boxes.filter((b) => b.state !== "stopped").length} of ${boxes.length} containers`}. Stop and restart ask you to confirm.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="field">
            <Search size={14} strokeWidth={1.8} aria-hidden />
            <span className="sr-only">Search apps</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="w-32 bg-transparent text-ink placeholder:text-muted" />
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

      <ul className="cards">
        {apps.map((a) => {
          const open = logs?.id === a.id;
          const href = a.running ? (a.url ?? (a.port && host ? `http://${host}:${a.port}` : null)) : null; // its public address, else the port on the Pi (Tailscale)
          const parts = a.containers ?? [];
          return (
            <li key={a.id} data-slot className={`tile !gap-1 ${open ? "card-open" : ""}`}>
              <div className="flex items-center gap-3">
                <Dot tone={appTone(a.state)} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <h2 className="truncate text-[15px] leading-6 font-medium">{a.name}</h2>
                  <p className="caption truncate">
                    <span className={a.state === "running" ? "" : a.state === "unhealthy" ? "text-warn" : "text-bad"}>{stateWord(a.state)}</span>
                    {a.running && (
                      <>
                        , <span className="font-mono">{size(a.memMb)}</span>
                      </>
                    )}
                    <span className="max-sm:hidden">{a.protected ? ", always on" : a.url ? `, ${hostOf(a.url)}` : a.port ? `, port ${a.port}` : ""}</span>
                  </p>
                </div>
                <span className="card-actions">
                  {href && (
                    <a href={href} target="_blank" rel="noreferrer" className="btn btn-icon" aria-label={`Open ${a.name}`} title={`Open ${a.name}${a.url ? ` (${hostOf(a.url)})` : ""}`}>
                      <ExternalLink size={14} strokeWidth={1.8} aria-hidden />
                    </a>
                  )}
                  <button type="button" onClick={() => showLogs(open ? null : a)} aria-label={`Logs of ${a.name}`} aria-expanded={open} title={`Logs of ${a.name}`} className={`btn btn-icon ${open ? "!text-accent" : ""}`}>
                    <ScrollText size={14} strokeWidth={1.8} aria-hidden />
                  </button>
                  {a.state === "stopped" && <Control action="app.start" target={a.id} verb="Start" name={a.name} icon={Play} />}
                  {a.state !== "stopped" && !a.protected && <Control action="app.restart" target={a.id} verb="Restart" name={a.name} icon={RotateCw} />}
                  {a.running && !a.protected && <Control action="app.stop" target={a.id} verb="Stop" name={a.name} icon={Square} />}
                </span>
              </div>
              {/* one container is the app itself: its state and memory are already above */}
              {parts.length > 1 && (
                <ul aria-label={`Containers of ${a.name}`} className="boxes">
                  {parts.map((p) => (
                    <li key={p.name}>
                      <Dot tone={appTone(p.state)} />
                      <span className="min-w-0 flex-1 truncate" title={p.name}>
                        {p.name}
                      </span>
                      <span className={p.state === "running" ? "font-mono" : p.state === "unhealthy" ? "text-warn" : "text-bad"}>{p.state === "running" ? size(p.memMb) : stateWord(p.state)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {open && (
                <section aria-label={`Logs of ${a.name}`} className="reveal mt-2 rounded-2xl border border-line bg-ground/60 p-3">
                  <div className="flex items-center justify-between gap-3 pb-2">
                    <h3 className="text-xs text-muted">Last log lines of {a.name}</h3>
                    <button type="button" onClick={() => showLogs(null)} className="btn btn-icon" aria-label="Close logs">
                      <X size={14} aria-hidden />
                    </button>
                  </div>
                  <pre tabIndex={0} className="max-h-72 overflow-auto font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-muted">
                    {logs.text}
                  </pre>
                </section>
              )}
            </li>
          );
        })}
      </ul>
      {!apps.length && <p className="text-muted">No app matches. Clear the search or pick All.</p>}
    </div>
  );
}
