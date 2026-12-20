"use client";

import Link from "next/link";
import { Bell, Check, CheckCheck, CircleDot, LoaderCircle, Play, TriangleAlert, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ago, when } from "@/lib/homelab";
import { keepRead, notices, unread, type Notice } from "@/lib/notices";
import { useHomelab } from "./Data";

const KEY = "homelab.read"; // read marks stay in this browser (ponytail: per device; move to the Pi to share them with the phone)

/** The notification state shared by the bells (top bar, rail) and the one drawer. */
export function useNotices() {
  const { data } = useHomelab();
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState<string[]>([]);
  const from = useRef<HTMLElement | null>(null); // the bell that opened the drawer gets focus back when it closes
  const list = useMemo(() => (data ? notices(data) : []), [data]);

  useEffect(() => {
    try {
      setRead(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
    } catch {}
  }, []);
  const save = (r: string[]) => {
    setRead(r);
    try {
      localStorage.setItem(KEY, JSON.stringify(r));
    } catch {}
  };
  // Drop marks for things that went away, so a problem that comes back shows as new.
  useEffect(() => {
    if (!data) return;
    setRead((r) => {
      const k = keepRead(r, list);
      if (k.length === r.length) return r;
      try {
        localStorage.setItem(KEY, JSON.stringify(k));
      } catch {}
      return k;
    });
  }, [data, list]);

  return {
    open,
    setOpen,
    from,
    list,
    read,
    count: unread(list, read),
    toggle: (id: string) => save(read.includes(id) ? read.filter((x) => x !== id) : [...read, id]),
    readAll: () => save(list.map((n) => n.id)),
  };
}
type Notices = ReturnType<typeof useNotices>;

/** The bell: opens the drawer and counts what's unread. */
export function NoticeBell({ n, className = "btn btn-icon relative", label = false }: { n: Notices; className?: string; label?: boolean }) {
  return (
    <button type="button" onClick={(e) => ((n.from.current = e.currentTarget), n.setOpen(true))} className={className} aria-haspopup="dialog" aria-expanded={n.open} title="Notifications">
      <Bell size={18} strokeWidth={1.8} aria-hidden />
      {label && <span className="nav-label">Notifications</span>}
      <span className="sr-only">{`${label ? "" : "Notifications"}, ${n.count ? `${n.count} unread` : "none unread"}`}</span>
      {n.count > 0 && (
        // in the rail it's a nav badge like the others; on the top bar's icon button, a small cyan count on the bell
        <span key={n.count} aria-hidden className={label ? "nav-badge text-accent bell-pop" : "bell-badge bell-pop"}>
          {n.count > 9 ? "9+" : n.count}
        </span>
      )}
    </button>
  );
}

/** A panel that slides in from the right over a scrim (notifications, account). Escape, the scrim or the close button
 *  shut it; focus goes to its close button and back to the button that opened it. */
export function Sheet({ open, onClose, from, title, id, extra, actions, children, foot }: { open: boolean; onClose: () => void; from: React.RefObject<HTMLElement | null>; title: string; id: string; extra?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; foot?: React.ReactNode }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>("[data-first]")?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", key);
    return () => {
      removeEventListener("keydown", key);
      from.current?.focus();
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div aria-hidden className={`drawer-scrim ${open ? "is-open" : ""}`} onClick={onClose} />
      <aside ref={panel} role="dialog" aria-modal="true" aria-labelledby={id} className={`drawer ${open ? "is-open" : ""}`} inert={!open}>
        <header className="drawer-head">
          <h2 id={id} className="font-semibold">
            {title}
          </h2>
          {extra}
          <span className="ml-auto flex gap-1">
            {actions}
            <button type="button" data-first onClick={onClose} className="btn btn-icon" aria-label={`Close ${title.toLowerCase()}`} title="Close">
              <X size={16} strokeWidth={1.8} aria-hidden />
            </button>
          </span>
        </header>
        {children}
        {foot && <footer className="drawer-foot">{foot}</footer>}
      </aside>
    </>
  );
}

/** The drawer with everything the Pi wants you to see, each markable read or unread. */
export function NoticeDrawer({ n }: { n: Notices }) {
  const { busy, act } = useHomelab();
  const close = () => n.setOpen(false);
  return (
    <Sheet
      open={n.open}
      onClose={close}
      from={n.from}
      title="Notifications"
      id="notices-title"
      extra={<span className="text-xs text-muted">{n.count ? `${n.count} unread` : "All read"}</span>}
      actions={
        <button type="button" onClick={n.readAll} disabled={!n.count} className="btn btn-icon" aria-label="Mark all as read" title="Mark all as read">
          <CheckCheck size={16} strokeWidth={1.8} aria-hidden />
        </button>
      }
      foot={
        <Link href="/alerts" onClick={close} className="tile-more !ml-0">
          All alerts from the last 14 days
        </Link>
      }
    >
      {n.list.length ? (
        <ul className="drawer-list">
          {n.list.map((item) => (
            <NoticeRow key={item.id} item={item} read={n.read.includes(item.id)} toggle={() => n.toggle(item.id)} busy={busy} act={act} />
          ))}
        </ul>
      ) : (
        <p className="drawer-empty text-muted">Nothing to see. Alerts from the Pi and anything that stops will show up here.</p>
      )}
    </Sheet>
  );
}

function NoticeRow({ item, read, toggle, busy, act }: { item: Notice; read: boolean; toggle: () => void; busy: string; act: (a: string, t?: string) => Promise<void> }) {
  const tone = item.tone === "bad" ? "text-bad" : item.tone === "warn" ? "text-warn" : "text-ink";
  return (
    <li className={`notice ${read ? "is-read" : ""}`}>
      <span aria-hidden className="notice-dot" />
      <div className="min-w-0 flex-1">
        <p className={`notice-text flex items-start gap-1.5 ${read ? "" : tone}`}>
          {item.tone !== "info" && <TriangleAlert size={14} strokeWidth={2} className="mt-[3px] shrink-0" role="img" aria-label={item.now ? "Problem now" : "Needs attention"} />}
          <span>{item.text}</span>
        </p>
        {item.detail && <p className="mt-0.5 text-xs text-muted">{item.detail}</p>}
        <p className="mt-0.5 text-xs text-muted">
          {item.now ? "Now" : <span title={item.at ? when(item.at) : undefined}>{ago(item.at)}</span>}
          {!read && <span className="sr-only">, unread</span>}
        </p>
        {item.start && (
          <button type="button" disabled={!!busy} onClick={() => act("app.start", item.start)} className="btn mt-2">
            {busy === `app.start ${item.start}` ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Play size={14} strokeWidth={1.8} aria-hidden />}
            Start
          </button>
        )}
      </div>
      <button type="button" onClick={toggle} className="btn btn-icon shrink-0" aria-label={`${read ? "Mark as unread" : "Mark as read"}: ${item.text}`} title={read ? "Mark as unread" : "Mark as read"}>
        {read ? <CircleDot size={16} strokeWidth={1.8} aria-hidden /> : <Check size={16} strokeWidth={1.8} aria-hidden />}
      </button>
    </li>
  );
}
