"use client";

import { Eye, EyeOff, LockOpen } from "lucide-react";
import { useEffect, useState } from "react";
import Dial, { type DialState } from "@/components/Dial";

const SAYS: Record<DialState, string> = { idle: "Type your password", busy: "Checking", error: "Try again", open: "Unlocked" };

export default function Login() {
  const [state, setState] = useState<DialState>("idle");
  const [error, setError] = useState("");
  const [length, setLength] = useState(0);
  const [shown, setShown] = useState(false);
  const [needCode, setNeedCode] = useState(false); // the authenticator is on (homelab-dash totp)

  useEffect(() => {
    fetch("/api/login")
      .then((r) => r.json())
      .then((b) => setNeedCode(!!b?.totp))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (location.search.includes("expired")) setError("You were logged out after 10 minutes of no use. Log in again.");
  }, []);

  // The red flash on a wrong password fades back to normal after a moment.
  useEffect(() => {
    if (state !== "error") return;
    const t = setTimeout(() => setState("idle"), 1400);
    return () => clearTimeout(t);
  }, [state]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("busy");
    setError("");
    const form = new FormData(e.currentTarget);
    const password = form.get("password"), code = form.get("code") ?? "";
    const res = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password, code, client: "web" }) }).catch(() => null);
    if (res?.ok) {
      setState("open");
      return void setTimeout(() => location.assign("/"), 500);
    }
    setError((await res?.json().catch(() => null))?.error ?? "Cannot reach the server. Check that Tailscale is on, then try again.");
    setState("error");
  }

  const busy = state === "busy" || state === "open";
  return (
    <main className="login-stage flex min-h-screen items-center justify-center p-5">
      <form method="post" onSubmit={submit} className="flex w-full max-w-[340px] flex-col items-center gap-4">
        <h1 className="sr-only">Log in to homelab</h1>
        <Dial length={length} state={state} />
        <div className="flex w-full flex-col gap-2">
          <div className="relative">
            <input
              name="password"
              type={shown ? "text" : "password"}
              required
              autoFocus
              autoComplete="current-password"
              aria-label="Password"
              placeholder="Password"
              onChange={(e) => {
                setLength(e.target.value.length);
                setError("");
                navigator.vibrate?.(6);
              }}
              className="min-h-10 w-full rounded-lg border border-edge bg-panel px-3 pr-11 text-[13px] text-ink placeholder:text-muted pointer-coarse:min-h-11 pointer-coarse:text-base"
            />
            <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown} className="btn btn-icon absolute inset-y-0 right-1 my-auto !min-h-8 !border-transparent">
              {shown ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {needCode && (
            <input
              name="code"
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              aria-label="Code from your authenticator app, or a backup code"
              placeholder="6-digit code"
              onChange={() => setError("")}
              className="reveal min-h-10 w-full rounded-lg border border-edge bg-panel px-3 text-center text-[15px] tracking-[0.3em] text-ink placeholder:tracking-normal placeholder:text-muted pointer-coarse:min-h-11 pointer-coarse:text-base"
            />
          )}
          <button type="submit" disabled={busy} className="btn btn-solid !min-h-10 pointer-coarse:!min-h-11">
            <LockOpen size={15} aria-hidden /> {state === "busy" ? "Checking" : state === "open" ? "Unlocked" : "Unlock"}
          </button>
          <p aria-live="polite" className={`min-h-4 text-center text-xs text-muted ${error ? "sr-only" : ""}`}>
            {SAYS[state]}
          </p>
          <p role="alert" className="reveal text-center text-xs text-bad empty:hidden">
            {error}
          </p>
        </div>
      </form>
    </main>
  );
}
