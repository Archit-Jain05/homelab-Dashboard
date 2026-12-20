"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import PasswordInput from "@/components/PasswordInput";
import { Fingerprint, Lock } from "lucide-react";
import { canUseKey, forgetKey, makeKey, savedKey, signWithKey } from "@/lib/passkey";

/** Calls the terminal and files service through the dashboard. `onLocked` runs when it has locked again. */
export async function shell(path: string, init: RequestInit, onLocked: () => void) {
  const res = await fetch(`/api/shell/${path}`, init).catch(() => null);
  if (res?.status === 401) location.assign("/login");
  if (res?.status === 423) onLocked();
  return res;
}

export const reason = async (res: Response | null) => (res ? ((await res.json().catch(() => null))?.error ?? "That did not work") : "Cannot reach the dashboard server");


/** The shared frame for the two powerful pages: they ask for the password again before showing anything. */
export default function Locked({ children }: { children: (onLocked: () => void) => ReactNode }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [able, setAble] = useState(false); // this browser and device can do fingerprints
  const [finger, setFinger] = useState(false); // and this one is set up
  const [typing, setTyping] = useState(false);
  const onLocked = useCallback(() => setOpen(false), []);

  useEffect(() => {
    canUseKey().then((yes) => {
      setAble(yes);
      setFinger(yes && !!savedKey());
    });
  }, []);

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
    const form = new FormData(e.currentTarget);
    const res = await post("unlock", { password: form.get("password") });
    if (res?.ok) {
      forgetKey();
      if (form.get("remember"))
        await makeKey(async (key) => {
          const r = await post("key", key);
          if (!r?.ok) throw new Error();
          return (await r.json()).id;
        }).catch(() => {}); // cancelled: the password still works next time
      setFinger(!!savedKey());
      setTyping(false);
      setOpen(true);
    } else setError(await reason(res));
    setBusy(false);
  }

  const post = (path: string, body: unknown) => shell(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, onLocked);

  async function unlockWithFinger() {
    setBusy(true);
    setError("");
    try {
      const asked = await post("challenge", {});
      if (!asked?.ok) throw new Error(await reason(asked));
      const signed = await signWithKey(savedKey()!, (await asked.json()).challenge).catch(() => null);
      if (!signed) throw new Error("That was not confirmed. Try again, or use your password.");
      const res = await post("unlock", signed);
      if (res?.status === 403) {
        forgetKey(); // the password changed since: type the new one once
        setFinger(false);
      }
      if (!res?.ok) throw new Error(await reason(res));
      setOpen(true);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  async function lock() {
    await shell("lock", { method: "POST" }, onLocked);
    setOpen(false);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* the page's name is in the bar above */}
      {open && (
        <div className="flex min-h-12 items-center justify-between gap-3 border-b border-line px-4 py-2 text-xs text-muted sm:px-6">
          Locks by itself after 30 minutes without input.
          <button type="button" onClick={lock} className="btn">
            <Lock size={14} strokeWidth={1.8} aria-hidden />
            Lock
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col">
        {open && children(onLocked)}
        {open === false && finger && !typing && (
          <div className="tile reveal m-auto w-[calc(100%-32px)] max-w-[340px] gap-3 !p-5">
            <div>
              <h2 className="text-base font-semibold">Unlock</h2>
              <p className="mt-1 text-xs text-muted">The terminal and files can change anything your user can. They lock after 30 minutes without input.</p>
            </div>
            {error && <p role="alert" className="text-bad">{error}</p>}
            <button type="button" onClick={unlockWithFinger} disabled={busy} autoFocus className="btn btn-solid !min-h-10 pointer-coarse:!min-h-11">
              <Fingerprint size={16} strokeWidth={1.8} aria-hidden />
              {busy ? "Checking" : "Use fingerprint or PIN"}
            </button>
            <button type="button" onClick={() => setTyping(true)} className="btn">
              Use password instead
            </button>
          </div>
        )}
        {open === false && (!finger || typing) && (
          <form method="post" onSubmit={unlock} className="tile reveal m-auto w-[calc(100%-32px)] max-w-[340px] gap-3 !p-5">
            <div>
              <h2 className="text-base font-semibold">Enter your password again</h2>
              <p className="mt-1 text-xs text-muted">The terminal and files can change anything your user can. They lock after 30 minutes without input.</p>
            </div>
            <label className="flex flex-col gap-1 text-xs text-muted">
              Dashboard password
              <PasswordInput name="password" required autoFocus autoComplete="current-password" />
            </label>
            {able && (
              <label className="flex cursor-pointer items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block">Use this device&apos;s unlock next time</span>
                  <span className="block text-xs text-muted">Its fingerprint, face or PIN (Windows Hello). Your password is not saved.</span>
                </span>
                <input type="checkbox" role="switch" name="remember" defaultChecked className="switch" />
              </label>
            )}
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
