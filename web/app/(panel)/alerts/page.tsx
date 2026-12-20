"use client";

import { TriangleAlert } from "lucide-react";
import { ago, when } from "@/lib/homelab";
import { useHomelab } from "@/components/panel/Data";
import { Ready } from "@/components/panel/Frame";
import { NotifySettings } from "@/components/panel/NotifySettings";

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
    <div className="page page-narrow">
      <header>
        <p className="text-muted">
          {d.alerts.length ? `${d.alerts.length} in the last 14 days${attention ? `, ${attention} ${attention === 1 ? "needs" : "need"} attention` : ""}.` : "Nothing in the last 14 days."} The same alerts go to Discord.
        </p>
      </header>

      <NotifySettings />

      {d.alerts.length > 0 && (
        <ul className="tile rows !gap-0 !py-1.5">
          {d.alerts.map((a) => (
            <li key={`${a.at} ${a.text}`} className="row items-start py-2.5">
              <span className="flex h-5 w-4 shrink-0 items-center justify-center">{a.attention && <TriangleAlert size={14} strokeWidth={2} className="text-warn" role="img" aria-label="Needs attention" />}</span>
              <span className="min-w-0 flex-1">
                <span className={a.attention ? "text-warn" : ""}>{a.text}</span>
                {a.detail && <span className="block text-xs text-muted">{a.detail}</span>}
              </span>
              <span className="shrink-0 font-mono text-xs leading-5 text-muted" title={when(a.at)}>
                {ago(a.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
