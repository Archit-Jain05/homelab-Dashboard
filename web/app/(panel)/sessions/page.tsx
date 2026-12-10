"use client";

import { useEffect, useState } from "react";
import { Clock, LoaderCircle, Play, Send, Square } from "lucide-react";
import { ago, memory, size, when, type ClaudeHi } from "@/lib/homelab";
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
    <div className="page page-narrow">
      <header>
        <h1 className="page-title">Claude sessions</h1>
        <p className="mt-1 text-muted">
          {running.length ? `${running.length} running, using ${size(used)}.` : "None running."} {size(mem.freeMb)} free{mem.low ? ": stop one before starting another." : "."}
        </p>
      </header>

      <ul className="tile rows !gap-0 !py-1.5">
        {d.sessions.map((s) => (
          <li key={s.name} className="row">
            <Dot tone={s.starting ? "warn" : s.running ? "ok" : "idle"} pulse={s.starting} />
            <span className="min-w-0 flex-1 truncate font-medium" title={s.name}>
              {s.name}
            </span>
            <span className={`text-xs ${s.starting ? "text-warn" : s.running ? "text-ok" : "text-muted"}`}>{s.starting ? "Starting or retrying" : s.running ? <>Running, <span className="font-mono">{size(s.memMb)}</span></> : "Stopped"}</span>
            <span className="slot">
              {s.running ? <Control action="session.stop" target={s.name} verb="Stop" name={s.name} icon={Square} /> : <Control action="session.start" target={s.name} verb="Start" name={s.name} icon={Play} />}
            </span>
          </li>
        ))}
        {!d.sessions.length && <li className="py-3 text-muted">No sessions are set up on the Pi.</li>}
      </ul>

      <p className="text-xs text-muted">Each session is a Claude Code Remote Control server for one project. Stopping one asks you to confirm.</p>

      {d.claudeHi && <HiSender hi={d.claudeHi} />}
    </div>
  );
}

/** Says hi from every Claude account (cswap on the Pi) so each one's 5-hour window starts: now, or every day at a set time. */
function HiSender({ hi }: { hi: ClaudeHi }) {
  const { busy, act } = useHomelab();
  const [time, setTime] = useState(hi.at ?? "08:00");
  useEffect(() => {
    if (hi.at) setTime(hi.at); // follow a time changed elsewhere (the phone app)
  }, [hi.at]);
  const sending = hi.running || busy === "claude.hi ";
  const [said, of] = hi.lastText.split("/");
  const last = hi.lastAt
    ? `Last run ${ago(hi.lastAt)}: ${hi.lastOk ? `every account said hi (${of})` : `${said} of ${of} accounts said hi; check the logins with cswap list`}.`
    : "It hasn't run yet.";

  return (
    <section aria-label="Start the 5-hour windows" className="tile gap-3">
      <div>
        <h2 className="text-[15px] font-semibold">Start the 5-hour windows</h2>
        <p className="mt-1 text-muted">Says a short hi from every Claude account on the Pi, so each account&apos;s 5-hour window starts counting.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => act("claude.hi")} disabled={sending || !!busy} className="btn btn-solid">
          {sending ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Send size={14} strokeWidth={2} aria-hidden />}
          {sending ? "Saying hi" : "Send hi now"}
        </button>
        <label className="field">
          <Clock size={14} strokeWidth={1.8} aria-hidden />
          <span className="text-muted">Every day at</span>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="bg-transparent font-mono text-ink" />
        </label>
        <button type="button" onClick={() => act("claude.schedule", time)} disabled={!!busy || !/^\d\d:\d\d$/.test(time) || time === hi.at} className="btn">
          {busy === `claude.schedule ${time}` ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : null}
          {hi.at ? "Change time" : "Turn on"}
        </button>
        {hi.at && (
          <button type="button" onClick={() => act("claude.schedule", "off")} disabled={!!busy} className="btn">
            Turn off
          </button>
        )}
      </div>
      <p className="text-xs text-muted" role="status" title={hi.lastAt ? when(hi.lastAt) : undefined}>
        {hi.at ? `On: every day at ${hi.at} (the Pi's time).` : "Off: no daily time."} {last}
      </p>
    </section>
  );
}
