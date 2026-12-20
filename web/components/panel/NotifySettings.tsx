"use client";

import { BellRing, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import type { NotifyInfo } from "@/lib/homelab";

type Info = { types: NotifyInfo["types"]; push: { ready: boolean } };

/** What the Homelab app on your phone is told about: one switch per kind, the same ones the app shows. */
export function NotifySettings() {
  const [info, setInfo] = useState<Info | null>(null);
  const [say, setSay] = useState("");
  const [testing, setTesting] = useState(false);

  const load = () =>
    fetch("/api/notify")
      .then(async (r) => (r.ok ? setInfo(await r.json()) : setSay((await r.json()).error)))
      .catch(() => setSay("The server did not answer"));
  useEffect(() => void load(), []);

  const post = async (body: object) => {
    const r = await fetch("/api/notify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    return r?.ok ? "" : ((await r?.json().catch(() => null))?.error ?? "The server did not answer");
  };

  async function flip(id: string, on: boolean) {
    setInfo((i) => i && { ...i, types: i.types.map((t) => (t.id === id ? { ...t, on } : t)) });
    const problem = await post({ set: `${id}=${on ? "on" : "off"}` });
    setSay(problem);
    if (problem) await load(); // show what is really set
  }

  async function test() {
    setTesting(true);
    setSay((await post({ test: true })) || "Sent. It should reach your phone within a few seconds.");
    setTesting(false);
  }

  return (
    <section className="tile" aria-labelledby="notify-title">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="notify-title" className="font-semibold">
            Notifications on your phone
          </h2>
          <p className="text-xs text-muted">
            {!info ? "Reading the settings" : info.push.ready ? "The Homelab app receives these, even when it is closed. What you turn off here still shows in the list below." : "Not connected yet: phones can't be reached until the outside watcher is set up. The list below works without it."}
          </p>
        </div>
        <button type="button" onClick={test} disabled={testing || !info?.push.ready} className="btn">
          {testing ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <BellRing size={14} strokeWidth={1.8} aria-hidden />}
          Send a test
        </button>
      </div>
      <p role="status" className="text-xs text-muted empty:hidden">
        {say}
      </p>
      {info && (
        <ul className="rows">
          {info.types.map((t) => (
            <li key={t.id}>
              <label className="row cursor-pointer py-2">
                <span className="min-w-0 flex-1">
                  <span className="block">{t.name}</span>
                  <span id={`about-${t.id}`} className="block text-xs text-muted">
                    {t.about}
                  </span>
                </span>
                <input type="checkbox" role="switch" className="switch" checked={t.on} aria-describedby={`about-${t.id}`} onChange={(e) => flip(t.id, e.target.checked)} />
              </label>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
