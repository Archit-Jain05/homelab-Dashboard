"use client";

import { Play, Square } from "lucide-react";
import { memory, size } from "@/lib/homelab";
import { useHomelab } from "@/components/panel/Data";
import { Ready } from "@/components/panel/Frame";
import { Control, Dot } from "@/components/panel/ui";

export default function SessionsPage() {
  return (
    <Ready>
      <Sessions />
    </Ready>
  );
}

function Sessions() {
  const { data } = useHomelab();
  const d = data!;
  const mem = memory(d);
  const running = d.sessions.filter((s) => s.running);
  const used = running.reduce((sum, s) => sum + s.memMb, 0);

  return (
    <div className="page">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">Claude sessions</h1>
        <p className="mt-1 text-muted">
          {running.length ? `${running.length} running, using ${size(used)}.` : "None running."} {size(mem.freeMb)} free{mem.low ? ": stop one before starting another." : "."}
        </p>
      </header>

      <ul className="rows">
        {d.sessions.map((s) => (
          <li key={s.name} className="row">
            <Dot tone={s.starting ? "warn" : s.running ? "ok" : "idle"} pulse={s.starting} />
            <span className="min-w-0 flex-1 truncate font-medium" title={s.name}>
              {s.name}
            </span>
            <span className={`text-xs ${s.starting ? "text-warm" : s.running ? "text-ok" : "text-muted"}`}>{s.starting ? "Starting or retrying" : s.running ? `Running, ${size(s.memMb)}` : "Stopped"}</span>
            <span className="slot">
              {s.running ? <Control action="session.stop" target={s.name} verb="Stop" name={s.name} icon={Square} /> : <Control action="session.start" target={s.name} verb="Start" name={s.name} icon={Play} />}
            </span>
          </li>
        ))}
        {!d.sessions.length && <li className="py-3 text-muted">No sessions are set up on the Pi.</li>}
      </ul>

      <p className="text-xs text-muted">Each session is a Claude Code Remote Control server for one project. Stopping one asks you to confirm.</p>
    </div>
  );
}
