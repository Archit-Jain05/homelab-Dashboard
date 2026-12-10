"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Bot, Box, Folder, LayoutGrid, LoaderCircle, LogOut, Server, SquareTerminal, X, type LucideIcon } from "lucide-react";
import { useHomelab } from "./Data";
import { NoticeBell, NoticeDrawer, useNotices } from "./Notifications";
import { Dot, headline } from "./ui";

type Item = { label: string; href: string; icon: LucideIcon; badge?: number; warn?: boolean };

/**
 * The app frame. The same nav is a tab bar at the bottom on portrait phones, a slim rail of icons on tablets, landscape
 * phones and short windows, and a rail with names on wide ones (globals.css, "The frame"). One highlight slides to the page you are on.
 */
export default function Frame({ children }: { children: ReactNode }) {
  const { data, error, notice, clearNotice, logout } = useHomelab();
  const path = usePathname();
  const list = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const notes = useNotices();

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

  // Move the highlight under the active link; it slides there because only its position changes. Rotating a phone
  // switches between the tab bar and the rail, which fires resize, so the highlight follows.
  useLayoutEffect(() => {
    const place = () => {
      const el = list.current?.querySelector<HTMLElement>('[aria-current="page"]');
      setMark(el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null);
    };
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [active]);

  const status = data ? headline(data, error) : null;
  const out = () => (setLeaving(true), logout());
  const light = status && (
    <span className="flex items-center" title={status.text}>
      <Dot tone={status.tone} pulse={!!error} />
      <span className="sr-only">{status.text}</span>
    </span>
  );

  return (
    <div className="frame">
      <a href="#main" className="skip">
        Skip to content
      </a>

      <header className="topbar">
        <Server size={18} strokeWidth={1.7} className="text-accent" aria-hidden />
        <span className="font-semibold">homelab</span>
        {light}
        <span className="ml-auto" />
        <NoticeBell n={notes} />
        <button type="button" onClick={out} disabled={leaving} className="btn btn-icon" aria-label="Log out" title="Log out">
          {leaving ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <LogOut size={16} strokeWidth={1.8} aria-hidden />}
        </button>
      </header>

      <nav aria-label="Main" className="rail">
        <div className="rail-brand">
          <Server size={18} strokeWidth={1.7} className="text-accent" aria-hidden />
          <span className="rail-brand-name font-semibold">homelab</span>
          <span className="ml-auto">{light}</span>
        </div>

        <div ref={list} className="nav-list">
          {mark && <span aria-hidden className="nav-mark" style={{ transform: `translate(${mark.x}px, ${mark.y}px)`, width: mark.w, height: mark.h }} />}
          {items.map(({ label, href, icon: Icon, badge, warn }) => (
            <Link key={href} href={href} title={label} aria-current={href === active ? "page" : undefined} className="navlink">
              <Icon size={18} strokeWidth={1.8} aria-hidden />
              <span className="nav-label">{label}</span>
              {badge !== undefined && (
                <span className={`nav-badge ${warn ? "text-warn" : "text-muted"}`}>
                  {badge}
                  <span className="sr-only">{warn ? (href === "/apps" ? " not running" : " need attention") : " running"}</span>
                </span>
              )}
            </Link>
          ))}
        </div>

        <NoticeBell n={notes} className="navlink rail-logout rail-bell relative" label />
        <button type="button" onClick={out} className="navlink rail-logout" disabled={leaving} title="Log out">
          {leaving ? <LoaderCircle size={18} className="animate-spin" aria-hidden /> : <LogOut size={18} strokeWidth={1.8} aria-hidden />}
          <span className="nav-label">Log out</span>
        </button>
      </nav>

      <main id="main" tabIndex={-1} className="main ground">
        {notice && (
          <div role="alert" className="reveal mx-4 mt-3 flex items-center justify-between gap-3 rounded-2xl border border-bad/30 bg-bad/10 px-4 py-2 text-bad sm:mx-6">
            {notice}
            <button type="button" onClick={clearNotice} aria-label="Dismiss" className="btn btn-icon !text-bad">
              <X size={14} aria-hidden />
            </button>
          </div>
        )}
        {children}
      </main>
      <NoticeDrawer n={notes} />
    </div>
  );
}

/** Shows the page once the first reading is in; until then a quiet outline of tiles, or why there is nothing. */
export function Ready({ children }: { children: ReactNode }) {
  const { data, error } = useHomelab();
  if (data) return <>{children}</>;
  if (error)
    return (
      <div className="m-auto flex max-w-sm flex-col items-center gap-2 p-6 text-center" role="status">
        <span className="flex items-center gap-2 font-medium">
          <Dot tone="warn" pulse /> Server down
        </span>
        <p className="text-muted">{error}. Retrying every 5 seconds.</p>
      </div>
    );
  return (
    <div className="page" role="status" aria-label="Reading the Pi">
      <div className="h-8 w-64 max-w-full rounded-full bg-surface skeleton" />
      <div className="cols">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className={`tile skeleton min-h-32 ${i === 0 ? "w2 t2" : ""}`} />
        ))}
      </div>
    </div>
  );
}
