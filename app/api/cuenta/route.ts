import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { citizenAccess, citizenCookie, createCitizenSession, logoutCitizen, privateHeaders, publicAccount, renewCitizenSession } from "@/lib/citizenAuth";
import { normalizeEmail, validOtp } from "@/lib/citizenAccountPolicy.mjs";
import { consumeRateLimit } from "@/lib/rateLimit";

function json(body: object, status = 200) { return NextResponse.json(body, { status, headers: privateHeaders }); }
function authClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
export async function GET() {
  try {
    const access = await citizenAccess();
    return renewCitizenSession(access, json({ success: true, ...publicAccount(access) }));
  } catch { return json({ success: false, error: "No se pudo consultar tu cuenta." }, 503); }
}
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const access = await citizenAccess();
    if (body?.action === "logout") {
      await logoutCitizen(access);
      return citizenCookie(json({ success: true }), "", 0);
    }
    if (access.mode === "OFF") return json({ success: false, error: "El registro aún no está habilitado." }, 409);
    const email = normalizeEmail(body?.email);
    if (!email) return json({ success: false, error: "Ingresá un correo electrónico válido." }, 400);
    if (body.action === "send") {
      if (!await consumeRateLimit(request, "citizen-otp-send", 5, 900)) return json({ success: false, error: "Esperá unos minutos antes de pedir otro código." }, 429);
      const { error } = await authClient().auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
      if (error) return json({ success: false, error: "No pudimos enviar el código. Revisá tu correo o intentá más tarde." }, 429);
      return json({ success: true });
    }
    if (body.action === "verify") {
      if (!validOtp(body.code)) return json({ success: false, error: "Ingresá los seis dígitos del código." }, 400);
      if (!await consumeRateLimit(request, "citizen-otp-verify", 12, 900)) return json({ success: false, error: "Demasiados intentos. Esperá unos minutos." }, 429);
      const { data, error } = await authClient().auth.verifyOtp({ email, token: body.code, type: "email" });
      if (error || !data.session || !data.user?.email_confirmed_at || normalizeEmail(data.user.email) !== email) {
        return json({ success: false, error: "Código incorrecto o vencido. Pedí uno nuevo." }, 400);
      }
      const result = await createCitizenSession(email, data.user.id);
      if (result.kind !== "session") return json({ success: false, error: result.kind === "suspended" ? "Tu cuenta está suspendida. Contactá al administrador." : "El registro está deshabilitado." }, 403);
      if (access.tokenHash) await logoutCitizen(access);
      return citizenCookie(json({ success: true, email }), result.token);
    }
    return json({ success: false, error: "Operación inválida." }, 400);
  } catch (error) {
    console.error("[CUENTA] Error procesando sesión:", error instanceof Error ? error.name : "unknown");
    return json({ success: false, error: "Servicio de cuenta temporalmente no disponible." }, 503);
  }
}
