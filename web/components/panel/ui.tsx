"use client";

import Link from "next/link";
import { ChevronRight, LoaderCircle, type LucideIcon } from "lucide-react";
import { useId, type CSSProperties, type ReactNode } from "react";
import type { Snapshot } from "@/lib/homelab";
import { problems, sentence } from "@/lib/format";
import { useHomelab } from "./Data";

/** A value that rolls in when it changes, so a fresh reading is noticeable without shouting. */
export function Ticker({ value, className = "" }: { value: string; className?: string }) {
  return (
    <span className={`ticker ${className}`}>
      <span key={value} className="ticker-in">
        {value}
      </span>
    </span>
  );
}

const DOT = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", idle: "bg-idle" } as const;
export type Tone = keyof typeof DOT;
export const TONE_TEXT: Record<Tone, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad", idle: "text-muted" };

/** A small state light. The state is always written beside it; the dot is never the only signal. */
export const Dot = ({ tone, pulse = false }: { tone: Tone; pulse?: boolean }) => <span aria-hidden className={`dot ${DOT[tone]} ${pulse ? "dot-pulse" : ""}`} />;

/** One bento tile: a muted title, an optional link to the page with everything, then its content. */
export function Tile({ title, more, extra, className = "", i, children }: { title: string; more?: { href: string; label: string }; extra?: ReactNode; className?: string; i?: number; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={`tile ${i !== undefined ? "arrive" : ""} ${className}`} style={i !== undefined ? ({ "--i": i } as CSSProperties) : undefined}>
      <div className="tile-head">
        <h2 id={id} className="tile-title">
          {title}
        </h2>
        {extra}
        {more && (
          <Link href={more.href} className="tile-more">
            {more.label}
            <ChevronRight size={14} strokeWidth={1.8} aria-hidden />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/**
 * An action button. It spins while working. When it needs a second click, "Confirm stop" appears beside it without
 * moving anything, and screen readers hear "Press again to stop X". Focus stays in the row (or tile) after the action.
 */
export function Control({ action, target, verb, name, icon: Icon, text = false }: { action: string; target: string; verb: string; name: string; icon: LucideIcon; text?: boolean }) {
  const { busy, armed, act } = useHomelab();
  const key = `${action} ${target}`;
  const working = busy === key;
  const confirming = armed === key;
  const word = verb.toLowerCase();

  async function press(e: React.MouseEvent<HTMLButtonElement>) {
    if (busy) return;
    const row = e.currentTarget.closest("li, [data-slot]");
    await act(action, target);
    // The pressed button may be replaced (Stop becomes Start): put focus back in the same row.
    requestAnimationFrame(() => {
      const now = document.activeElement; // lost focus falls back to the page or main, an ancestor of the row
      if (row && (!now || now.contains(row))) (row.querySelector<HTMLElement>("button[data-armed]:not(:disabled)") ?? row.querySelector<HTMLElement>("button:not(:disabled)"))?.focus();
    });
  }

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        disabled={!!busy && !working}
        aria-busy={working}
        data-armed={confirming}
        aria-label={confirming ? `Confirm ${word} ${name}` : `${verb} ${name}`}
        title={`${verb} ${name}`}
        onClick={press}
        className={`btn ${text ? "" : "btn-icon"} ${confirming ? "btn-armed" : ""}`}
      >
        {working ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Icon size={14} strokeWidth={1.8} aria-hidden />}
        {text && verb}
        {confirming && (
          <span aria-hidden className="confirm-tip reveal">
            Confirm {word}
          </span>
        )}
      </button>
      <span aria-live="polite" className="sr-only">
        {confirming ? `Press again to ${word} ${name}` : ""}
      </span>
    </span>
  );
}

/**
 * A line of readings, newest on the right, ending in a dot. Given `beat`, the dot sends out one ring per fresh reading.
 * `area` fills under the line and adds a soft glow (the hero chart); `draw` draws it in from the left once.
 * Absolutely placed (`!absolute`), two lines with one `range` overlay as a pair.
 */
export function Spark({ values, color = "var(--color-accent)", area = false, draw = false, beat, range, className = "", height = 24 }: { values: number[]; color?: string; area?: boolean; draw?: boolean; beat?: number; range?: [number, number]; className?: string; height?: number }) {
  const id = useId();
  if (values.length < 2) return null;
  const [min, max] = range ?? [Math.min(...values), Math.max(...values)]; // a shared range lets two lines be compared
  const pad = 3;
  const y = (v: number) => (max === min ? height / 2 : height - pad - ((v - min) / (max - min)) * (height - pad * 2));
  const pts = values.map((v, i) => [(i * 100) / (values.length - 1), y(v)] as const);
  const line = pts.map(([x, py], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${py.toFixed(2)}`).join(" ");
  const end = pts[pts.length - 1];
  return (
    <div aria-hidden className={`relative ${className}`} style={{ color }}>
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className={`absolute inset-0 h-full w-full overflow-visible ${draw ? "draw" : ""}`}>
        {area && (
          <>
            <defs>
              <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="currentColor" stopOpacity="0.22" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0.04" />
              </linearGradient>
            </defs>
            <path d={`${line} L100 ${height} L0 ${height} Z`} fill={`url(#${id})`} />
            <path d={line} fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth={7} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </>
        )}
        <path d={line} fill="none" stroke="currentColor" strokeWidth={area ? 2 : 1.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className={`spark-end ${draw ? "fade-in" : ""}`} style={{ left: "100%", top: `${(end[1] / height) * 100}%` }}>
        {beat !== undefined && beat > 0 && <span key={beat} className="beat" />}
      </span>
    </div>
  );
}

/** One sentence for the page heading, what is wrong, and the state's tone. */
export function headline(d: Snapshot, error: string) {
  const list = problems(d);
  return { text: error ? "Showing the last reading" : sentence(list), list, tone: (error || list.length ? "warn" : "ok") as Tone };
}

export const appTone = (state: string): Tone => (state === "running" ? "ok" : state === "unhealthy" ? "warn" : "bad");
export const stateWord = (state: string) => state[0].toUpperCase() + state.slice(1);
