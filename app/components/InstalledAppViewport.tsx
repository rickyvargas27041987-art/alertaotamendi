"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

export default function InstalledAppViewport() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname.startsWith("/admin")) return;
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!viewport) return;
    const original = viewport.content;
    const standalone = window.matchMedia("(display-mode: standalone)");
    const ios = navigator as Navigator & { standalone?: boolean };
    let applied = false;
    function update() {
      let native = false;
      try { native = window.AlertaAndroid?.isNativeAndroid?.() === true; } catch {}
      if (!(native || standalone.matches || ios.standalone)) return;
      if (applied) return;
      viewport!.content = original.split(",").map(x => x.trim())
        .filter(x => !/^(maximum-scale|user-scalable)\s*=/i.test(x))
        .concat("maximum-scale=1", "user-scalable=no").join(", ");
      document.documentElement.classList.add("otam-installed-app");
      applied = true;
    }
    update();
    // The Android bridge may be injected shortly after hydration.
    const retry = window.setInterval(update, 500);
    const stop = window.setTimeout(() => window.clearInterval(retry), 5000);
    return () => {
      window.clearInterval(retry);
      window.clearTimeout(stop);
      if (applied) viewport.content = original;
      document.documentElement.classList.remove("otam-installed-app");
    };
  }, [pathname]);
  return null;
}
