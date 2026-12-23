"use client";

import { useState } from "react";
import { Play, Square } from "lucide-react";
import { ago, size, when, type LiveSession, type PastSession, type Session } from "@/lib/homelab";
import { Control, Dot } from "./ui";

/** A Claude session open on the Pi now, wherever it was started: its name, where it runs, and whether Claude is working. Stopping asks you to confirm. */
export function LiveRow({ s }: { s: LiveSession }) {
  return (
    <li className="row !py-2">
      <Dot tone="ok" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium" title={s.name}>
          {s.name}
        </span>
        <span className="caption truncate" title={`Opened ${when(s.startedAt)}`}>
          {s.where === "~" ? "Home folder" : s.where}, opened {ago(s.startedAt)}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end">
        <span className={`text-xs leading-5 ${s.busy ? "text-ok" : "text-muted"}`}>{s.busy ? "Working" : "Idle"}</span>
        <span className="caption font-mono">{size(s.memMb)}</span>
      </span>
      <span className="slot">
        <Control action="live.stop" target={s.id} verb="Stop" name={s.name} icon={Square} />
      </span>
    </li>
  );
}

const FEW = 8;

/** Every session that is not open now, the latest first. Start goes on where it left off, with Remote Control on. */
export function PastSessions({ past }: { past: PastSession[] }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="rows">
        {(all ? past : past.slice(0, FEW)).map((s) => (
          <li key={s.id} className="row !py-2">
            <Dot tone="idle" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium" title={s.name}>
                {s.name}
              </span>
              <span className="caption truncate" title={`Last used ${when(s.lastAt)}`}>
                {s.where === "~" ? "Home folder" : s.where}, {s.gone ? "folder deleted" : ago(s.lastAt)}
              </span>
            </span>
            <span className="slot">{!s.gone && <Control action="past.start" target={s.id} verb="Start" name={s.name} icon={Play} />}</span>
          </li>
        ))}
        {!past.length && <li className="py-2 text-muted">Sessions you close show up here.</li>}
      </ul>
      {past.length > FEW && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="btn self-start">
          {all ? "Show fewer" : `Show all ${past.length}`}
        </button>
      )}
    </>
  );
}

/** A project in ~/repos and its session server, which can be started and stopped from here. */
export function ProjectRow({ s }: { s: Session }) {
  return (
    <li className="row">
      <Dot tone={s.starting ? "warn" : s.running ? "ok" : "idle"} pulse={s.starting} />
      <span className="min-w-0 flex-1 truncate font-medium" title={s.name}>
        {s.name}
      </span>
      <span className={`text-xs ${s.starting ? "text-warn" : "text-muted"}`}>{s.starting ? "Starting" : s.running ? <>Ready, <span className="font-mono">{size(s.memMb)}</span></> : "Off"}</span>
      <span className="slot">
        {s.running ? <Control action="session.stop" target={s.name} verb="Stop" name={s.name} icon={Square} /> : <Control action="session.start" target={s.name} verb="Start" name={s.name} icon={Play} />}
      </span>
    </li>
  );
}
