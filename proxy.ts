import { NextRequest, NextResponse } from "next/server";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hostname = request.headers.get("host")?.split(":")[0].toLowerCase() ?? "";

  const monitorHost = hostname === "monitoreo.alertaotamendi.com";
  const kind = monitorHost ? "monitor" : "siren";

  if (pathname === "/monitor-manifest.webmanifest" || (monitorHost && pathname === "/manifest.webmanifest")) {
    const url = request.nextUrl.clone();
    url.pathname = monitorHost ? "/icons/otam-monitor-v1.webmanifest" : "/icons/otam-monitor-v1-direct.webmanifest";
    return NextResponse.rewrite(url);
  }
  const oldIcons: Record<string, string> = {
    "/favicon.ico": `/icons/otam-${kind}-v1.ico`,
    "/favicon.png": `/icons/otam-${kind}-v1-192.png`,
    "/apple-touch-icon.png": `/icons/otam-${kind}-v1-180.png`,
    "/icons/apple-touch-icon.png": `/icons/otam-${kind}-v1-180.png`,
    "/icons/icon-192x192.png": `/icons/otam-${kind}-v1-192.png`,
    "/icons/icon-512x512.png": `/icons/otam-${kind}-v1-512.png`,
    "/icons/icon-maskable-192x192.png": `/icons/otam-${kind}-v1-maskable-192.png`,
    "/icons/icon-maskable-512x512.png": `/icons/otam-${kind}-v1-maskable-512.png`,
  };
  if (oldIcons[pathname]) {
    const url = request.nextUrl.clone();
    url.pathname = oldIcons[pathname];
    const response = NextResponse.rewrite(url);
    response.headers.set("Cache-Control", "no-cache");
    return response;
  }
  const hasLegacy = Boolean(
    request.cookies.get("admin_session")?.value
  );

  const hasUser = Boolean(
    request.cookies.get("monitor_session")?.value
  );

  // DOMINIO EXCLUSIVO DEL CENTRO DE MONITOREO
  // La URL visible queda limpia:
  // sin sesión muestra el login y con sesión muestra el Centro.
  if (
    hostname === "monitoreo.alertaotamendi.com" &&
    pathname === "/"
  ) {
    const url = request.nextUrl.clone();
    url.pathname = hasLegacy || hasUser ? "/admin" : "/admin/login";
    return NextResponse.rewrite(url);
  }

  // PROTECCIÓN DEL CENTRO DE MONITOREO
  if (
    !pathname.startsWith("/admin") ||
    pathname === "/admin/login"
  ) {
    return NextResponse.next();
  }

  if (!hasLegacy && !hasUser) {
    return NextResponse.redirect(
      new URL("/admin/login", request.url)
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/admin/:path*", "/manifest.webmanifest", "/monitor-manifest.webmanifest", "/favicon.ico", "/favicon.png", "/apple-touch-icon.png", "/icons/apple-touch-icon.png", "/icons/icon-192x192.png", "/icons/icon-512x512.png", "/icons/icon-maskable-192x192.png", "/icons/icon-maskable-512x512.png"],
};
