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
    // Edge-to-edge is a web-PWA opt-in only; keep native Android and iOS unchanged.
    const citizenRoute = /^(?:\/|\/(?:cuenta|mapa|mis-reportes|privacidad|instalar)(?:\/[^/]+)?\/?)$/.test(pathname);
    function update() {
      let native = false;
      try { native = window.AlertaAndroid?.isNativeAndroid?.() === true; } catch {}
      if (!(native || standalone.matches || ios.standalone)) return;
      if (applied) return;
      const edgeToEdge = citizenRoute && standalone.matches && !native && /Android/i.test(navigator.userAgent);
      const directives = original.split(",").map(x => x.trim())
        .filter(x => !/^(maximum-scale|user-scalable)\s*=/i.test(x));
      if (edgeToEdge) {
        // Do not request fullscreen or hide the OS buttons.
        viewport!.content = directives.filter(x => !/^viewport-fit\s*=/i.test(x))
          .concat("maximum-scale=1", "user-scalable=no", "viewport-fit=cover").join(", ");
        document.documentElement.classList.add("otam-edge-to-edge");
      } else {
        viewport!.content = directives.concat("maximum-scale=1", "user-scalable=no").join(", ");
      }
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
      document.documentElement.classList.remove("otam-installed-app", "otam-edge-to-edge");
    };
  }, [pathname]);
  return null;
}
