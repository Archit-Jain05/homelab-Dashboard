"use client";

import { useEffect, useState } from "react";
import { Clock, LoaderCircle, Send } from "lucide-react";
import { ago, claude, memory, size, when, type ClaudeHi, type HiAccount } from "@/lib/homelab";
import { useHomelab } from "@/components/panel/Data";
import { Ready } from "@/components/panel/Frame";
import { LiveRow, PastSessions, ProjectRow } from "@/components/panel/Sessions";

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
  const { count, memMb } = claude(d);
  const live = d.liveSessions ?? [];
  const projects = [...d.sessions].sort((a, b) => Number(b.running) - Number(a.running)); // the ones that are on come first

  return (
    <div className="page">
      <p className="text-muted">
        {count ? `${count} running, using ${size(memMb)}.` : "None running."} {size(mem.freeMb)} of memory free{mem.low ? ": stop one before starting another." : "."}
      </p>

      <div className="split">
        <div className="flex min-w-0 flex-col gap-4">
          {d.liveSessions && (
            <section aria-labelledby="open-title" className="tile">
              <h2 id="open-title" className="text-[15px] font-semibold">
                Open now
              </h2>
              <ul className="rows -mt-1">
                {live.map((s) => (
                  <LiveRow key={s.id} s={s} />
                ))}
                {!live.length && <li className="py-2 text-muted">No Claude session is open on the Pi.</li>}
              </ul>
            </section>
          )}

          {d.pastSessions && (
            <section aria-labelledby="past-title" className="tile">
              <div>
                <h2 id="past-title" className="text-[15px] font-semibold">
                  Stopped
                </h2>
                <p className="mt-1 text-muted">Every session started on the Pi, from any folder. Start one to go on where it left off, from the Claude app or in a Terminal tab here.</p>
              </div>
              <PastSessions past={d.pastSessions} />
            </section>
          )}

          <section aria-labelledby="projects-title" className="tile">
            <div>
              <h2 id="projects-title" className="text-[15px] font-semibold">
                Projects
              </h2>
              <p className="mt-1 text-muted">Start one to open new sessions for it from the Claude app. Stopping asks you to confirm.</p>
            </div>
            <ul className="rows">
              {projects.map((s) => (
                <ProjectRow key={s.name} s={s} />
              ))}
              {!projects.length && <li className="py-2 text-muted">No projects in ~/repos on the Pi yet.</li>}
            </ul>
          </section>
        </div>

        {d.claudeHi && <HiSender hi={d.claudeHi} />}
      </div>
    </div>
  );
}

/** Says hi from each Claude account (cswap on the Pi) so its 5-hour window starts: now, or every day at that account's own time. */
function HiSender({ hi }: { hi: ClaudeHi }) {
  const { busy, act } = useHomelab();
  const sending = hi.running || busy === "claude.hi ";
  const [said, of] = hi.lastText.split("/");
  const last = hi.lastAt
    ? `Last run ${ago(hi.lastAt)}: ${hi.lastOk ? (of === "1" ? "the account said hi" : of === "2" ? "both accounts said hi" : `all ${of} accounts said hi`) : `${said} of ${of} accounts said hi; check the logins with cswap list`}.`
    : "It hasn't run yet.";
  const accounts = hi.accounts ?? [];

  return (
    <section aria-label="Daily Claude hi" className="tile gap-3">
      <div>
        <h2 className="text-[15px] font-semibold">Daily Claude hi</h2>
        <p className="mt-1 text-muted">Says a short hi from each Claude account on the Pi, so each account&apos;s 5-hour window starts counting. Every account has its own time.</p>
      </div>
      <div>
        <button type="button" onClick={() => act("claude.hi")} disabled={sending || !!busy} className="btn btn-solid">
          {sending ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Send size={14} strokeWidth={2} aria-hidden />}
          {sending ? "Saying hi" : "Send hi now"}
        </button>
      </div>
      {accounts.length ? (
        <ul className="rows">
          {accounts.map((a) => (
            <HiAccountRow key={a.number} a={a} />
          ))}
        </ul>
      ) : (
        <HiAllAccounts hi={hi} />
      )}
      <p className="text-xs text-muted" role="status" title={hi.lastAt ? when(hi.lastAt) : undefined}>
        {hi.at ? "Times are the Pi's." : "Off: no daily time."} {last}
      </p>
    </section>
  );
}

/** One account: its name, its daily time, and when it last said hi. */
function HiAccountRow({ a }: { a: HiAccount }) {
  const { busy, act } = useHomelab();
  const [time, setTime] = useState(a.at ?? "08:00");
  useEffect(() => {
    if (a.at) setTime(a.at); // follow a time changed elsewhere (the phone app)
  }, [a.at]);
  const valid = /^\d\d:\d\d$/.test(time);
  return (
    <li className="grid gap-2 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="font-medium">
          Account {a.number} <span className="font-normal text-muted">{a.label}</span>
        </p>
        {a.lastAt && (
          <p className={`text-xs ${a.lastOk ? "text-muted" : "text-bad"}`} title={when(a.lastAt)}>
            {a.lastOk ? "Said hi" : "Failed"} {ago(a.lastAt)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="field">
          <Clock size={14} strokeWidth={1.8} aria-hidden />
          <span className="text-muted">Every day at</span>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label={`Time for account ${a.number}`} className="bg-transparent font-mono text-ink" />
        </label>
        {time !== a.at && (
          <button type="button" onClick={() => act("claude.schedule", `${a.number}=${time}`)} disabled={!!busy || !valid} className="btn">
            {busy === `claude.schedule ${a.number}=${time}` ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : null}
            {a.at ? "Change time" : "Turn on"}
          </button>
        )}
        {a.at && (
          <button type="button" onClick={() => act("claude.schedule", `${a.number}=off`)} disabled={!!busy} className="btn">
            Turn off
          </button>
        )}
      </div>
    </li>
  );
}

/** One time for every account: what a helper from before per-account times offers. */
function HiAllAccounts({ hi }: { hi: ClaudeHi }) {
  const { busy, act } = useHomelab();
  const [time, setTime] = useState(hi.at ?? "08:00");
  useEffect(() => {
    if (hi.at) setTime(hi.at);
  }, [hi.at]);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="field">
        <Clock size={14} strokeWidth={1.8} aria-hidden />
        <span className="text-muted">Every day at</span>
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="bg-transparent font-mono text-ink" />
      </label>
      {time !== hi.at && (
        <button type="button" onClick={() => act("claude.schedule", time)} disabled={!!busy || !/^\d\d:\d\d$/.test(time)} className="btn">
          {busy === `claude.schedule ${time}` ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : null}
          {hi.at ? "Change time" : "Turn on"}
        </button>
      )}
      {hi.at && (
        <button type="button" onClick={() => act("claude.schedule", "off")} disabled={!!busy} className="btn">
          Turn off
        </button>
      )}
    </div>
  );
}
