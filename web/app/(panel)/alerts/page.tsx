"use client";

import { TriangleAlert } from "lucide-react";
import { ago, when } from "@/lib/homelab";
import { useHomelab } from "@/components/panel/Data";
import { Ready } from "@/components/panel/Frame";

export default function AlertsPage() {
  return (
    <Ready>
      <Alerts />
    </Ready>
  );
}

function Alerts() {
  const { data } = useHomelab();
  const d = data!;
  const attention = d.alerts.filter((a) => a.attention).length;

  return (
    <div className="page">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">Alerts</h1>
        <p className="mt-1 text-muted">
          {d.alerts.length ? `${d.alerts.length} in the last 14 days${attention ? `, ${attention} ${attention === 1 ? "needs" : "need"} attention` : ""}.` : "Nothing in the last 14 days."} The same alerts go to Discord.
        </p>
      </header>

      {d.alerts.length > 0 && (
        <ul className="rows">
          {d.alerts.map((a) => (
            <li key={`${a.at} ${a.text}`} className="row">
              <span className="flex w-4 shrink-0 justify-center">{a.attention && <TriangleAlert size={13} strokeWidth={2} className="text-warm" role="img" aria-label="Needs attention" />}</span>
              <span className={`min-w-0 flex-1 ${a.attention ? "text-warm" : ""}`}>{a.text}</span>
              <span className="shrink-0 text-xs text-muted tabular-nums" title={when(a.at)}>
                {ago(a.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
