"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Box, Folder, LayoutGrid, LoaderCircle, LogOut, Server, SquareTerminal, Bot, X, type LucideIcon } from "lucide-react";
import { useHomelab } from "./Data";
import { Dot, headline } from "./ui";

type Item = { label: string; href: string; icon: LucideIcon; badge?: number; warn?: boolean };

/** The app frame: a rail on wide screens, a top bar on narrow ones, and the page beside it. One highlight slides to the page you are on. */
export default function Frame({ children }: { children: ReactNode }) {
  const { data, error, notice, clearNotice, logout } = useHomelab();
  const path = usePathname();
  const list = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [leaving, setLeaving] = useState(false);

  const down = data ? data.apps.filter((a) => a.state !== "running").length : 0;
  const attention = data ? data.alerts.filter((a) => a.attention).length : 0;
  const sessions = data ? data.sessions.filter((s) => s.running).length : 0;
  const items: Item[] = [
    { label: "Overview", href: "/", icon: LayoutGrid },
    { label: "Apps", href: "/apps", icon: Box, badge: down || undefined, warn: true },
    { label: "Sessions", href: "/sessions", icon: Bot, badge: sessions || undefined },
    { label: "Alerts", href: "/alerts", icon: Bell, badge: attention || undefined, warn: true },
    { label: "Terminal", href: "/terminal", icon: SquareTerminal },
    { label: "Files", href: "/files", icon: Folder },
  ];
  const active = items.find((i) => (i.href === "/" ? path === "/" : path.startsWith(i.href)))?.href;

  // Move the highlight under the active link; it slides there because only its position changes.
  useLayoutEffect(() => {
    const place = () => {
      const el = list.current?.querySelector<HTMLElement>('[aria-current="page"]');
      el?.scrollIntoView({ block: "nearest", inline: "nearest" });
      setMark(el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null);
    };
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [active]);

  const status = data ? headline(data, error) : null;

  return (
    <div className="flex h-dvh flex-col lg:flex-row">
      <a href="#main" className="skip">
        Skip to content
      </a>
      <nav aria-label="Main" className="rail flex shrink-0 flex-col gap-2 border-b border-line px-3 pt-2.5 pb-2 lg:w-52 lg:gap-0 lg:border-r lg:border-b-0 lg:px-2.5 lg:py-4">
        <div className="flex items-center gap-2.5 px-1.5 lg:mb-6">
          <Server size={18} strokeWidth={1.7} aria-hidden />
          <span className="text-sm font-semibold">homelab</span>
          {status && (
            <span className="ml-auto flex items-center lg:ml-1" title={status.text}>
              <Dot tone={status.tone} pulse={!!error} />
              <span className="sr-only">{status.text}</span>
            </span>
          )}
        </div>

        <div ref={list} className="nav-list relative -mx-1 flex gap-0.5 overflow-x-auto px-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
          {mark && <span aria-hidden className="nav-mark" style={{ transform: `translate(${mark.x}px, ${mark.y}px)`, width: mark.w, height: mark.h }} />}
          {items.map(({ label, href, icon: Icon, badge, warn }) => (
            <Link key={href} href={href} aria-current={href === active ? "page" : undefined} className="navlink relative z-[1] shrink-0">
              <Icon size={15} strokeWidth={1.8} aria-hidden />
              <span className="nav-label lg:flex-1">{label}</span>
              {badge !== undefined && (
                <span className={`badge ${warn ? "text-warm" : "text-muted"}`}>
                  {badge}
                  <span className="sr-only">{warn ? (href === "/apps" ? " not running" : " need attention") : " running"}</span>
                </span>
              )}
            </Link>
          ))}
        </div>

        <button type="button" onClick={() => (setLeaving(true), logout())} className="navlink mt-auto hidden lg:flex" disabled={leaving}>
          {leaving ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <LogOut size={15} strokeWidth={1.8} aria-hidden />}
          Log out
        </button>
      </nav>

      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col overflow-y-auto outline-none">
        {notice && (
          <div role="alert" className="reveal mx-4 mt-3 flex items-center justify-between gap-3 rounded-lg bg-bad-bg px-3 py-2 text-bad lg:mx-8">
            {notice}
            <button type="button" onClick={clearNotice} aria-label="Dismiss" className="btn btn-icon !text-bad">
              <X size={14} aria-hidden />
            </button>
          </div>
        )}
        {children}
        {!active?.match(/terminal|files/) && (
          <button type="button" onClick={() => (setLeaving(true), logout())} className="navlink mx-auto my-6 lg:hidden" disabled={leaving}>
            <LogOut size={15} strokeWidth={1.8} aria-hidden />
            Log out
          </button>
        )}
      </main>
    </div>
  );
}

/** Shows the page once the first reading is in, and a calm message until then. */
export function Ready({ children }: { children: ReactNode }) {
  const { data, error } = useHomelab();
  if (data) return <>{children}</>;
  return (
    <div className="m-auto flex items-center gap-2 p-6 text-muted" role="status">
      {!error && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
      {error ? `Server down. ${error}. Retrying every 5 seconds.` : "Reading the Pi"}
    </div>
  );
}
