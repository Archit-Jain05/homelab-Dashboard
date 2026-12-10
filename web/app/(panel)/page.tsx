"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronRight,
  Cloud,
  Database,
  DatabaseBackup,
  Ellipsis,
  GitBranch,
  LoaderCircle,
  Network,
  Play,
  RotateCw,
  ScrollText,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Triangle,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { ago, memory, size, when, type App } from "@/lib/homelab";
import { uptime } from "@/lib/widget";
import { CRITICAL, hostOf, loadPct, rate } from "@/lib/format";
import { groupPortals } from "@/lib/portals";
import { useHomelab } from "@/components/panel/Data";
import { Ready } from "@/components/panel/Frame";
import { appTone, Control, Dot, headline, Spark, stateWord, Ticker, Tile, TONE_TEXT, type Tone } from "@/components/panel/ui";

const LINE: Record<Tone, string> = { ok: "var(--color-accent)", idle: "var(--color-accent)", warn: "var(--color-warn)", bad: "var(--color-bad)" };

const SERVICES: Record<string, string> = { cloudflared: "Cloudflare tunnel", docker: "Docker", ssh: "SSH", smbd: "File sharing" };
const PORTAL_ICONS: Record<string, LucideIcon> = { cloudflare: Cloud, zerotrust: ShieldCheck, tailscale: Network, vercel: Triangle, neon: Database, github: GitBranch, claude: Sparkles, playconsole: Play };

export default function Overview() {
  return (
    <Ready>
      <Home />
    </Ready>
  );
}

let firstPaint = true; // tiles arrive once per visit, not on every return to this page

