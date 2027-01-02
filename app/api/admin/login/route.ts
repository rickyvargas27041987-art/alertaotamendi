import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createLegacyAdminToken, createUserSession, monitorSessionCookie, verifyPassword } from "@/lib/monitorAuth";
import { centerLicenseInclude, monitoringHasAccess } from "@/lib/centerLicense";
import { consumeRateLimit } from "@/lib/rateLimit";

export async function POST(request: Request) {
  try {
    if (!(await consumeRateLimit(request, "monitor-login", 10, 15 * 60))) {
      return NextResponse.json(
        { success: false, error: "Demasiados intentos. Esperá 15 minutos antes de volver a probar." },
        { status: 429, headers: { "Retry-After": "900" } }
      );
    }
    const { username, password } = await request.json();
    const cleanPassword = String(password ?? "");
    const cleanUsername = String(username ?? "").trim().toLowerCase();

    // Compatibilidad: el acceso administrativo original sigue funcionando.
    const adminPassword = process.env.ADMIN_PASSWORD;
    const sessionSecret = process.env.ADMIN_SESSION_SECRET;
    if ((!cleanUsername || cleanUsername === "admin") && adminPassword && sessionSecret && cleanPassword === adminPassword) {
      const response = NextResponse.json({ success: true, role: "ADMIN", legacy: true });
      response.cookies.delete(monitorSessionCookie.name);
      response.cookies.set("admin_session", createLegacyAdminToken(sessionSecret), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", maxAge: 60 * 60 * 8, path: "/" });
      return response;
    }

    if (!cleanUsername) return NextResponse.json({ success: false, error: "Ingresá tu usuario." }, { status: 400 });
    const user = await prisma.monitoringUser.findUnique({ where: { username: cleanUsername }, include: { zones: true, ...centerLicenseInclude } });
    if (!user || !user.active || !verifyPassword(cleanPassword, user.passwordHash)) {
      return NextResponse.json({ success: false, error: "Usuario o contraseña incorrectos." }, { status: 401 });
    }
    if (!monitoringHasAccess(user)) {
      return NextResponse.json({
        success: false,
        error: "Tu acceso al Centro de Monitoreo está vencido o pendiente de pago. Contactá al administrador para renovar la suscripción.",
        code: "SUBSCRIPTION_REQUIRED",
      }, { status: 403 });
    }
    const { token } = await createUserSession(user.id);
    await prisma.monitoringUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    const response = NextResponse.json({ success: true, role: user.role, name: user.name });
    response.cookies.delete("admin_session");
    response.cookies.set(monitorSessionCookie.name, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", maxAge: monitorSessionCookie.maxAge, path: "/" });
    return response;
  } catch (error) {
    console.error("Login monitor:", error);
    return NextResponse.json({ success: false, error: "Error al iniciar sesión." }, { status: 500 });
  }
}
