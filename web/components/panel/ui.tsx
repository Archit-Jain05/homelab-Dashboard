"use client";

import Link from "next/link";
import { LoaderCircle, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Snapshot } from "@/lib/homelab";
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

const DOT = { ok: "bg-ok", warn: "bg-warm", bad: "bg-bad", idle: "bg-edge" } as const;
export type Tone = keyof typeof DOT;

/** A small state light. The state is always written beside it; the dot is never the only signal. */
export const Dot = ({ tone, pulse = false }: { tone: Tone; pulse?: boolean }) => (
  <span aria-hidden className={`dot ${DOT[tone]} ${pulse ? "dot-pulse" : ""}`} />
);

/** Section heading with an optional link to the page that has everything. */
export function Section({ title, href, more, children, className = "" }: { title: string; href?: string; more?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`flex min-w-0 flex-col ${className}`}>
      <div className="flex min-h-8 items-center justify-between gap-3 pb-1">
        <h2 className="text-[13px] font-medium text-muted">{title}</h2>
        {href && (
          <Link href={href} className="link-quiet text-xs">
            {more ?? "Open"}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/**
 * An icon button for one action. It spins while working. When it needs a second click, "Confirm stop" appears beside it
 * without moving anything, and screen readers hear "Press again to stop X". Focus stays in the row after the action.
 */
export function Control({ action, target, verb, name, icon: Icon }: { action: string; target: string; verb: string; name: string; icon: LucideIcon }) {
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
        className={`btn btn-icon ${confirming ? "btn-armed" : ""}`}
      >
        {working ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Icon size={14} strokeWidth={1.8} aria-hidden />}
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

/** A thin line of readings, newest on the right. */
export function Spark({ values, color, className = "" }: { values: number[]; color: string; className?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const d = values.map((v, i) => `${i ? "L" : "M"}${((i * 100) / (values.length - 1)).toFixed(2)} ${(22 - ((v - min) / (max - min || 1)) * 18).toFixed(2)}`).join(" ");
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden className={className}>
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** One sentence for the page heading, and whether anything needs attention. */
export function headline(d: Snapshot, error: string) {
  const wrong = d.apps.filter((a) => a.state !== "running");
  const text = error
    ? "Showing the last reading"
    : wrong.length > 2
      ? `${wrong.length} apps are not running`
      : wrong.length
        ? wrong.map((a) => `${a.name} is ${a.state}`).join(", ")
        : "Everything is running";
  return { text, tone: (error || wrong.length ? "warn" : "ok") as Tone };
}

export const appTone = (state: string): Tone => (state === "running" ? "ok" : state === "unhealthy" ? "warn" : "bad");
export const stateWord = (state: string) => state[0].toUpperCase() + state.slice(1);
