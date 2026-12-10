"use client";

// Browser only (the terminal library needs a window), so TerminalView loads this without server rendering.
import { useEffect, useRef, useState } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { reason, shell } from "./Locked";

// keys a phone keyboard does not have
const KEYS = [
  ["Esc", "\x1b"],
  ["Tab", "\t"],
  ["Ctrl+C", "\x03"],
  ["Ctrl+D", "\x04"],
  ["Up", "\x1b[A"],
  ["Down", "\x1b[B"],
  ["Left", "\x1b[D"],
  ["Right", "\x1b[C"],
];

export default function Shell({ onLocked }: { onLocked: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const send = useRef<(text: string) => void>(() => {});
  const [ended, setEnded] = useState("");
  const [round, setRound] = useState(0); // bump to open a new shell

  useEffect(() => {
    const term = new Terminal({ fontSize: 13, cursorBlink: !matchMedia("(prefers-reduced-motion: reduce)").matches, fontFamily: "ui-monospace, Cascadia Mono, Consolas, monospace", theme: { background: "#0b0b0c", foreground: "#f2f2f0", cursor: "#33dbf5", cursorAccent: "#0b0b0c", selectionBackground: "#1d5f6b" } });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box.current!);
    fit.fit();
    const abort = new AbortController();
    let id = "";
    let over = false;

    // keystrokes go one request at a time so they arrive in order; whatever is typed meanwhile is sent together
    let pending = "";
    let sending = false;
    const flush = async () => {
      if (sending || !id || over) return;
      sending = true;
      while (pending && !over) {
        const chunk = pending.slice(0, 8000);
        pending = pending.slice(chunk.length);
        const res = await shell(`term/${id}/input`, { method: "POST", body: new Blob([chunk]) }, onLocked);
        if (!res?.ok) break;
      }
      sending = false;
    };
    send.current = (text) => {
      pending += text;
      flush();
      term.focus();
    };
    term.onData((d) => {
      pending += d;
      flush();
    });
    const size = () => ({ cols: term.cols, rows: term.rows });
    term.onResize(() => id && shell(`term/${id}/size`, { method: "POST", body: JSON.stringify(size()) }, onLocked));
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(box.current!);

    (async () => {
      const made = await shell("term", { method: "POST", body: JSON.stringify(size()) }, onLocked);
      if (!made?.ok) return setEnded(await reason(made));
      id = (await made.json()).id;
      if (abort.signal.aborted) return void shell(`term/${id}`, { method: "DELETE" }, onLocked);
      term.focus();
      flush();
      // ask for output again and again; each request waits on the Pi until there is something to show
      let message = "The shell has ended";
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
        shell("status", {}, onLocked); // if it ended because it locked, show the password form
      }
    })();

    return () => {
      over = true;
      abort.abort();
      if (id) fetch(`/api/shell/term/${id}`, { method: "DELETE", keepalive: true }).catch(() => {});
      observer.disconnect();
      term.dispose();
    };
  }, [onLocked, round]);

  return (
    <>
      {ended && (
        <div role="status" className="reveal flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2">
          {ended}
          <button
            type="button"
            onClick={() => {
              setEnded("");
              setRound((n) => n + 1);
            }}
            className="btn"
          >
            Open a new shell
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 p-2">
        <div key={round} ref={box} className="h-full overflow-hidden" />
      </div>
      <div className="flex gap-1.5 overflow-x-auto border-t border-line bg-ground p-2">
        {KEYS.map(([label, code]) => (
          <button key={label} type="button" onClick={() => send.current(code)} className="btn shrink-0 font-mono text-xs">
            {label}
          </button>
        ))}
        <span className="ml-auto hidden self-center pl-3 text-xs whitespace-nowrap text-muted md:block">Leaving this page ends the shell. Use tmux for long jobs.</span>
      </div>
    </>
  );
}
