"use client";

// Browser only (the terminal library needs a window), so TerminalView loads this without server rendering.
// Each tab is a tmux session on the Pi (pi/userd.py): leaving the page, switching tabs or locking only detaches, and
// the shell and whatever runs in it (Claude Code, a build) go on. The phone app shows the same tabs.
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { reason, shell } from "./Locked";

type Tab = { name: string; command: string; where: string; attached: boolean };

const SAVED = "homelab.tab"; // the tab this browser showed last

// keys a phone keyboard does not have; the scroll keys send mouse-wheel turns, which tmux and Claude Code scroll on
const KEYS: [string, string | ((t: Terminal) => string)][] = [
  ["Esc", "\x1b"],
  ["Tab", "\t"],
  ["Ctrl+C", "\x03"],
  ["Ctrl+D", "\x04"],
  ["Up", "\x1b[A"],
  ["Down", "\x1b[B"],
  ["Left", "\x1b[D"],
  ["Right", "\x1b[C"],
  ["Scroll up", (t) => `\x1b[<64;${Math.ceil(t.cols / 2)};${Math.ceil(t.rows / 2)}M`.repeat(3)],
  ["Scroll down", (t) => `\x1b[<65;${Math.ceil(t.cols / 2)};${Math.ceil(t.rows / 2)}M`.repeat(3)],
];

/** What a tab shows in its label: the program running in it, unless that's just the shell. */
const label = (t: Tab) => (t.command && !["bash", "sh", "zsh", "tmux"].includes(t.command) ? `${t.name} · ${t.command}` : `${t.name} · ${t.where}`);

