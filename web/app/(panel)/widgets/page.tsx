"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, LoaderCircle } from "lucide-react";

const PLACES = [
  { name: "Rainmeter (Pulse)", how: "Paste the key into Pulse's Homelab card: right-click it, Edit settings, then HomelabKey." },
  { name: "LiveWall lock screen", how: "LiveWall Settings, Widgets, Homelab: paste the key and the server address." },
  { name: "Android home screen", how: "The phone app makes its own key when you add the Homelab widget. Nothing to paste." },
];

/** Makes a read-only key for the widgets. It can only read the summary; it cannot start, stop or open anything. */
export default function WidgetsPage() {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  async function create() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/widget/key", { method: "POST" }).catch(() => null);
    if (res?.status === 401) return location.assign("/login");
    const body = await res?.json().catch(() => null);
    if (res?.ok) setKey(body.key);
    else setError(body?.error ?? "Could not make a key. Try again.");
    setBusy(false);
  }

  async function copy() {
    await navigator.clipboard.writeText(key).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className="page max-w-[760px]">
      <header>
        <h1 className="page-title">Widgets</h1>
        <p className="mt-1 text-muted">
          Show the Pi's status on your desktop and phone. Widgets use a read-only key: it shows the summary and cannot start, stop or open anything. It lasts a year; changing the dashboard
          password ends every key.
        </p>
      </header>

      <section aria-label="Widget key" className="flex flex-col gap-3">
        {!key ? (
          <button type="button" onClick={create} disabled={busy} className="btn btn-solid self-start">
            {busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <KeyRound size={14} strokeWidth={2} aria-hidden />}
            {busy ? "Making a key" : "Make a widget key"}
          </button>
        ) : (
          <div className="reveal flex flex-col gap-2">
            <div className="tile !flex-row items-center !gap-2 !rounded-full !py-2 !pr-2 !pl-4">
              <code className="min-w-0 flex-1 truncate font-mono text-xs text-muted" title={key}>
                {key}
              </code>
              <button type="button" onClick={copy} className="btn shrink-0">
                {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <p className="text-xs text-muted" role="status">
              Shown once. Paste it where it goes below; make another any time.
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-bad">
            {error}
          </p>
        )}
      </section>

      <ul className="tile rows !gap-0 !py-1.5">
        {PLACES.map((p) => (
          <li key={p.name} className="row items-baseline gap-x-4 py-3 max-sm:flex-col max-sm:items-start max-sm:gap-1">
            <span className="w-44 shrink-0 font-medium">{p.name}</span>
            <span className="min-w-0 flex-1 text-muted">{p.how}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
