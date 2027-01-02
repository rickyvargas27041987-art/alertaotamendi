"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

declare global {
  interface Window {
    AlertaAndroid?: {
      isNativeAndroid: () => boolean;
      getFcmToken: () => string;
      areNotificationsEnabled: () => boolean;
      savePublicNotificationLocation?: (latitude: number, longitude: number) => void;
      clearPublicNotificationRegistration?: () => void;
    };
  }
}

type PushAlert = { title: string; body: string; reportId?: number | null; channel?: string };

function hasNativeAndroidBridge() {
  try {
    return (
      typeof window !== "undefined" &&
      typeof window.AlertaAndroid?.isNativeAndroid === "function" &&
      window.AlertaAndroid.isNativeAndroid()
    );
  } catch {
    return false;
  }
}

async function getNativeFcmToken() {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    try {
      const token = window.AlertaAndroid?.getFcmToken?.()?.trim() || "";
      if (token.length >= 40) return token;
    } catch {
      // El token puede tardar unos instantes después de iniciar Android.
    }
    await new Promise((resolve) => window.setTimeout(resolve, 300));
  }
  throw new Error("Android todavía no entregó el token FCM.");
}

function vapidKey(value: string) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const raw = window.atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)));
}

type OperationalSession = {
  officerName: string;
  agency: string;
  serviceType: string;
  expiresAt: string;
};

type Zone = { province: string; district: string; locality: string | null };

type Report = {
  id: number;
  category: string;
  description: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
  imageUrl: string | null;
  videoUrl: string | null;
  audioUrl: string | null;
  createdAt: string;
  province: string | null;
  district: string | null;
  locality: string | null;
  aiPriority: string | null;
  aiSummary: string | null;
  operationalState: {
    id: number;
    status: "pending" | "received" | "en_route" | "on_scene" | "finished" | "unavailable";
    officerName: string;
    agency: string;
    receivedAt: string | null;
    enRouteAt: string | null;
    onSceneAt: string | null;
    finishedAt: string | null;
    updatedAt: string;
  } | null;
};

const serviceLabels: Record<string, string> = {
  POLICE: "Policía",
  FIRE: "Bomberos",
  MEDICAL: "Emergencias médicas",
  CIVIL_DEFENSE: "Defensa Civil",
  MUNICIPAL: "Centro / Municipio",
};

const categoryIcon: Record<string, string> = {
  "Delito / Robo": "🚨",
  "Persona sospechosa": "👤",
  "Vehículo sospechoso": "🚗",
  Accidente: "⚠️",
  Incendio: "🔥",
  Emergencia: "🆘",
  "Defensa Civil": "🛡️",
};

const operationalStateLabels: Record<string, string> = {
  pending: "Pendiente",
  received: "Recibido",
  en_route: "En camino",
  on_scene: "En el lugar",
  finished: "Finalizado",
  unavailable: "No disponible",
};

const operationalStateStyles: Record<string, string> = {
  pending: "bg-slate-800 text-slate-300",
  received: "bg-blue-950 text-blue-200",
  en_route: "bg-amber-950 text-amber-200",
  on_scene: "bg-violet-950 text-violet-200",
  finished: "bg-emerald-950 text-emerald-200",
  unavailable: "bg-slate-800 text-slate-400",
};

function reportPriority(report: Report) {
  return report.aiPriority || (["Emergencia", "Delito / Robo"].includes(report.category) ? "critical" : ["Accidente", "Incendio"].includes(report.category) ? "high" : "low");
}

function priorityStyle(report: Report) {
  const priority = reportPriority(report);
  if (priority === "critical") return "border-red-500/60 bg-red-950/30";
  if (priority === "high") return "border-orange-500/50 bg-orange-950/20";
  return "border-slate-700 bg-slate-900";
}