export default function Shell({ onLocked }: { onLocked: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const send = useRef<(text: string | ((t: Terminal) => string)) => void>(() => {});
  const [tabs, setTabs] = useState<Tab[] | null>(null);
  const [want, setWant] = useState<{ tab: string; n: number } | null>(null); // the tab to show
  const [shown, setShown] = useState<string | null>(null); // the tab really shown
  const [ended, setEnded] = useState("");
  const [closing, setClosing] = useState(""); // a tab whose x was pressed once

  const refresh = useCallback(async () => {
    const res = await shell("term", {}, onLocked);
    const list: Tab[] | null = res?.ok ? (await res.json()).tabs : null;
    if (list) setTabs(list);
    return list;
  }, [onLocked]);

  const show = (tab: string) => setWant((w) => ({ tab, n: (w?.n ?? 0) + 1 }));
  // A new tab is made here, outside the effect that shows one, so it is made once however often that effect runs.
  const fresh = useCallback(async () => {
    const res = await shell("term/tab", { method: "POST", body: "{}" }, onLocked);
    if (!res?.ok) return setEnded(await reason(res));
    show((await res.json()).tab);
    refresh();
  }, [onLocked, refresh]);
  const started = useRef(false);

  // first: the tabs already open and the one this browser showed last, or a new tab
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    refresh().then((list) => {
      const saved = localStorage.getItem(SAVED);
      const pick = list?.find((t) => t.name === saved) ?? list?.[0];
      if (pick) show(pick.name);
      else if (list) fresh();
    });
  }, [refresh, fresh]);
  useEffect(() => {
    const timer = setInterval(refresh, 10_000); // what runs in each tab, for the labels
    return () => clearInterval(timer);
  }, [refresh]);

  // a pressed x lapses after four seconds
  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => setClosing(""), 4000);
    return () => clearTimeout(t);
  }, [closing]);

  useEffect(() => {
    if (!want) return;
    setEnded("");
    const term = new Terminal({ fontSize: 13, scrollback: 5000, cursorBlink: !matchMedia("(prefers-reduced-motion: reduce)").matches, fontFamily: "ui-monospace, Cascadia Mono, Consolas, monospace", theme: { background: "#0b0b0c", foreground: "#f2f2f0", cursor: "#33dbf5", cursorAccent: "#0b0b0c", selectionBackground: "#1d5f6b" } });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box.current!);
    fit.fit();
    const abort = new AbortController();
    let id = "";
    let over = false;

    // input goes one request at a time so it arrives in order; whatever comes meanwhile is sent together. Bytes, not
    // text: mouse reports in the older encodings are raw bytes (onBinary), and a wheel turn must reach the program.
    let pending = new Uint8Array(0);
    let sending = false;
    const add = (bytes: Uint8Array) => {
      const next = new Uint8Array(pending.length + bytes.length);
      next.set(pending);
      next.set(bytes, pending.length);
      pending = next;
      flush();
    };
    const flush = async () => {
      if (sending || !id || over) return;
      sending = true;
      while (pending.length && !over) {
        const chunk = pending.slice(0, 8000);
        pending = pending.slice(chunk.length);
        const res = await shell(`term/${id}/input`, { method: "POST", body: new Blob([chunk]) }, onLocked);
        if (!res?.ok) break;
      }
      sending = false;
    };
    const encoder = new TextEncoder();
    send.current = (key) => {
      add(encoder.encode(typeof key === "string" ? key : key(term)));
      term.focus();
    };
    term.onData((d) => add(encoder.encode(d)));
    term.onBinary((d) => add(Uint8Array.from(d, (ch) => ch.charCodeAt(0) & 0xff)));
    const size = () => ({ cols: term.cols, rows: term.rows });
    term.onResize(() => id && shell(`term/${id}/size`, { method: "POST", body: JSON.stringify(size()) }, onLocked));
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(box.current!);

    (async () => {
      const made = await shell("term", { method: "POST", body: JSON.stringify({ ...size(), tab: want.tab }) }, onLocked);
      if (!made?.ok) return setEnded(await reason(made));
      const opened = await made.json();
      id = opened.id;
      if (abort.signal.aborted) return void shell(`term/${id}`, { method: "DELETE" }, onLocked);
      if (opened.tab) {
        setShown(opened.tab);
        localStorage.setItem(SAVED, opened.tab);
        refresh();
      }
      term.focus();
      flush();
      // ask for output again and again; each request waits on the Pi until there is something to show
      let message = "This tab's shell has ended.";
      for (let misses = 0; !abort.signal.aborted; ) {
        const res = await shell(`term/${id}/output`, { signal: abort.signal }, onLocked);
        const bytes = res?.ok ? await res.arrayBuffer().catch(() => null) : null;
        if (bytes) {
          misses = 0;
          if (bytes.byteLength) term.write(new Uint8Array(bytes));
        } else if ((res && !res.ok && res.status !== 502 && res.status !== 409) || ++misses > 5) {
          if (res?.status !== 410) message = await reason(res);
          break;
        } else await new Promise((r) => setTimeout(r, 1000)); // a short network gap is not the end of the shell
      }
      over = true;
      if (!abort.signal.aborted) {
        setEnded(message);
        refresh();
        shell("status", {}, onLocked); // if it ended because it locked, show the password form
      }
    })();

    return () => {
      over = true;
      abort.abort();
      // detach only: the tab's shell keeps running on the Pi
      if (id) fetch(`/api/shell/term/${id}`, { method: "DELETE", keepalive: true }).catch(() => {});
      observer.disconnect();
      term.dispose();
    };
  }, [onLocked, want, refresh]);

  async function close(name: string) {
    if (closing !== name) return setClosing(name);
    setClosing("");
    await shell(`term/tab/${name}`, { method: "DELETE" }, onLocked);
    const list = await refresh();
    if (name !== shown) return;
    const next = list?.find((t) => t.name !== name)?.name;
    if (next) show(next);
    else fresh();
  }

  return (
    <>
      <div role="tablist" aria-label="Terminal tabs" className="flex items-center gap-1 overflow-x-auto border-b border-line px-2 py-1.5 [scrollbar-width:none]">
        {(tabs ?? []).map((t) => {
          const on = t.name === shown;
          return (
            <span key={t.name} className={`flex shrink-0 items-center rounded-full border ${on ? "border-edge bg-raised text-ink" : "border-transparent text-muted"}`}>
              <button type="button" role="tab" aria-selected={on} onClick={() => !on && show(t.name)} className="max-w-56 truncate py-1 pr-1 pl-3 font-mono text-xs">
                {label(t)}
              </button>
              <button
                type="button"
                onClick={() => close(t.name)}
                aria-label={closing === t.name ? `Press again to close tab ${t.name} and end its shell` : `Close tab ${t.name}`}
                title={closing === t.name ? "Press again: this ends its shell" : "Close this tab"}
                className={`btn btn-icon !h-7 !min-h-7 !w-7 !min-w-7 ${closing === t.name ? "!text-warn" : ""}`}
              >
                <X size={13} strokeWidth={1.8} aria-hidden />
              </button>
            </span>
          );
        })}
        <button type="button" onClick={fresh} className="btn btn-icon shrink-0" aria-label="New tab" title="New tab">
          <Plus size={15} strokeWidth={1.8} aria-hidden />
        </button>
        {closing && <span className="shrink-0 pl-2 text-xs text-warn">Press × again to close it. Its shell ends.</span>}
      </div>
      {ended && (
        <div role="status" className="reveal flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2">
          {ended}
          <button type="button" onClick={fresh} className="btn">
            Open a new tab
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 p-2">
        <div key={want ? `${want.tab}-${want.n}` : "none"} ref={box} className="h-full overflow-hidden" />
      </div>
      <div className="flex gap-1.5 overflow-x-auto border-t border-line bg-ground p-2 [scrollbar-width:none]">
        {KEYS.map(([label, code]) => (
          <button key={label} type="button" onClick={() => send.current(code)} className="btn shrink-0 font-mono text-xs">
            {label}
          </button>
        ))}
        <span className="ml-auto hidden self-center pl-3 text-xs whitespace-nowrap text-muted lg:block">Tabs keep running when you leave. Close one with its ×.</span>
      </div>
    </>
  );
}
