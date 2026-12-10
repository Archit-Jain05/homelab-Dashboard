"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Lock } from "lucide-react";

/** Calls the terminal and files service through the dashboard. `onLocked` runs when it has locked again. */
export async function shell(path: string, init: RequestInit, onLocked: () => void) {
  const res = await fetch(`/api/shell/${path}`, init).catch(() => null);
  if (res?.status === 401) location.assign("/login");
  if (res?.status === 423) onLocked();
  return res;
}

export const reason = async (res: Response | null) => (res ? ((await res.json().catch(() => null))?.error ?? "That did not work") : "Cannot reach the dashboard server");

const TITLES = { "/terminal": "Terminal", "/files": "Files" };

/** The shared frame for the two powerful pages: they ask for the password again before showing anything. */
export default function Locked({ page, children }: { page: "/terminal" | "/files"; children: (onLocked: () => void) => ReactNode }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const onLocked = useCallback(() => setOpen(false), []);

  useEffect(() => {
    shell("status", {}, onLocked).then(async (res) => {
      if (res?.ok) setOpen(true);
      else {
        if (res?.status !== 423) setError(await reason(res));
        setOpen(false);
      }
    });
  }, [onLocked]);

  async function unlock(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const password = new FormData(e.currentTarget).get("password");
    const res = await shell("unlock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) }, onLocked);
    if (res?.ok) setOpen(true);
    else setError(await reason(res));
    setBusy(false);
  }

  async function lock() {
    await shell("lock", { method: "POST" }, onLocked);
    setOpen(false);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-14 items-center justify-between gap-3 border-b border-line bg-ground px-4 py-2 sm:px-6">
        <h1 className="text-[17px] font-semibold">{TITLES[page]}</h1>
        {open && (
          <button type="button" onClick={lock} className="btn">
            <Lock size={14} strokeWidth={1.8} aria-hidden />
            Lock
          </button>
        )}
      </header>
      <div className="flex min-h-0 flex-1 flex-col">
        {open && children(onLocked)}
        {open === false && (
          <form method="post" onSubmit={unlock} className="tile reveal m-auto w-[calc(100%-32px)] max-w-[340px] gap-3 !p-5">
            <div>
              <h2 className="text-base font-semibold">Enter your password again</h2>
              <p className="mt-1 text-xs text-muted">The terminal and files can change anything your user can. They lock after 30 minutes without input.</p>
            </div>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Dashboard password
              <input name="password" type="password" required autoFocus autoComplete="current-password" className="input" />
            </label>
            {error && <p role="alert" className="text-bad">{error}</p>}
            <button type="submit" disabled={busy} className="btn btn-solid !min-h-10 pointer-coarse:!min-h-11">
              {busy ? "Checking" : "Unlock"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
