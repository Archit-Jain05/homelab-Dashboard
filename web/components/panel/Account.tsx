"use client";

import PasswordInput from "@/components/PasswordInput";
import Link from "next/link";
import { CircleUserRound, KeyRound, LoaderCircle, LogOut, Power, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useHomelab } from "./Data";
import { Sheet } from "./Notifications";
import { NotifySettings } from "./NotifySettings";
import { Control } from "./ui";
import { uptime } from "@/lib/widget";

export function useAccount() {
  const [open, setOpen] = useState(false);
  const from = useRef<HTMLElement | null>(null);
  return { open, setOpen, from };
}
type AccountState = ReturnType<typeof useAccount>;

/** The account button, top right: opens the account and server panel. */
export function AccountButton({ a }: { a: AccountState }) {
  return (
    <button type="button" onClick={(e) => ((a.from.current = e.currentTarget), a.setOpen(true))} className="btn btn-icon" aria-haspopup="dialog" aria-expanded={a.open} aria-label="Account and server" title="Account and server">
      <CircleUserRound size={20} strokeWidth={1.7} aria-hidden />
    </button>
  );
}

/** Account (password, authenticator), the server (facts, shortcuts, reboot, shutdown) and signing out. */
export function AccountDrawer({ a }: { a: AccountState }) {
  const { data, logout } = useHomelab();
  const [info, setInfo] = useState<{ totp: boolean; backupLeft: number } | null>(null);
  const [changing, setChanging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const close = () => a.setOpen(false);
  const h = data?.host;

  useEffect(() => {
    if (!a.open) return;
    fetch("/api/account")
      .then((r) => (r.ok ? r.json() : null))
      .then(setInfo)
      .catch(() => {});
  }, [a.open]);

  async function change(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("next") !== f.get("again")) return setMsg({ text: "The two new passwords differ.", ok: false });
    setSaving(true);
    setMsg(null);
    const res = await fetch("/api/account/password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ current: f.get("current"), code: f.get("code") ?? "", next: f.get("next") }),
    }).catch(() => null);
    setSaving(false);
    if (res?.ok) {
      setMsg({ text: "Password changed. Every browser and phone must log in again.", ok: true });
      return void setTimeout(() => location.assign("/login"), 1800);
    }
    setMsg({ text: (await res?.json().catch(() => null))?.error ?? "Cannot reach the server.", ok: false });
  }

  return (
    <Sheet
      open={a.open}
      onClose={close}
      from={a.from}
      title="Account"
      id="account-title"
      foot={
        <button type="button" onClick={() => (setLeaving(true), logout())} disabled={leaving} className="btn w-full justify-center">
          {leaving ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <LogOut size={14} strokeWidth={1.8} aria-hidden />}
          Sign out
        </button>
      }
    >
      <div className="drawer-body">
        <section>
          <h3 className="drawer-section">You</h3>
          <div className="rows">
            <div className="row">
              <span className="flex-1">Session</span>
              <span className="text-muted">Ends when you close the dashboard</span>
            </div>
            <div className="row">
              <span className="flex-1">Authenticator</span>
              <span className="text-muted">{info ? (info.totp ? `On · ${info.backupLeft} backup ${info.backupLeft === 1 ? "code" : "codes"} left` : "Off") : "…"}</span>
            </div>
            <p className="pb-2 text-xs text-muted">
              {info?.totp ? "Asked for after 5 wrong passwords in a row. " : ""}Set up or reset on the Pi: <code className="font-mono">sudo homelab-dash totp</code>
            </p>
            <div className="row">
              <span className="flex-1">Password</span>
              <button type="button" onClick={() => (setChanging(!changing), setMsg(null))} aria-expanded={changing} className="btn">
                <KeyRound size={14} strokeWidth={1.8} aria-hidden />
                {changing ? "Cancel" : "Change"}
              </button>
            </div>
          </div>
          {changing && (
            <form onSubmit={change} className="reveal mt-2 flex flex-col gap-2">
              <PasswordInput name="current" required autoComplete="current-password" placeholder="Current password" aria-label="Current password" />
              {info?.totp && <input name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={12} placeholder="Authenticator code" aria-label="Code from your authenticator app, or a backup code" className="input font-mono" />}
              <PasswordInput name="next" required minLength={10} autoComplete="new-password" placeholder="New password (10 characters or more)" aria-label="New password" />
              <PasswordInput name="again" required minLength={10} autoComplete="new-password" placeholder="New password again" aria-label="New password again" />
              <button type="submit" disabled={saving} className="btn btn-solid justify-center">
                {saving && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
                Change password
              </button>
              <p className="text-xs text-muted">Signs out every browser and phone. Desktop, lock-screen and phone widgets keep working.</p>
            </form>
          )}
          {msg && (
            <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm ${msg.ok ? "text-ok" : "text-bad"}`}>
              {msg.text}
            </p>
          )}
        </section>

        <NotifySettings />

        <section>
          <h3 className="drawer-section">Server</h3>
          {h && (
            <dl className="rows">
              {[
                ["Name", h.name],
                ["Model", h.model],
                ["System", h.os],
                ["Kernel", h.kernel],
                ...(data?.uptimeS !== undefined ? [["Up", uptime(data.uptimeS)]] : []),
              ].map(([k, v]) => (
                <div key={k} className="row">
                  <dt className="w-20 shrink-0 text-muted">{k}</dt>
                  <dd className="min-w-0 truncate font-mono text-[13px]">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          <nav aria-label="Server settings" className="mt-3 flex flex-wrap gap-2">
            {[
              ["/sessions", "Daily Claude hi"],
              ["/widgets", "Widget keys"],
              ["/terminal", "Terminal"],
              ["/files", "Files"],
            ].map(([href, label]) => (
              <Link key={href} href={href} onClick={close} className="btn">
                {label}
              </Link>
            ))}
          </nav>
          <div data-slot className="mt-4 flex items-center gap-3 rounded-2xl border border-line p-3">
            <div className="min-w-0 flex-1">
              <p>Reboot the Pi</p>
              <p className="text-xs text-muted">Every app stops and starts again. The dashboard is back in about two minutes.</p>
            </div>
            <Control action="pi.reboot" target="" verb="Reboot" name="the Pi" icon={RotateCw} text />
          </div>
          <div data-slot className="mt-2 flex items-center gap-3 rounded-2xl border border-line p-3">
            <div className="min-w-0 flex-1">
              <p>Shut down the Pi</p>
              <p className="text-xs text-muted">Everything goes offline. To start it again, someone has to unplug its power and plug it back in.</p>
            </div>
            <Control action="pi.shutdown" target="" verb="Shut down" name="the Pi" icon={Power} text />
          </div>
        </section>
      </div>
    </Sheet>
  );
}