export default function OperationalPage() {
  const [checking, setChecking] = useState(true);
  const [session, setSession] = useState<OperationalSession | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [syncState, setSyncState] = useState<"loading" | "online" | "offline">("loading");
  const [lastSync, setLastSync] = useState("");
  const [filter, setFilter] = useState<"pending" | "active" | "finished" | "all">("all");
  const [code, setCode] = useState("");
  const [officerName, setOfficerName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Report | null>(null);
  const [address, setAddress] = useState("");
  const [pushState, setPushState] = useState<"idle" | "enabling" | "enabled" | "native" | "fallback" | "blocked">("idle");
  const [incomingAlert, setIncomingAlert] = useState<PushAlert | null>(null);
  const requestedReportRef = useRef<number | null>(null);
  const fallbackKnownReportsRef = useRef<Set<number>>(new Set());
  const nativeFcmTokenRef = useRef("");
  const accessGeneration = useRef(0);
  const reportRequest = useRef(0);

  const clearAccess = useCallback((message = "") => {
    accessGeneration.current += 1;
    reportRequest.current += 1;
    setSession(null); setReports([]); setZones([]); setSelected(null); setAddress("");
    setIncomingAlert(null); setPushState("idle"); setSyncState("loading"); setLastSync("");
    setFilter("all"); fallbackKnownReportsRef.current.clear(); nativeFcmTokenRef.current = "";
    requestedReportRef.current = null; setError(message);
  }, []);

  const loadReports = useCallback(async () => {
    const generation = accessGeneration.current;
    const serial = ++reportRequest.current;
    try {
      const response = await fetch("/api/operational/reports", { cache: "no-store" });
      if (generation !== accessGeneration.current) return [];
      if (response.status === 401) {
        clearAccess("Tu acceso venció o fue revocado. Solicitá un código vigente.");
        return [];
      }
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "No se pudieron cargar las alertas.");
      if (generation !== accessGeneration.current || serial !== reportRequest.current) return [];
      const incoming: Report[] = Array.isArray(data.reports) ? data.reports : [];
      setReports(incoming);
      setZones(Array.isArray(data.zones) ? data.zones : []);
      setSyncState("online"); setLastSync(new Date().toLocaleTimeString("es-AR", { hour12: false }));
      setSelected(current => current ? incoming.find(report => report.id === current.id) ?? null : null);
      setIncomingAlert(current => current && !incoming.some(report => report.id === current.reportId) ? null : current);
      const requestedId = Number(new URLSearchParams(window.location.search).get("report"));
      if (Number.isInteger(requestedId) && requestedId > 0 && requestedReportRef.current !== requestedId) {
        const requested = incoming.find(report => report.id === requestedId);
        if (requested) { requestedReportRef.current = requestedId; void openReport(requested); }
      }
      return incoming;
    } catch (err) {
      if (generation === accessGeneration.current && serial === reportRequest.current) {
        setSyncState("offline"); setSelected(null); setIncomingAlert(null);
      }
      throw err;
    }
  }, [clearAccess]);

  const checkSession = useCallback(async () => {
    try {
      const response = await fetch("/api/operational/session", { cache: "no-store" });
      const data = await response.json();
      if (response.status === 401) { clearAccess(); return; }
      if (!response.ok || !data.success) throw new Error("No se pudo verificar el acceso.");
      setSession(data.session);
      await loadReports().catch(() => undefined);
    } catch {
      clearAccess("No se pudo verificar el acceso. Revisá la conexión e intentá nuevamente.");
    } finally {
      setChecking(false);
    }
  }, [loadReports, clearAccess]);

  useEffect(() => {
    const timer = window.setTimeout(() => void checkSession(), 0);
    return () => window.clearTimeout(timer);
  }, [checkSession]);

  useEffect(() => {
    if (!session) return;
    const refresh = () => { if (!document.hidden) void loadReports().catch(() => undefined); };
    const interval = window.setInterval(() => { if (pushState !== "fallback") refresh(); }, 15_000);
    const expiry = window.setTimeout(() => clearAccess("Tu acceso venció. Solicitá el código vigente."), Math.max(0, new Date(session.expiresAt).getTime() - Date.now()));
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => { window.clearInterval(interval); window.clearTimeout(expiry); document.removeEventListener("visibilitychange", refresh); window.removeEventListener("online", refresh); };
  }, [session, loadReports, clearAccess, pushState]);

  useEffect(() => {
    if (!session || !("serviceWorker" in navigator)) return;
    fetch("/api/operational/push", { cache: "no-store" })
      .then((response) => response.json())
      .then(async (data) => {
        if (!data.success || !data.enabled || hasNativeAndroidBridge() || Notification.permission !== "granted") return;
        const registration = await navigator.serviceWorker.getRegistration();
        if (await registration?.pushManager?.getSubscription()) setPushState("enabled");
      })
      .catch(() => undefined);

    const receive = async (event: MessageEvent) => {
      const message = event.data;
      if (message?.type !== "PUSH_ALERT" || message.payload?.channel !== "operational") return;
      const payload = message.payload as PushAlert;
      const fresh = await loadReports().catch(() => []);
      if (!fresh.some(report => report.id === payload.reportId)) return;
      setIncomingAlert(payload);
      navigator.vibrate?.([500, 150, 500, 150, 800]);
      try {
        const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioContextClass) {
          const context = new AudioContextClass();
          for (let index = 0; index < 12; index += 1) {
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            oscillator.connect(gain);
            gain.connect(context.destination);
            oscillator.type = "square";
            oscillator.frequency.value = index % 2 ? 980 : 760;
            const start = context.currentTime + index * 0.5;
            gain.gain.setValueAtTime(0.13, start);
            gain.gain.exponentialRampToValueAtTime(0.01, start + 0.32);
            oscillator.start(start);
            oscillator.stop(start + 0.33);
          }
          window.setTimeout(() => void context.close(), 7000);
        }
      } catch {
        // El sistema operativo mantiene la notificación y vibración si bloquea el audio web.
      }
    };
    navigator.serviceWorker.addEventListener("message", receive);
    return () => navigator.serviceWorker.removeEventListener("message", receive);
  }, [session, loadReports]);

  function triggerInternalOperationalAlert(report: Report) {
    setIncomingAlert({
      title: `${categoryIcon[report.category] || "🚨"} ${report.category === "Delito / Robo" ? "Hurto / Robo / Disturbio" : report.category}`,
      body: report.description,
      reportId: report.id,
      channel: "operational",
    });

    navigator.vibrate?.([500, 150, 500, 150, 800]);

    try {
      const AudioContextClass =
        window.AudioContext ||
        (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

      if (!AudioContextClass) return;

      const context = new AudioContextClass();

      for (let index = 0; index < 10; index += 1) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();

        oscillator.connect(gain);
        gain.connect(context.destination);

        oscillator.type = "square";
        oscillator.frequency.value = index % 2 ? 980 : 760;

        const start = context.currentTime + index * 0.45;
        gain.gain.setValueAtTime(0.13, start);
        gain.gain.exponentialRampToValueAtTime(0.01, start + 0.3);

        oscillator.start(start);
        oscillator.stop(start + 0.31);
      }

      window.setTimeout(() => void context.close(), 6000);
    } catch {
      // Si el navegador bloquea audio automático, el cartel interno sigue visible.
    }
  }

  useEffect(() => {
    if (!session || pushState !== "fallback") return;

    fallbackKnownReportsRef.current = new Set(reports.map((report) => report.id));

    const interval = window.setInterval(async () => {
      try {
        const response = await fetch("/api/operational/reports", { cache: "no-store" });
        const data = await response.json();

        if (!response.ok || !data.success) return;

        const incoming: Report[] = data.reports || [];
        const known = fallbackKnownReportsRef.current;
        const newReports = incoming.filter((report) => !known.has(report.id));

        incoming.forEach((report) => known.add(report.id));
        setReports(incoming);

        if (newReports.length > 0) {
          triggerInternalOperationalAlert(newReports[0]);
        }
      } catch {
        // El refresco general de la página seguirá intentando aunque un ciclo falle.
      }
    }, 12_000);

    return () => window.clearInterval(interval);
  }, [session, pushState, loadReports]);

  const registerNativeOperationalFcm = useCallback(async () => {
    if (!session || !hasNativeAndroidBridge()) return false;

    const allowed = window.AlertaAndroid?.areNotificationsEnabled?.() ?? false;
    if (!allowed) {
      setPushState("blocked");
      setError("Las notificaciones de Alerta OTAM están desactivadas en Android.");
      return false;
    }

    const token = await getNativeFcmToken();
    if (nativeFcmTokenRef.current === token && pushState === "native") {
      return true;
    }

    const response = await fetch("/api/operational/fcm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const data = await response.json().catch(() => null);

    if (!response.ok || !data?.success) {
      throw new Error(data?.error || "No se pudo registrar Android para avisos operativos.");
    }

    nativeFcmTokenRef.current = token;
    setPushState("native");
    setError("");
    return true;
  }, [session, pushState]);

  useEffect(() => {
    if (!session || !hasNativeAndroidBridge()) return;

    void registerNativeOperationalFcm().catch((err: Error) => {
      setError(err.message);
    });

    const interval = window.setInterval(() => {
      void registerNativeOperationalFcm().catch(() => undefined);
    }, 60_000);

    return () => window.clearInterval(interval);
  }, [session, registerNativeOperationalFcm]);

  async function enableOperationalAlerts() {
    setPushState("enabling");
    setError("");
    try {
      if (hasNativeAndroidBridge()) {
        await registerNativeOperationalFcm();
        return;
      }

      if (!("serviceWorker" in navigator) || !("Notification" in window)) {
        fallbackKnownReportsRef.current = new Set(reports.map((report) => report.id));
        setPushState("fallback");
        setError("");
        return;
      }

      const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!publicKey) throw new Error("Falta configurar la clave pública de notificaciones.");

      await navigator.serviceWorker.register("/sw.js");
      const registration = await navigator.serviceWorker.ready;

      if (!registration.pushManager) {
        fallbackKnownReportsRef.current = new Set(reports.map((report) => report.id));
        setPushState("fallback");
        setError("");
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPushState("blocked");
        throw new Error("Los avisos están bloqueados. Habilitalos en los permisos del navegador.");
      }

      const subscription =
        (await registration.pushManager.getSubscription()) ||
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: vapidKey(publicKey),
        }));
      const json = subscription.toJSON();
      const response = await fetch("/api/operational/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: subscription.endpoint, p256dh: json.keys?.p256dh, auth: json.keys?.auth }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "No se pudieron activar los avisos.");
      setPushState("enabled");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron activar los avisos.");
      setPushState((current) => current === "blocked" ? "blocked" : "idle");
    }
  }

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/operational/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, officerName }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "No se pudo habilitar el acceso.");
      setCode("");
      await checkSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo habilitar el acceso.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/operational/session", { method: "DELETE" });
      if (!response.ok) throw new Error("No se pudo confirmar el cierre de sesión.");
      clearAccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cerrar la sesión.");
    } finally { setBusy(false); }
  }

  async function openReport(report: Report) {
    const generation = accessGeneration.current;
    try {
      const access = await fetch("/api/operational/reports", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportId: report.id, action: "view" }),
      });
      if (generation !== accessGeneration.current) return;
      if (access.status === 401) { clearAccess("Tu acceso venció o fue revocado."); return; }
      if (!access.ok) { setError("La alerta ya no está disponible. Actualizá la lista."); return; }
      setSelected(report); setAddress(""); setError("");
    } catch { setError("No se pudo confirmar que la alerta sigue disponible."); return; }
    if (report.latitude !== null && report.longitude !== null) {
      try {
        const response = await fetch(`/api/reverse-geocode?lat=${report.latitude}&lon=${report.longitude}`, { cache: "no-store" });
        const data = await response.json();
        if (generation === accessGeneration.current && data.success) setAddress([data.address, data.area].filter(Boolean).join(" · "));
      } catch { /* La navegación por coordenadas continúa disponible aunque no haya calle. */ }
    }
  }

  async function setOperationalStatus(
    report: Report,
    action: "received" | "en_route" | "on_scene" | "finished"
  ) {
    if (action === "finished" && !window.confirm("¿Confirmás que finalizó la intervención de tu organismo? El reporte seguirá abierto para el centro.")) return;
    setBusy(true);
    setError("");

    try {
      const response = await fetch("/api/operational/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportId: report.id, action }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "No se pudo actualizar el estado operativo.");
      }

      await loadReports();
      setSelected((current) =>
        current && current.id === report.id
          ? { ...current, operationalState: data.state }
          : current
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo actualizar el estado operativo."
      );
    } finally {
      setBusy(false);
    }
  }

  async function navigate(report: Report, app: "google" | "waze") {
    if (report.latitude === null || report.longitude === null) return;
    const generation = accessGeneration.current;
    try {
      const response = await fetch("/api/operational/reports", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportId: report.id, action: "navigate" }),
      });
      if (generation !== accessGeneration.current) return;
      if (response.status === 401) { clearAccess("Tu acceso venció o fue revocado."); return; }
      if (!response.ok) throw new Error("La alerta ya no está disponible.");
      const destination = `${report.latitude},${report.longitude}`;
      window.location.href = app === "waze"
        ? `https://waze.com/ul?ll=${encodeURIComponent(destination)}&navigate=yes`
        : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
    } catch (err) { setError(err instanceof Error ? err.message : "No se pudo verificar la alerta."); }
  }

  if (checking) {
    return <main className="flex min-h-screen items-center justify-center bg-slate-950 text-white"><p className="font-bold text-slate-400">Verificando acceso…</p></main>;
  }

  if (!session) {
    return (
      <main className="min-h-screen bg-slate-950 px-4 py-8 text-white">
        <div className="mx-auto w-full max-w-md">
          <Link href="/" className="text-sm font-bold text-slate-400">← Volver a Alerta OTAM</Link>
          <div className="mt-6 rounded-[32px] border border-cyan-800/60 bg-slate-900 p-6 shadow-2xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-cyan-600 text-3xl">📱</div>
          <p className="mt-5 text-center text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">
           Red Operativa · Acceso temporal
                </p>
          <h1 className="mt-2 text-center text-2xl font-black">
              Acceso móvil operativo
          </h1>
          <p className="mt-2 text-center text-sm leading-5 text-slate-400">
             Ingresá el código entregado por tu organismo y tu nombre.
              La institución y la jurisdicción se asignan automáticamente.
                 </p>

            <form onSubmit={login} className="mt-6 space-y-4">
              <label className="block text-sm font-semibold">Código de 6 dígitos
                <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} className="mt-2 w-full rounded-2xl border border-slate-700 bg-slate-950 p-4 text-center font-mono text-3xl font-black tracking-[0.25em] outline-none focus:border-cyan-500" placeholder="000000" required />
              </label>
              <label className="block text-sm font-semibold">Nombre y apellido
                <input value={officerName} onChange={(event) => setOfficerName(event.target.value)} maxLength={100} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 outline-none focus:border-cyan-500" required />
              </label>
              {error && <div className="rounded-xl border border-red-800 bg-red-950/40 p-3 text-sm text-red-200">{error}</div>}
              <button disabled={busy || code.length !== 6} className="w-full rounded-2xl bg-cyan-600 py-4 font-black hover:bg-cyan-500 disabled:opacity-40">{busy ? "VERIFICANDO…" : "INGRESAR DE FORMA SEGURA"}</button>
            </form>
            <p className="mt-5 text-center text-xs leading-5 text-slate-500">El ingreso queda registrado. El código vence automáticamente y el Centro puede revocar el acceso en cualquier momento.</p>
          </div>
        </div>
      </main>
    );
  }

  const pending = reports.filter(report => !report.operationalState || report.operationalState.status === "pending");
  const active = reports.filter(report => ["received", "en_route", "on_scene"].includes(report.operationalState?.status ?? ""));
  const finished = reports.filter(report => report.operationalState?.status === "finished");
  const rank = (report: Report) => reportPriority(report) === "critical" ? 0 : reportPriority(report) === "high" ? 1 : 2;
  const visibleReports = [...(filter === "pending" ? pending : filter === "active" ? active : filter === "finished" ? finished : reports)]
    .sort((a, b) => Number(a.operationalState?.status === "finished") - Number(b.operationalState?.status === "finished") || rank(a) - rank(b) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const progressOrder = ["pending", "received", "en_route", "on_scene", "finished"];
  const canAdvance = (action: string) => syncState === "online" && !busy && selected &&
    progressOrder.indexOf(selected.operationalState?.status ?? "pending") >= 0 &&
    progressOrder.indexOf(action) > progressOrder.indexOf(selected.operationalState?.status ?? "pending");

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      {incomingAlert && <div className="fixed inset-x-3 top-3 z-[200000] mx-auto max-w-lg animate-pulse rounded-3xl border-2 border-red-400 bg-red-950 p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-widest text-red-300">🚨 Aviso operativo urgente</p><h2 className="mt-2 text-xl font-black">{incomingAlert.title}</h2><p className="mt-2 text-sm text-red-100">{incomingAlert.body}</p></div><button type="button" onClick={() => setIncomingAlert(null)} className="rounded-full bg-black/25 px-3 py-2">✕</button></div>
        <button type="button" onClick={() => { const report = reports.find((item) => item.id === incomingAlert.reportId); if (report) void openReport(report); setIncomingAlert(null); }} className="mt-4 w-full rounded-2xl bg-white py-3 font-black text-red-950">Abrir informe</button>
      </div>}
      <div className="mx-auto w-full max-w-3xl px-4 py-4">
        <header className="sticky top-0 z-20 rounded-3xl border border-slate-800 bg-slate-950/95 p-4 shadow-xl backdrop-blur">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-cyan-300">📱 Acceso móvil activo</p>
              <h1 className="mt-1 text-xl font-black">{session.officerName}</h1>
              <p className="text-xs text-slate-400">{session.agency} · {serviceLabels[session.serviceType] || session.serviceType}</p>
            </div>
            <button type="button" onClick={() => void logout()} disabled={busy} className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-bold">Salir</button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-800 pt-3 text-xs">
            <span className={syncState === "online" ? "font-bold text-emerald-300" : "font-bold text-amber-300"}>{syncState === "online" ? "● En línea" : syncState === "offline" ? "● Sin conexión confirmada" : "● Sincronizando"}</span>
            {lastSync && <span className="text-slate-400">Última: {lastSync}</span>}
            <span className="text-slate-400">Vence {new Date(session.expiresAt).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
          </div>
          <p className="mt-2 text-xs text-slate-300">📍 {zones.map(zone => [zone.locality, zone.district, zone.province].filter(Boolean).join(" · ")).join(" / ") || "Verificando jurisdicción…"}</p>
        </header>

        <section
          className={`mt-4 rounded-2xl border p-4 ${
            pushState === "enabled" || pushState === "native"
              ? "border-emerald-700 bg-emerald-950/20"
              : pushState === "fallback"
              ? "border-cyan-700 bg-cyan-950/20"
              : "border-amber-700 bg-amber-950/20"
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-black">
                {pushState === "native"
                  ? "📲 Avisos nativos Android activados"
                  : pushState === "enabled"
                  ? "🔔 Avisos operativos activados"
                  : pushState === "fallback"
                  ? "📡 Avisos internos activos"
                  : "🔕 Activá los avisos urgentes"}
              </p>

              <p className="mt-1 text-xs leading-5 text-slate-400">
                {pushState === "native"
                  ? "FCM nativo está asociado a esta sesión operativa. Podés recibir avisos aunque la aplicación esté cerrada, siempre que Android permita las notificaciones y el dispositivo tenga conectividad."
                  : pushState === "fallback"
                  ? "Este navegador no admite Push del sistema. Mientras esta pantalla permanezca abierta, Alerta OTAM revisará nuevas alertas automáticamente y mostrará alarma interna, sonido y vibración cuando el dispositivo lo permita."
                  : "Recibirás las alertas de tu servicio correspondientes a esta jurisdicción."}
              </p>

              {pushState === "fallback" && (
                <p className="mt-2 text-xs font-semibold text-cyan-200">
                  Para recibir avisos con la pantalla cerrada, abrí el Acceso Móvil Operativo en Chrome/Edge compatible o instalalo como aplicación.
                </p>
              )}
            </div>

            {pushState !== "enabled" && pushState !== "native" && pushState !== "fallback" && (
              <button
                type="button"
                onClick={() => void enableOperationalAlerts()}
                disabled={pushState === "enabling"}
                className="rounded-xl bg-amber-500 px-4 py-3 text-sm font-black text-slate-950 disabled:opacity-50"
              >
                {pushState === "enabling" ? "Activando…" : "Activar avisos"}
              </button>
            )}
          </div>
        </section>

        <section className="mt-4 flex items-center justify-between gap-3">
          <div><h2 className="text-2xl font-black">Intervenciones</h2><p className="text-xs text-slate-400">Hasta 100 alertas abiertas de las últimas 12 h · actualización cada 15 s</p></div>
          <button type="button" onClick={() => void loadReports().catch((err: Error) => setError(err.message))} className="rounded-xl bg-slate-800 px-3 py-2 text-sm font-bold">↻ Actualizar</button>
        </section>

        {error && <div className="mt-4 rounded-2xl border border-red-800 bg-red-950/40 p-3 text-sm text-red-200">{error}</div>}
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Filtrar intervenciones">
          {([["all", "Todas", reports.length], ["pending", "Pendientes", pending.length], ["active", "En intervención", active.length], ["finished", "Finalizadas", finished.length]] as const).map(([key, label, count]) =>
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`rounded-xl border px-3 py-3 text-left ${filter === key ? "border-cyan-400 bg-cyan-950/70" : "border-slate-800 bg-slate-900"}`}>
              <span className="block text-xl font-black">{count}</span><span className="text-xs font-bold text-slate-300">{label}</span>
            </button>)}
        </div>
        {syncState !== "online" && <div role="status" className="mt-3 rounded-xl border border-amber-700 bg-amber-950/30 p-3 text-sm text-amber-200">No se pudo confirmar el estado actual. Actualizá antes de actuar; no se pueden registrar intervenciones sin conexión.</div>}
        <section className="mt-4 space-y-3">
          {!visibleReports.length && <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center text-slate-300">{syncState !== "online" ? "Esperando datos confirmados." : "No hay alertas en esta sección."}</div>}
          {visibleReports.map((report) => (
            <button key={report.id} type="button" disabled={syncState !== "online"} onClick={() => void openReport(report)} className={`w-full disabled:opacity-60 rounded-3xl border p-4 text-left shadow-lg ${priorityStyle(report)}`}>
              <div className="flex items-start justify-between gap-3">
                <div><p className="font-black">{categoryIcon[report.category] || "📍"} {report.category === "Delito / Robo" ? "Hurto / Robo / Disturbio" : report.category}</p><p className="mt-1 text-xs text-slate-400">#{report.id} · {new Date(report.createdAt).toLocaleString("es-AR")}</p><p className="mt-1 text-xs font-bold">{reportPriority(report) === "critical" ? "🔴 Prioridad crítica" : reportPriority(report) === "high" ? "🟠 Prioridad alta" : "Prioridad normal"}</p></div>
                <span
                  className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${
                    operationalStateStyles[report.operationalState?.status || "pending"]
                  }`}
                >
                  {operationalStateLabels[report.operationalState?.status || "pending"]}
                </span>
              </div>
              <p className="mt-3 line-clamp-2 text-sm text-slate-200">{report.description}</p>
              <p className="mt-2 text-xs text-slate-500">📍 {[report.locality, report.district, report.province].filter(Boolean).join(" · ") || "Ubicación disponible por coordenadas"}</p>
            </button>
          ))}
        </section>
      </div>

      {selected && (
        <div className="fixed inset-0 z-[100000] flex items-end justify-center bg-black/80 p-3 sm:items-center" onClick={() => setSelected(null)}>
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-[28px] border border-slate-700 bg-slate-950 p-5" onClick={(event) => event.stopPropagation()}>
            <div className="flex justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wider text-cyan-300">Alerta #{selected.id}</p><h2 className="mt-1 text-2xl font-black">{categoryIcon[selected.category]} {selected.category === "Delito / Robo" ? "Hurto / Robo / Disturbio" : selected.category}</h2></div><button type="button" onClick={() => setSelected(null)} className="h-9 w-9 rounded-full bg-slate-800">✕</button></div>
            <div className="mt-4 rounded-2xl bg-slate-900 p-4"><p className="text-xs font-bold uppercase text-slate-500">Descripción</p><p className="mt-2 leading-6 text-slate-100">{selected.description}</p></div>
            {selected.aiSummary && <div className="mt-3 rounded-2xl border border-violet-800/50 bg-violet-950/30 p-4"><p className="text-xs font-bold uppercase text-violet-300">Resumen inteligente</p><p className="mt-2 text-sm text-slate-200">{selected.aiSummary}</p></div>}
            <div className="mt-3 rounded-2xl bg-slate-900 p-4"><p className="text-xs font-bold uppercase text-slate-500">Ubicación</p><p className="mt-2 font-semibold">{address || [selected.locality, selected.district, selected.province].filter(Boolean).join(" · ") || "Buscando dirección…"}</p><p className="mt-1 text-xs text-slate-500">{selected.latitude !== null && selected.longitude !== null ? `${selected.latitude.toFixed(6)}, ${selected.longitude.toFixed(6)}` : "Sin coordenadas"}</p></div>
            {(selected.imageUrl || selected.videoUrl || selected.audioUrl) && <div className="mt-3 grid grid-cols-3 gap-2">{selected.imageUrl && <a href={selected.imageUrl} target="_blank" rel="noreferrer" className="rounded-xl bg-slate-800 p-3 text-center text-xs font-bold">📷 Foto</a>}{selected.videoUrl && <a href={selected.videoUrl} target="_blank" rel="noreferrer" className="rounded-xl bg-slate-800 p-3 text-center text-xs font-bold">🎥 Video</a>}{selected.audioUrl && <a href={selected.audioUrl} target="_blank" rel="noreferrer" className="rounded-xl bg-slate-800 p-3 text-center text-xs font-bold">🎙️ Audio</a>}</div>}
            <div className="mt-4 rounded-2xl border border-cyan-800/50 bg-cyan-950/20 p-4">
              <p className="text-xs font-black uppercase tracking-wider text-cyan-300">
                Estado de intervención · {session.agency}
              </p>

              <p className="mt-2 text-sm text-slate-400">
                Estado actual:{" "}
                <span className="font-black text-white">
                  {operationalStateLabels[selected.operationalState?.status || "pending"]}
                </span>
              </p>

              {selected.operationalState && (
                <p className="mt-1 text-xs text-slate-500">
                  Última actualización por {selected.operationalState.officerName} · {selected.operationalState.agency}
                </p>
              )}

              {error && <p role="alert" className="mt-3 rounded-xl bg-red-950/60 p-3 text-sm text-red-200">{error}</p>}
              <p className="mt-3 text-xs text-slate-400">Actualizá según lo ocurrido. Finalizar informa a tu organismo; no cierra el reporte ciudadano.</p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!canAdvance("received")}
                  onClick={() => void setOperationalStatus(selected, "received")}
                  className="rounded-xl bg-blue-600 px-3 py-3 text-sm font-black disabled:opacity-50"
                >
                  ✓ Recibido
                </button>

                <button
                  type="button"
                  disabled={!canAdvance("en_route")}
                  onClick={() => void setOperationalStatus(selected, "en_route")}
                  className="rounded-xl bg-amber-500 px-3 py-3 text-sm font-black text-slate-950 disabled:opacity-50"
                >
                  🚙 En camino
                </button>

                <button
                  type="button"
                  disabled={!canAdvance("on_scene")}
                  onClick={() => void setOperationalStatus(selected, "on_scene")}
                  className="rounded-xl bg-violet-600 px-3 py-3 text-sm font-black disabled:opacity-50"
                >
                  📍 En el lugar
                </button>

                <button
                  type="button"
                  disabled={!canAdvance("finished")}
                  onClick={() => void setOperationalStatus(selected, "finished")}
                  className="rounded-xl bg-emerald-600 px-3 py-3 text-sm font-black disabled:opacity-50"
                >
                  ✔ Finalizado
                </button>
              </div>
            </div>

            {selected.latitude !== null && selected.longitude !== null && <div className="mt-4 grid grid-cols-2 gap-3"><button type="button" disabled={syncState !== "online"} onClick={() => navigate(selected, "google")} className="rounded-2xl bg-blue-600 py-4 font-black">🗺️ Google Maps</button><button type="button" disabled={syncState !== "online"} onClick={() => navigate(selected, "waze")} className="rounded-2xl bg-cyan-600 py-4 font-black">🚙 Waze</button></div>}
            <p className="mt-4 text-xs leading-5 text-amber-200/80">Información reservada para uso operativo. No compartir públicamente ni utilizar fuera de la función autorizada.</p>
          </div>
        </div>
      )}
    </main>
  );
}
