"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Bot, Box, ChevronRight, Folder, LayoutGrid, Maximize, Minimize, PanelLeftClose, Server, SquareTerminal, X, type LucideIcon } from "lucide-react";
import { claude } from "@/lib/homelab";
import { useHomelab } from "./Data";
import { NoticeBell, NoticeDrawer, useNotices } from "./Notifications";
import { AccountButton, AccountDrawer, useAccount } from "./Account";
import { Dot } from "./ui";

type Item = { label: string; href: string; icon: LucideIcon; badge?: number; warn?: boolean };

/**
 * The app frame. The same nav is a tab bar at the bottom on portrait phones, a slim rail of icons on tablets, landscape
 * phones and short windows, and a rail with names on wide ones (globals.css, "The frame"). One highlight slides to the page you are on.
 */
export default function Frame({ children }: { children: ReactNode }) {
  const { data, error, notice, clearNotice } = useHomelab();
  const path = usePathname();
  const list = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const notes = useNotices();
  const account = useAccount();
  const [full, setFull] = useFullscreen();
  const [side, setSide] = useState(true); // fullscreen's sidebar; remembered on this device
  useEffect(() => setSide(localStorage.getItem("hd-side") !== "0"), []);
  const showSide = (on: boolean) => {
    setSide(on);
    localStorage.setItem("hd-side", on ? "1" : "0");
  };

  const down = data ? data.apps.filter((a) => a.state !== "running").length : 0;
  const attention = data ? data.alerts.filter((a) => a.attention).length : 0;
  const sessions = data ? claude(data).count : 0;
  const items: Item[] = [
    { label: "Overview", href: "/", icon: LayoutGrid },
    { label: "Apps", href: "/apps", icon: Box, badge: down || undefined, warn: true },
    { label: "Sessions", href: "/sessions", icon: Bot, badge: sessions || undefined },
    { label: "Alerts", href: "/alerts", icon: Bell, badge: attention || undefined, warn: true },
    { label: "Terminal", href: "/terminal", icon: SquareTerminal },
    { label: "Files", href: "/files", icon: Folder },
  ];
  const active = items.find((i) => (i.href === "/" ? path === "/" : path.startsWith(i.href)))?.href;
  const title = path.startsWith("/sessions") ? "Claude sessions" : path.startsWith("/widgets") ? "Widgets" : (items.find((i) => i.href === active)?.label ?? "Overview");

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
  }, [active, full, side]);

  // Only whether the readings are live. What is wrong on the Pi has its own places: the bell and the nav's counts.
  const light = data && (
    <span className="flex items-center gap-2 text-xs text-muted" title={error || "A fresh reading every 5 seconds"}>
      <Dot tone={error ? "bad" : "ok"} pulse={!!error} />
      <span className="light-word">{error ? "Offline" : "Live"}</span>
    </span>
  );

  const fullButton = (
    <button type="button" onClick={() => setFull(true)} className="btn btn-icon !border-transparent !bg-transparent" aria-label="Fullscreen" title="Fullscreen">
      <Maximize size={18} strokeWidth={1.8} aria-hidden />
    </button>
  );

  return (
    <div className="frame" data-full={full || undefined} data-side={full && !side ? "hidden" : undefined}>
      <a href="#main" className="skip">
        Skip to content
      </a>

      <header className="topbar">
        <Server size={18} strokeWidth={1.7} className="text-accent" aria-hidden />
        <h1 className="min-w-0 flex-1 truncate text-[17px] font-semibold">{path === "/" ? "homelab" : title}</h1>
        {light}
        {fullButton}
        <NoticeBell n={notes} />
        <AccountButton a={account} />
      </header>

      <nav aria-label="Main" className="rail">
        <div className="rail-brand">
          <Server size={18} strokeWidth={1.7} className="text-accent" aria-hidden />
          <span className="rail-brand-name font-semibold">homelab</span>
          <span className="ml-auto">{light}</span>
        </div>
        {full && (
          <div className="rail-tools">
            <button type="button" onClick={() => showSide(false)} className="btn btn-icon" aria-label="Hide the sidebar" title="Hide the sidebar">
              <PanelLeftClose size={18} strokeWidth={1.8} aria-hidden />
            </button>
            <button type="button" onClick={() => setFull(false)} className="btn btn-icon" aria-label="Leave fullscreen" title="Leave fullscreen">
              <Minimize size={18} strokeWidth={1.8} aria-hidden />
            </button>
          </div>
        )}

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
      </nav>

      <main id="main" tabIndex={-1} className="main ground">
        {/* tablets and wider (phones held upright have all of this in the top bar) */}
        <div className="mainbar">
          <h1 className="page-title min-w-0 flex-1 truncate">{title}</h1>
          {fullButton}
          <NoticeBell n={notes} />
          <AccountButton a={account} />
        </div>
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
      {full && !side && (
        <button type="button" onClick={() => showSide(true)} className="side-handle" aria-label="Show the sidebar" title="Show the sidebar">
          <ChevronRight size={16} strokeWidth={1.8} aria-hidden />
        </button>
      )}
      <NoticeDrawer n={notes} />
      <AccountDrawer a={account} />
    </div>
  );
}

/** Fullscreen: the browser's own bars and the dashboard's go away. Where a browser can't (iPhones), ours still do. */
function useFullscreen(): [boolean, (on: boolean) => void] {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const left = () => document.fullscreenElement || setFull(false); // Esc, F11 or the system
    document.addEventListener("fullscreenchange", left);
    return () => document.removeEventListener("fullscreenchange", left);
  }, []);
  return [
    full,
    (on) => {
      setFull(on);
      if (!on) return void (document.fullscreenElement && document.exitFullscreen().catch(() => {}));
      // Esc belongs to the terminal (vim): where the browser allows it, holding Esc leaves instead of pressing it
      const keys = (navigator as Navigator & { keyboard?: { lock?: (keys: string[]) => Promise<void> } }).keyboard;
      document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).then(() => keys?.lock?.(["Escape"])).catch(() => {});
    },
  ];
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