function Home() {
  const { data, error, busy, act, live, beat, logs, showLogs } = useHomelab();
  const [arrive] = useState(() => {
    const first = firstPaint;
    firstPaint = false;
    return first;
  });
  const [menu, setMenu] = useState(""); // the app tile whose actions are open
  const d = data!;
  const mem = memory(d);
  const status = headline(d, error);
  const colour = new Map(mem.segments.map((s) => [s.id, s.color])); // an app keeps its colour by its place in id order
  const up = d.apps.filter((a) => a.state === "running").length;
  const sessionsUp = d.sessions.filter((s) => s.running).length;
  const stopped = d.apps.filter((a) => a.state === "stopped");
  const backingUp = d.backup.running || busy === "backup.run ";
  const trend = live.length > 2 ? live : d.trends.memory;
  const [free, unit] = size(mem.freeMb).split(" ");
  let n = 0;
  const at = () => (arrive ? n++ : undefined); // each tile's place in the entrance

  const hot = d.tempC >= 60;
  const temps = d.trends.temp;
  const cpu = d.host ? loadPct(d.host.load[0], d.host.cpus) : 0;
  const diskTone: Tone = d.diskErrors ? "bad" : d.diskUsedPct >= 90 ? "warn" : "ok";
  const net = d.net;
  const netRange: [number, number] = [0, Math.max(1, ...(d.trends.rx ?? []), ...(d.trends.tx ?? []))];
  const hi = d.claudeHi;
  const sending = !!hi && (hi.running || busy === "claude.hi ");
  const groups = groupPortals(d.portals ?? []);
  const logApp = logs && d.apps.find((a) => a.id === logs.id);

  // The legend names the three biggest running apps; the rest are summed into one line.
  const named = mem.segments.filter((s) => s.mb > 0 && s.id !== "system" && s.id !== "sessions").sort((a, b) => b.mb - a.mb);
  const rest = named.slice(3);
  const legend = [...named.slice(0, 3), ...mem.segments.filter((s) => (s.id === "system" || s.id === "sessions") && s.mb > 0)];

  return (
    <div className="page">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="status-title flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="flex min-w-0 items-center gap-3">
              <Dot tone={status.tone} pulse={!!error} />
              <span role="status">
                <Ticker value={status.text} />
              </span>
            </span>
            {!error && stopped.length > 0 && stopped.length <= 2 && (
              <span className="flex gap-2 text-sm font-normal tracking-normal">
                {stopped.map((a) => (
                  <button key={a.id} type="button" disabled={!!busy} onClick={() => act("app.start", a.id)} className="btn">
                    {busy === `app.start ${a.id}` ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Play size={14} strokeWidth={1.8} aria-hidden />}
                    {stopped.length > 1 ? `Start ${a.name}` : "Start it"}
                  </button>
                ))}
              </span>
            )}
          </h1>
          <p className="pl-5 text-muted">
            {error
              ? `${error}. Retrying every 5 seconds.`
              : status.list.length > 2
                ? status.list.map((t) => t[0].toUpperCase() + t.slice(1)).join(" · ")
                : `${up} of ${d.apps.length} apps up · ${sessionsUp} Claude ${sessionsUp === 1 ? "session" : "sessions"} running`}
          </p>
        </div>
        <p className="flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-muted max-sm:hidden">
          <span aria-hidden className={`size-1.5 rounded-full ${error ? "bg-warn" : "bg-ok"}`} />
          <span className="text-ink">{error ? "Offline" : "Live"}</span>
          {d.host && <span className="font-mono">{d.host.name}</span>}
          {d.uptimeS !== undefined && <span>up {uptime(d.uptimeS)}</span>}
        </p>
      </header>

      <div className="cols">
        <Tile title="Memory free" i={at()} className="w2 t2" extra={<span className="caption ml-auto font-mono">of {size(d.totalMb)}</span>}>
          <div className="flex items-baseline gap-2">
            <Ticker value={free} className={`hero-figure ${mem.low ? "text-bad" : ""}`} />
            <span className="font-mono text-lg text-muted">{unit}</span>
          </div>
          <p className={`caption ${mem.low ? "text-bad" : ""}`}>{mem.low ? "Low: stop a Claude session or an app" : `${Math.round((1 - mem.freeMb / d.totalMb) * 100)}% in use, live every 5 seconds`}</p>
          <Spark values={trend} range={[0, d.totalMb]} area draw={arrive} beat={beat} height={64} color={mem.low ? LINE.bad : LINE.ok} className="min-h-16 flex-1 border-t border-dashed border-line" />
          <div className="flex flex-col gap-2.5 pt-1">
            <div aria-hidden className="flex h-2 overflow-hidden rounded-full bg-raised">
              {mem.segments.map((s) => (
                <div key={s.id} className="mem-segment h-full min-w-0 grow-0" title={s.mb ? `${s.name}: ${size(s.mb)}` : undefined} style={{ flexBasis: `${(s.mb / d.totalMb) * 100}%`, marginRight: s.mb ? 2 : 0, background: colour.get(s.id) }} />
              ))}
            </div>
            <ul aria-label="Memory use" className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {legend.map((s) => (
                <li key={s.id} className="flex items-center gap-1.5">
                  <span aria-hidden className="size-1.5 rounded-full" style={{ background: colour.get(s.id) }} />
                  {s.name}
                  <span className="font-mono text-muted">{size(s.mb)}</span>
                </li>
              ))}
              {rest.length > 0 && (
                <li className="text-muted">
                  {rest.length} more {rest.length === 1 ? "app" : "apps"} <span className="font-mono">{size(rest.reduce((sum, s) => sum + s.mb, 0))}</span>
                </li>
              )}
              <li className="flex items-center gap-1.5 text-muted">
                <span aria-hidden className="size-1.5 rounded-full bg-idle" />
                Free <span className="font-mono">{size(mem.freeMb)}</span>
              </li>
            </ul>
          </div>
        </Tile>

        <Reading title="Temperature" i={at()} value={`${d.tempC}`} unit="°C" tone={hot ? "bad" : "ok"} spark={temps} caption={hot ? "Hot: check the fan" : temps.length > 1 ? `Cool · ${Math.min(...temps)}\u2060–\u2060${Math.max(...temps)}\u00a0°C this hour` : "Cool"} />

        {d.host && (
          <Reading
            title="Processor"
            i={at()}
            value={`${cpu}%`}
            tone={cpu >= 100 ? "warn" : "ok"}
            spark={d.trends.load}
            caption={cpu >= 100 ? "Busy: more work than cores" : `Load ${d.host.load.map((l) => l.toFixed(2)).join("\u00a0·\u00a0")}`}
          />
        )}

        <Reading title="Storage used" i={at()} value={`${d.diskUsedPct}%`} tone={diskTone} caption={d.diskErrors ? `${d.diskErrors} disk errors since the last restart` : `of ${d.diskGb} GB, no disk errors`}>
          <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-raised">
            <div className="h-full rounded-full" style={{ width: `${Math.max(1.5, d.diskUsedPct)}%`, background: LINE[diskTone] }} />
          </div>
        </Reading>

        {net && (
          <Reading title="Network" i={at()} value={rate(net.rxBps).split(" ")[0]} unit={rate(net.rxBps).split(" ")[1]} icon={ArrowDown} label="In" tone="ok" caption="">
            <div className="relative h-7">
              {d.trends.tx && <Spark values={d.trends.tx} range={netRange} color="var(--color-muted)" className="!absolute inset-0" />}
              {d.trends.rx && <Spark values={d.trends.rx} range={netRange} className="!absolute inset-0" />}
            </div>
            <p className="caption mt-auto flex items-center gap-1">
              <ArrowUp size={12} strokeWidth={2} aria-hidden />
              <span className="font-mono">{rate(net.txBps)}</span> out
            </p>
          </Reading>
        )}

        {d.uptimeS !== undefined && <Reading title="Uptime" i={at()} value={uptime(d.uptimeS)} tone="ok" caption={`Since ${when(Math.round(Date.now() / 1000 - d.uptimeS))}`} />}

        <Reading
          title="Last backup"
          i={at()}
          value={backingUp ? "Running" : ago(d.backup.at)}
          valueTitle={when(d.backup.at)}
          tone={d.backup.at && !d.backup.ok && !backingUp ? "bad" : "ok"}
          caption={backingUp ? "In progress" : !d.backup.at ? "No backup yet" : d.backup.ok ? "Completed" : "Finished with errors"}
          extra={
            <button type="button" disabled={backingUp || !!busy} onClick={() => act("backup.run")} className="btn btn-icon -my-1.5 ml-auto" aria-label="Run a backup now" title="Run a backup now">
              {backingUp ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <DatabaseBackup size={14} strokeWidth={1.8} aria-hidden />}
            </button>
          }
        />

        {hi && (
          <Tile
            title="Claude windows"
            i={at()}
            className="w2"
            more={{ href: "/sessions", label: "Schedule" }}
            extra={
              <button type="button" onClick={() => act("claude.hi")} disabled={sending || !!busy} className="btn btn-icon -my-1.5 ml-auto" aria-label="Send hi now" title="Send hi now">
                {sending ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Send size={14} strokeWidth={1.8} aria-hidden />}
              </button>
            }
          >
            <Ticker value={sending ? "Saying hi" : hi.at ? `Daily ${hi.at}` : "Off"} className="value" />
            <p className={`caption mt-auto ${hi.lastAt && !hi.lastOk ? "text-bad" : ""}`} title={hi.lastAt ? when(hi.lastAt) : undefined}>
              {hi.lastAt ? `Last run ${ago(hi.lastAt)}: ${hi.lastText.replace("/", " of ")} accounts said hi` : "Hasn't run yet"}. Starts each account's 5-hour window.
            </p>
          </Tile>
        )}
      </div>

      <section aria-labelledby="apps-title" className="flex flex-col gap-3">
        <div className="flex min-h-8 items-center gap-3">
          <h2 id="apps-title" className="text-[15px] font-semibold">
            Apps
          </h2>
          <span className="caption font-mono">
            {up}/{d.apps.length} running
          </span>
          <Link href="/apps" className="tile-more">
            All apps
            <ChevronRight size={14} strokeWidth={1.8} aria-hidden />
          </Link>
        </div>
        <ul className="app-grid">
          {d.apps.map((a) => (
            <AppTile key={a.id} a={a} color={colour.get(a.id)!} i={at()} open={menu === a.id} onMenu={() => setMenu(menu === a.id ? "" : a.id)} />
          ))}
        </ul>
        {logApp && (
          <section aria-label={`Logs of ${logApp.name}`} className="tile reveal">
            <div className="tile-head">
              <h3 className="tile-title">Last log lines of {logApp.name}</h3>
              <button type="button" onClick={() => showLogs(null)} className="btn btn-icon -my-1.5 ml-auto" aria-label="Close logs">
                <X size={14} aria-hidden />
              </button>
            </div>
            <pre tabIndex={0} className="max-h-72 overflow-auto font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-muted">
              {logs.text}
            </pre>
          </section>
        )}
      </section>

      <div className="cols">
        <Tile title="Claude sessions" i={at()} className="w2" more={{ href: "/sessions", label: "All sessions" }}>
          <ul className="rows">
            {d.sessions.map((s) => (
              <li key={s.name} className="row">
                <Dot tone={s.starting ? "warn" : s.running ? "ok" : "idle"} pulse={s.starting} />
                <span className="min-w-0 flex-1 truncate font-medium" title={s.name}>
                  {s.name}
                </span>
                <span className={`text-xs ${s.starting ? "text-warn" : "text-muted"} ${s.running ? "font-mono" : ""}`}>{s.starting ? "Starting" : s.running ? size(s.memMb) : "Stopped"}</span>
                <span className="slot">
                  {s.running ? <Control action="session.stop" target={s.name} verb="Stop" name={s.name} icon={Square} /> : <Control action="session.start" target={s.name} verb="Start" name={s.name} icon={Play} />}
                </span>
              </li>
            ))}
            {!d.sessions.length && <li className="py-2 text-muted">No sessions are set up on the Pi.</li>}
          </ul>
        </Tile>

        <Tile title="Latest alerts" i={at()} className="w2" more={{ href: "/alerts", label: d.alerts.length > 3 ? `All ${d.alerts.length}` : "Alerts" }}>
          {d.alerts.length ? (
            <ul className="rows">
              {d.alerts.slice(0, 3).map((a) => (
                <li key={`${a.at} ${a.text}`} className="row items-start py-2.5">
                  <span className="flex h-5 w-4 shrink-0 items-center justify-center">{a.attention && <TriangleAlert size={14} strokeWidth={2} className="text-warn" role="img" aria-label="Needs attention" />}</span>
                  <span className={`min-w-0 flex-1 ${a.attention ? "text-warn" : ""}`}>{a.text}</span>
                  <span className="shrink-0 font-mono text-xs leading-5 text-muted" title={when(a.at)}>
                    {ago(a.at)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">No alerts in the last 14 days. Problems also go to Discord.</p>
          )}
        </Tile>

        {groups.length > 0 && (
          <Tile title="Manage" i={at()} className={`t-manage full ${d.services?.length || d.host ? "t2-wide" : ""}`}>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(176px,1fr))] gap-x-6 gap-y-3">
              {groups.map((g) => (
                <div key={g.group} className="flex flex-col">
                  <h3 className="caption pb-1">{g.group}</h3>
                  <ul>
                    {g.items.map((p) => {
                      const Icon = PORTAL_ICONS[p.id];
                      return (
                        <li key={p.id}>
                          <a href={p.url} target="_blank" rel="noreferrer" className="portal">
                            <span aria-hidden className="portal-mark">
                              {Icon ? <Icon size={15} strokeWidth={1.8} /> : <span className="text-xs font-semibold">{p.name[0]}</span>}
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="truncate font-medium">{p.name}</span>
                              <span className="truncate font-mono text-[11px] text-muted">{hostOf(p.url)}</span>
                            </span>
                            <ArrowUpRight size={14} strokeWidth={1.8} className="shrink-0 text-muted" aria-hidden />
                            <span className="sr-only">(opens in a new tab)</span>
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </Tile>
        )}

        {!!d.services?.length && (
          <Tile title="Services" i={at()} className="w2">
            <ul className="rows">
              {d.services.map((s) => (
                <li key={s.name} className="row">
                  {/* file sharing may be off on purpose: only the tunnel, Docker and SSH warn when stopped */}
                  <Dot tone={s.active ? "ok" : CRITICAL[s.name] ? "warn" : "idle"} />
                  <span className="min-w-0 flex-1 truncate">{SERVICES[s.name] ?? s.name}</span>
                  <span className={`text-xs ${!s.active && CRITICAL[s.name] ? "text-warn" : "text-muted"}`}>{s.active ? "Running" : "Stopped"}</span>
                </li>
              ))}
            </ul>
          </Tile>
        )}

        {d.host && (
          <Tile title="This Pi" i={at()} className="w2">
            <dl className="rows">
              {[
                ["Model", d.host.model],
                ["System", d.host.os],
                ["Kernel", d.host.kernel],
                ["Cores", `${d.host.cpus}`],
              ].map(([k, v]) => (
                <div key={k} className="row">
                  <dt className="w-16 shrink-0 text-muted">{k}</dt>
                  <dd className="min-w-0 flex-1 truncate font-mono text-[13px]" title={v}>
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
          </Tile>
        )}
      </div>

      <p className="caption">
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

/** A reading tile: what it is, the figure, an optional line of the last hour, and what that means. */
function Reading({
  title,
  value,
  unit,
  valueTitle,
  tone,
  caption,
  spark,
  extra,
  icon: Icon,
  label,
  i,
  children,
}: {
  title: string;
  value: string;
  unit?: string;
  valueTitle?: string;
  tone: Tone;
  caption: string;
  spark?: number[];
  extra?: React.ReactNode;
  icon?: LucideIcon;
  label?: string;
  i?: number;
  children?: React.ReactNode;
}) {
  return (
    <Tile title={title} i={i} extra={extra}>
      <span className={`flex items-center gap-1.5 ${tone === "ok" ? "" : TONE_TEXT[tone]}`} title={valueTitle}>
        {Icon && <Icon size={16} strokeWidth={2} className="shrink-0 text-muted" aria-label={label} />}
        <span className="value min-w-0 truncate">
          <Ticker value={value} />
          {unit && <span className="unit">{unit}</span>}
        </span>
      </span>
      {spark && <Spark values={spark} color={LINE[tone]} className="h-7" />}
      {children}
      {caption && <p className={`caption mt-auto ${tone === "ok" ? "" : TONE_TEXT[tone]}`}>{caption}</p>}
    </Tile>
  );
}

/** An app as a tile: the whole tile opens the app in a new tab; start, stop, restart and logs sit one step away in the corner. */
function AppTile({ a, color, i, open, onMenu }: { a: App; color: string; i?: number; open: boolean; onMenu: () => void }) {
  const { host, logs, showLogs } = useHomelab();
  // its public address when it has one, else its port on the Pi (over Tailscale)
  const href = a.running ? (a.url ?? (a.port && host ? `http://${host}:${a.port}` : null)) : null;
  const where = a.url ? hostOf(a.url) : a.port ? `port ${a.port}` : a.protected ? "Always on" : "No web page";
  const tone = appTone(a.state);
  const logsOpen = logs?.id === a.id;

  return (
    <li data-slot className={`tile app-tile min-h-[124px] ${href ? "tile-act" : ""} ${i !== undefined ? "arrive" : ""}`} style={i !== undefined ? ({ "--i": i } as React.CSSProperties) : undefined}>
      <div className="-my-1.5 -mr-2 flex items-center gap-2.5">
        <span aria-hidden className="swatch" style={{ background: color }} />
        {href ? (
          <a href={href} target="_blank" rel="noreferrer" className="app-open min-w-0 flex-1 truncate text-[15px] font-medium" title={`Open ${a.name}${a.url ? ` (${hostOf(a.url)})` : ""}`}>
            {a.name}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : (
          <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{a.name}</span>
        )}
        <button type="button" onClick={onMenu} aria-expanded={open} aria-label={open ? `Close actions for ${a.name}` : `Actions for ${a.name}`} title={open ? "Close" : "Logs, restart, stop"} className="btn btn-icon">
          {open ? <X size={14} strokeWidth={1.8} aria-hidden /> : <Ellipsis size={16} strokeWidth={1.8} aria-hidden />}
        </button>
      </div>
      <div className="flex items-center gap-2 text-[13px]">
        <Dot tone={tone} />
        <span className={a.state === "running" ? "" : TONE_TEXT[tone]}>{stateWord(a.state)}</span>
        {a.running && <span className="ml-auto font-mono text-muted">{size(a.memMb)}</span>}
      </div>
      <div className="mt-auto flex min-h-8 items-center justify-end gap-1">
        {open ? (
          <span className="fade-in flex items-center gap-0.5">
            <button type="button" onClick={() => showLogs(logsOpen ? null : a)} aria-label={`Logs of ${a.name}`} aria-pressed={logsOpen} title={`Logs of ${a.name}`} className={`btn btn-icon ${logsOpen ? "!text-accent" : ""}`}>
              <ScrollText size={14} strokeWidth={1.8} aria-hidden />
            </button>
            {a.state === "stopped" && <Control action="app.start" target={a.id} verb="Start" name={a.name} icon={Play} />}
            {a.state !== "stopped" && !a.protected && <Control action="app.restart" target={a.id} verb="Restart" name={a.name} icon={RotateCw} />}
            {a.running && !a.protected && <Control action="app.stop" target={a.id} verb="Stop" name={a.name} icon={Square} />}
          </span>
        ) : a.state === "stopped" ? (
          <span className="mr-auto">
            <Control action="app.start" target={a.id} verb="Start" name={a.name} icon={Play} text />
          </span>
        ) : (
          <>
            <span className="caption min-w-0 flex-1 truncate font-mono" title={a.url ?? undefined}>
              {where}
            </span>
            {href && <ArrowUpRight size={16} strokeWidth={1.8} className="app-arrow shrink-0 text-muted" aria-hidden />}
          </>
        )}
      </div>
    </li>
  );
}
