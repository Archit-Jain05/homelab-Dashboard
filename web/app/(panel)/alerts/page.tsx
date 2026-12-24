"use client";

import { Eraser, History, LoaderCircle, TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";
import { ago, when, type Alert } from "@/lib/homelab";
import { useHomelab } from "@/components/panel/Data";
import { Ready } from "@/components/panel/Frame";
import { Sheet } from "@/components/panel/Notifications";

export default function AlertsPage() {
  return (
    <Ready>
      <Alerts />
    </Ready>
  );
}

function Alerts() {
  const { data, refresh } = useHomelab();
  const d = data!;
  const attention = d.alerts.filter((a) => a.attention).length;
  const cleared = d.alertsCleared && Date.now() / 1000 - d.alertsCleared < 14 * 86400 ? d.alertsCleared : 0;
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState("");
  const [log, setLog] = useState<Alert[] | null | "loading">(null); // the history sheet: closed (null), loading or its list
  const from = useRef<HTMLButtonElement>(null);

  const clear = async () => {
    setClearing(true);
    setError("");
    const r = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: '{"clear":true}' }).catch(() => null);
    if (!r?.ok) setError((await r?.json().catch(() => null))?.error ?? "Could not reach the dashboard server");
    await refresh();
    setClearing(false);
  };
  const openLog = async () => {
    setLog("loading");
    setError("");
    const r = await fetch("/api/alerts").catch(() => null);
    const body = await r?.json().catch(() => null);
    if (r?.ok) return setLog(body.alerts);
    setLog(null);
    setError(body?.error ?? "Could not read the alert history");
  };

  const span = cleared ? `since you cleared them ${ago(cleared)}` : "in the last 14 days";
  return (
    <div className="page page-narrow">
      <header className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <p className="min-w-[16rem] flex-1 text-muted">
          {d.alerts.length ? `${d.alerts.length} ${span}${attention ? `, ${attention} ${attention === 1 ? "needs" : "need"} attention` : ""}.` : cleared ? `Nothing new since you cleared them ${ago(cleared)}.` : "Nothing in the last 14 days."} The same alerts go to Discord. Which ones reach your phone is set in Account.
        </p>
        <span className="flex gap-2">
          <button ref={from} type="button" onClick={openLog} className="btn">
            {log === "loading" ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <History size={14} strokeWidth={1.8} aria-hidden />}
            History
          </button>
          {d.alerts.length > 0 && (
            <button type="button" onClick={clear} disabled={clearing} className="btn">
              {clearing ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Eraser size={14} strokeWidth={1.8} aria-hidden />}
              Clear
            </button>
          )}
        </span>
      </header>
      {error && (
        <p role="alert" className="text-bad">
          {error}
        </p>
      )}

      {d.alerts.length > 0 && (
        <ul className="tile rows !gap-0 !py-1.5">
          {d.alerts.map((a) => (
            <AlertRow key={`${a.at} ${a.text}`} a={a} />
          ))}
        </ul>
      )}

      <Sheet open={Array.isArray(log)} onClose={() => setLog(null)} from={from} title="Alert history" id="alert-history-title" extra={Array.isArray(log) && <span className="text-xs text-muted">{log.length ? `${log.length} in the last 60 days` : ""}</span>}>
        {Array.isArray(log) && log.length ? (
          <ul className="drawer-list">
            {log.map((a) => (
              <AlertRow key={`${a.at} ${a.text}`} a={a} full />
            ))}
          </ul>
        ) : (
          <p className="drawer-empty text-muted">No alerts in the last 60 days.</p>
        )}
      </Sheet>
    </div>
  );
}

/** full: the history's row, with the date and time instead of "2 h ago". */
function AlertRow({ a, full = false }: { a: Alert; full?: boolean }) {
  return (
    <li className={`row items-start py-2.5 ${full ? "px-2.5" : ""}`}>
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">{a.attention && <TriangleAlert size={14} strokeWidth={2} className="text-warn" role="img" aria-label="Needs attention" />}</span>
      <span className="min-w-0 flex-1">
        <span className={a.attention ? "text-warn" : ""}>{a.text}</span>
        {a.detail && <span className="block text-xs text-muted">{a.detail}</span>}
      </span>
      <span className="shrink-0 font-mono text-xs leading-5 text-muted" title={full ? ago(a.at) : when(a.at)}>
        {full ? when(a.at) : ago(a.at)}
      </span>
    </li>
  );
}
