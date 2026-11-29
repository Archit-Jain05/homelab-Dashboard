"use client";

import { useState } from "react";

export default function Login() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const password = new FormData(e.currentTarget).get("password");
    const res = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) }).catch(() => null);
    if (res?.ok) return location.assign("/");
    setError((await res?.json().catch(() => null))?.error ?? "Cannot reach the server");
    setBusy(false);
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-5" style={{ backgroundImage: "radial-gradient(520px 340px at 50% 0%, rgba(150,150,215,.25), transparent 100%)" }}>
      <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4 rounded-[20px] border border-line bg-panel p-6">
        <h1 className="text-2xl font-semibold">homelab</h1>
        <label className="flex flex-col gap-1.5 text-muted">
          Password
          <input name="password" type="password" required autoFocus autoComplete="current-password" className="min-h-11 rounded-xl border border-edge bg-ground px-3.5 text-ink" />
        </label>
        {error && <p role="alert" className="text-bad">{error}</p>}
        <button type="submit" disabled={busy} className="min-h-11 rounded-xl bg-ink font-semibold text-ground">
          {busy ? "Checking" : "Log in"}
        </button>
      </form>
    </main>
  );
}
