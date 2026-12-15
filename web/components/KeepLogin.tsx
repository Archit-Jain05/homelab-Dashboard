"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Keeps the login alive while a dashboard page is open, whether or not anyone touches it. The server ends a browser
 * login 3 minutes after its last renewal (LIVE_MS in lib/server/auth.ts), so closing the window logs out.
 */
export default function KeepLogin() {
  const path = usePathname();
  useEffect(() => {
    if (path === "/login") return;
    const renew = async () => {
      const res = await fetch("/api/session", { method: "POST" }).catch(() => null);
      if (res?.status === 401) location.assign("/login");
    };
    const back = () => document.visibilityState === "visible" && renew();
    renew();
    const timer = setInterval(renew, 30_000); // a hidden tab is slowed to once a minute, still well inside 3 minutes
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [path]);
  return null;
}
