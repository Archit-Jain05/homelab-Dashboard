"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

const IDLE = 10 * 60_000; // keep in step with IDLE_MS in lib/server/auth.ts
const RENEW = 60_000;

/** Logs the browser out after 10 minutes with no mouse, key, touch or scroll. The server cookie expires on the same clock, so closing the tab changes nothing. */
export default function IdleGuard() {
  const path = usePathname();
  useEffect(() => {
    if (path === "/login") return;
    let last = Date.now();
    let renewed = 0; // a page load or navigation is activity: renew straight away, the cookie may be nearly spent
    const seen = () => (last = Date.now());
    const events = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart", "wheel"];
    events.forEach((e) => addEventListener(e, seen, { passive: true }));
    const tick = async () => {
      const now = Date.now();
      if (now - last >= IDLE) {
        await fetch("/api/logout", { method: "POST" }).catch(() => {});
        return location.assign("/login?expired=1");
      }
      if (last > renewed && now - renewed >= RENEW) {
        renewed = now;
        const res = await fetch("/api/session", { method: "POST" }).catch(() => null);
        if (res?.status === 401) location.assign("/login?expired=1");
      }
    };
    const timer = setInterval(tick, 15_000);
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      events.forEach((e) => removeEventListener(e, seen));
    };
  }, [path]);
  return null;
}
