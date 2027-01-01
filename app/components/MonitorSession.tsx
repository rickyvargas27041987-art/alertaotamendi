"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";

// Preserve a valid staffed console session on every admin subpanel.
export default function MonitorLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname === "/admin/login") return;
    let running = false;
    const renew = async () => {
      if (running) return;
      running = true;
      try {
        await fetch("/api/admin/me", { cache: "no-store", signal: AbortSignal.timeout(12000) });
      } catch {
        // The main console reports connection failures; retry when the network returns.
      } finally { running = false; }
    };
    const timer = window.setInterval(renew, 5 * 60 * 1000);
    window.addEventListener("online", renew);
    return () => { window.clearInterval(timer); window.removeEventListener("online", renew); };
  }, [pathname]);
  return children;
}
