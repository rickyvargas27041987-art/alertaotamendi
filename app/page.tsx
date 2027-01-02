"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import Image from "next/image";
import CommunitySearchGallery from "@/app/components/CommunitySearchGallery";
import { useCitizenNavigation } from "@/app/components/useCitizenNavigation";
import { getOrCreateInstallationId } from "@/lib/citizenInstallation.mjs";
import { brandIcon } from "@/lib/brand";
import { PET_CATEGORY, petValidation, normalizeContact } from "@/lib/petReport.mjs";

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
  for (let attempt = 0; attempt < 12; attempt += 1) {
    try {
      const token = window.AlertaAndroid?.getFcmToken?.()?.trim() || "";
      if (token.length >= 40) return token;
    } catch {
      // El puente puede tardar unos instantes en quedar disponible.
    }

    await new Promise((resolve) => window.setTimeout(resolve, 300));
  }

  throw new Error("No se pudo obtener el token de notificaciones del teléfono.");
}

const categories = [
  { icon: "🚨", title: "Delito / Robo", label: "Hurto / Robo / Disturbio", helper: "Sustracción, intento de robo, peleas o disturbios", color: "bg-red-500" },
  { icon: "👤", title: "Persona sospechosa", label: "Persona sospechosa", helper: "Conducta o presencia que te genera preocupación", color: "bg-orange-500" },
  { icon: "🚗", title: "Vehículo sospechoso", label: "Vehículo sospechoso", helper: "Vehículo en situación inusual o sospechosa", color: "bg-yellow-500" },
  { icon: "⚠️", title: "Accidente", label: "Accidente", helper: "Siniestro vial o situación con personas heridas", color: "bg-blue-500" },
  { icon: "🔥", title: "Incendio", label: "Incendio", helper: "Fuego, humo o riesgo de propagación", color: "bg-purple-500" },
  { icon: "🆘", title: "Emergencia", label: "Emergencia", helper: "Situación urgente que requiere atención inmediata", color: "bg-emerald-500" },
  { icon: "🛡️", title: "Defensa Civil", label: "Defensa Civil", helper: "Postes o cables caídos, árboles, animales sueltos, anegamientos y otros riesgos en la vía pública", color: "bg-cyan-600" },
  { icon: "🐾", title: PET_CATEGORY, label: "Mascotas perdidas", helper: "Avisá si perdiste o encontraste una mascota", color: "bg-teal-600" },
  { icon: "🏥", title: "Centros de salud", label: "Centros de salud", helper: "Hospitales, clínicas, CAPS y centros médicos cerca de tu ubicación", color: "bg-rose-600", utility: true },
];

const IMPORTANT_CATEGORIES = new Set([
  "Delito / Robo",
  "Accidente",
  "Incendio",
  "Emergencia",
]);

type PublicReport = {
  id: number;
  category: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
  createdAt: string;
};

type NearbyToast = {
  id: number;
  title: string;
  body: string;
  important: boolean;
} | null;

type NearbyPharmacy = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  latitude: number;
  longitude: number;
  distanceKm: number;
};

type NearbyPoliceStation = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  latitude: number;
  longitude: number;
  distanceKm: number;
};

type NearbyHealthCenter = {
  id: string;
  name: string;
  kind: string;
  address: string | null;
  phone: string | null;
  openingHours: string | null;
  emergency: boolean;
  latitude: number;
  longitude: number;
  distanceKm: number;
};

function calcularDistanciaKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  return Uint8Array.from([...rawData].map((character) => character.charCodeAt(0)));
}

function getPosition() {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 60_000,
    });
  });
}

function getNotifiedIds() {
  try {
    return new Set<number>(
      JSON.parse(localStorage.getItem("alertas_notificadas") || "[]")
    );
  } catch {
    return new Set<number>();
  }
}

function saveNotifiedId(id: number) {
  const ids = getNotifiedIds();
  ids.add(id);
  localStorage.setItem(
    "alertas_notificadas",
    JSON.stringify(Array.from(ids).slice(-150))
  );
}

function getInstallationLocalityId() {
  const match = window.location.pathname.match(/^\/instalar\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

export default function Home() {
  const [isAndroidApp, setIsAndroidApp] = useState(false);
  const [description, setDescription] = useState("");
  const [citizenAccount, setCitizenAccount] = useState<{mode:"OFF"|"OPTIONAL"|"REQUIRED";account:{email:string}|null}|null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const refresh=()=>fetch("/api/cuenta",{cache:"no-store",signal:controller.signal}).then(r=>r.ok?r.json():null).then(d=>{if(d?.success&&!controller.signal.aborted)setCitizenAccount(d);}).catch(()=>{});
    void refresh();
    window.addEventListener("pageshow",refresh);
    return ()=>{controller.abort();window.removeEventListener("pageshow",refresh);};
  },[]);

  const [petKind, setPetKind] = useState<"lost" | "found">("lost");
  const [petPhone, setPetPhone] = useState("");
  const [civilDefenseType, setCivilDefenseType] = useState("");
  const [sending, setSending] = useState(false);
  const [reportQuota, setReportQuota] = useState<{dailyRemaining:number;monthlyRemaining:number;reviewOnly:boolean;allowed:boolean;message:string} | null>(null);
  const [sendStep, setSendStep] = useState("");
  const [reportLocationStatus, setReportLocationStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [locationMessage, setLocationMessage] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [audio, setAudio] = useState<File | null>(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [notificationChecked, setNotificationChecked] = useState(false);
  const [notificationReminderDismissed, setNotificationReminderDismissed] = useState(false);
  const [notificationPermissionBlocked, setNotificationPermissionBlocked] = useState(false);
  const [pharmaciesLoading, setPharmaciesLoading] = useState(false);
  const [pharmaciesError, setPharmaciesError] = useState("");
  const [nearbyPharmacies, setNearbyPharmacies] = useState<NearbyPharmacy[]>([]);
  const [pharmacySearchRadiusKm, setPharmacySearchRadiusKm] = useState(5);
  const [policeLoading, setPoliceLoading] = useState(false);
  const [policeError, setPoliceError] = useState("");
  const [nearbyPoliceStations, setNearbyPoliceStations] = useState<NearbyPoliceStation[]>([]);
  const [policeSearchRadiusKm, setPoliceSearchRadiusKm] = useState(5);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState("");
  const [nearbyHealthCenters, setNearbyHealthCenters] = useState<NearbyHealthCenter[]>([]);
  const [healthSearchRadiusKm, setHealthSearchRadiusKm] = useState(8);
  const [isRecording, setIsRecording] = useState(false);
  const [nearbyToast, setNearbyToast] = useState<NearbyToast>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const emergencyMenuRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const baselineReadyRef = useRef(false);
  const reportShellRef = useRef<HTMLDivElement | null>(null);
  const sendingRef = useRef(false);
  const recordingBusyRef = useRef(false);
  const reportPositionRef = useRef<GeolocationPosition | null>(null);
  const reportPositionPending = useRef<Promise<GeolocationPosition> | null>(null);
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null);
  const lastReportCategoryRef = useRef("");
  const civilTypeRef = useRef<HTMLSelectElement | null>(null);
  const navigation = useCitizenNavigation(() => sendingRef.current || recordingBusyRef.current || mediaRecorderRef.current?.state === "recording");
  const { view: mainView, category: selected, modal } = navigation.screen;
  const emergencyMenuOpen = modal === "emergency";
  const infoOpen = modal === "info";
  const pharmaciesOpen = modal === "pharmacies";
  const policeOpen = modal === "police";
  const healthOpen = modal === "health";


  // A fixed report layout uses the visible viewport, including Android/ iOS keyboard resizing.
  useEffect(() => {
    if (mainView !== "formulario") return;
    const shell = reportShellRef.current;
    if (!shell) return;
    const viewport = window.visualViewport;
    function syncViewport() {
      if (!shell) return;
      shell.style.setProperty("--report-viewport-height", `${viewport?.height ?? window.innerHeight}px`);
      shell.style.setProperty("--report-viewport-top", `${viewport?.offsetTop ?? 0}px`);
    }
    syncViewport();
    viewport?.addEventListener("resize", syncViewport);
    viewport?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);
    return () => {
      viewport?.removeEventListener("resize", syncViewport);
      viewport?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
    };
  }, [mainView]);

  async function registerAppInstallation(lat?: number, lon?: number) {
    const installationId = getOrCreateInstallationId();
    const platform = hasNativeAndroidBridge() ? "android" : "web";

    await fetch("/api/app-installation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        installationId,
        platform,
        localityId: getInstallationLocalityId(),
        latitude: lat,
        longitude: lon,
      }),
    });
  }

  function showToast(id: number, title: string, body: string, important: boolean) {
    if (getNotifiedIds().has(id)) return;
    saveNotifiedId(id);

    setNearbyToast({ id, title, body, important });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(
      () => setNearbyToast(null),
      important ? 9000 : 5500
    );

    if (important) {
      const sound = new Audio("/alerta_beep.wav");
      sound.volume = 0.85;
      void sound.play().catch(() => undefined);
      if ("vibrate" in navigator) navigator.vibrate([250, 120, 250]);
    }
  }

  async function refreshPushSubscription(lat: number, lon: number) {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return false;

    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!publicKey) throw new Error("Falta NEXT_PUBLIC_VAPID_PUBLIC_KEY.");

    const registration = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const json = subscription.toJSON();
    const response = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: subscription.endpoint,
        p256dh: json.keys?.p256dh,
        auth: json.keys?.auth,
        latitude: lat,
        longitude: lon,
      }),
    });

    if (!response.ok) throw new Error("No se pudo registrar el dispositivo.");
    return true;
  }

  async function refreshNativeFcmSubscription(lat: number, lon: number) {
    if (!hasNativeAndroidBridge()) {
      throw new Error("No se encontró el servicio nativo de notificaciones.");
    }

    const notificationsAllowed =
      window.AlertaAndroid?.areNotificationsEnabled?.() ?? false;

    if (!notificationsAllowed) {
      throw new Error(
        "Las notificaciones están desactivadas para Alerta OTAM en Android."
      );
    }

    const token = await getNativeFcmToken();

    const response = await fetch("/api/fcm/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token,
        latitude: lat,
        longitude: lon,
      }),
    });

    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(
        data?.error || "No se pudo registrar el teléfono para recibir alertas."
      );
    }

    try {
      window.AlertaAndroid?.savePublicNotificationLocation?.(lat, lon);
    } catch {
      // El servidor ya quedó registrado; el respaldo nativo se actualizará al próximo inicio.
    }

    return true;
  }

  async function enableNotifications() {
    setNotificationBusy(true);

    try {
      if (!navigator.geolocation) {
        throw new Error("Este dispositivo no permite geolocalización.");
      }

      const nativeAndroid = hasNativeAndroidBridge();

      if (!nativeAndroid) {
        if (
          !("Notification" in window) ||
          !("serviceWorker" in navigator) ||
          !("PushManager" in window)
        ) {
          throw new Error("Este navegador no admite notificaciones push.");
        }

        const permission = await Notification.requestPermission();

        if (permission !== "granted") {
          throw new Error("Necesitamos permiso para enviarte alertas cercanas.");
        }
      }

      setLocationMessage("📍 Obteniendo ubicación para alertas cercanas…");

      const position = await getPosition();
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;

      setLatitude(lat);
      setLongitude(lon);

      if (nativeAndroid) {
        await refreshNativeFcmSubscription(lat, lon);
      } else {
        await refreshPushSubscription(lat, lon);
      }

      await registerAppInstallation(lat, lon);

      localStorage.setItem("notificationsEnabled", "true");
      setNotificationsEnabled(true);
      setNotificationPermissionBlocked(false);
      setNotificationReminderDismissed(false);
      setIsAndroidApp(nativeAndroid);
      setLocationMessage("✅ Alertas cercanas activadas para tu ubicación.");
      setMessage("🔔 Vas a recibir avisos importantes dentro de un radio de 5 km.");
    } catch (error) {
      const text =
        error instanceof Error
          ? error.message
          : "No se pudieron activar las alertas.";

      setNotificationPermissionBlocked(hasNativeAndroidBridge() ? !(window.AlertaAndroid?.areNotificationsEnabled?.() ?? false) : "Notification" in window && Notification.permission === "denied");
      setMessage(`❌ ${text}`);
    } finally {
      setNotificationBusy(false);
    }
  }

  async function disableNotifications() {
    setNotificationBusy(true);
    try {
      if (hasNativeAndroidBridge()) {
        try {
          window.AlertaAndroid?.clearPublicNotificationRegistration?.();
        } catch {
          // El endpoint igualmente desactiva el token actual.
        }

        const token = await getNativeFcmToken().catch(() => "");
        if (token) {
          await fetch("/api/fcm/unsubscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token }),
          }).catch(() => undefined);
        }
      }

      if ("serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();

        if (subscription) {
          await fetch("/api/push/unsubscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: subscription.endpoint }),
          }).catch(() => undefined);
          await subscription.unsubscribe();
        }
      }

      localStorage.setItem("notificationsEnabled", "false");
      setNotificationsEnabled(false);
      setNotificationReminderDismissed(false);
      setMessage("🔕 Alertas cercanas desactivadas.");
    } finally {
      setNotificationBusy(false);
    }
  }

  async function toggleNotifications() {
    if (notificationBusy) return;
    if (notificationsEnabled) await disableNotifications();
    else await enableNotifications();
  }

  function getReportPosition(force = false): Promise<GeolocationPosition> {
    const cached = reportPositionRef.current;
    if (!force && cached && Date.now() - cached.timestamp <= 60_000) {
      setReportLocationStatus("ready");
      return Promise.resolve(cached);
    }
    if (reportPositionPending.current) return reportPositionPending.current;
    setReportLocationStatus("loading");
    const pending = Promise.resolve().then(async () => {
      try {
        if (!navigator.geolocation) throw new Error("Ubicación no disponible.");
        const position = await getPosition();
        reportPositionRef.current = position;
        setReportLocationStatus("ready");
        return position;
      } catch (error) {
        reportPositionRef.current = null;
        setReportLocationStatus("error");
        throw error;
      } finally {
        reportPositionPending.current = null;
      }
    });
    reportPositionPending.current = pending;
    return pending;
  }

  async function getLocation(force = false) {
    try { await getReportPosition(force); } catch { /* La pantalla permite reintentar. */ }
  }

  useEffect(() => {
    void registerAppInstallation().catch(() => undefined);
  }, []);

  useEffect(() => {
    const nativeAndroid = hasNativeAndroidBridge();
    setIsAndroidApp(nativeAndroid);

    const saved = localStorage.getItem("notificationsEnabled") === "true";
    const allowed = nativeAndroid ? (window.AlertaAndroid?.areNotificationsEnabled?.() ?? false)
      : "Notification" in window && Notification.permission === "granted";
    setNotificationsEnabled(saved && allowed);
    setNotificationPermissionBlocked(nativeAndroid ? !allowed : "Notification" in window && Notification.permission === "denied");
    setNotificationChecked(true);

    if (!saved || !allowed) return;

    if (nativeAndroid) {
      void getPosition()
        .then(async (position) => {
          const lat = position.coords.latitude;
          const lon = position.coords.longitude;

          setLatitude(lat);
          setLongitude(lon);
          setLocationMessage("✅ Alertas cercanas activas.");

          await refreshNativeFcmSubscription(lat, lon);
          await registerAppInstallation(lat, lon);
        })
        .catch(() => {
          setLocationMessage(
            "⚠️ Abrí la ubicación para actualizar las alertas cercanas."
          );
        });

      return;
    }

    if ("Notification" in window && Notification.permission === "granted") {
      void getPosition()
        .then(async (position) => {
          const lat = position.coords.latitude;
          const lon = position.coords.longitude;

          setLatitude(lat);
          setLongitude(lon);
          setLocationMessage("✅ Alertas cercanas activas.");

          await refreshPushSubscription(lat, lon);
          await registerAppInstallation(lat, lon);
        })
        .catch(() => {
          setLocationMessage(
            "⚠️ Abrí la ubicación para actualizar las alertas cercanas."
          );
        });
    }
  }, []);

  useEffect(() => {
    function checkPermission() {
      if (document.hidden) return;
      const native = hasNativeAndroidBridge();
      const allowed = native ? (window.AlertaAndroid?.areNotificationsEnabled?.() ?? false)
        : "Notification" in window && Notification.permission === "granted";
      setNotificationPermissionBlocked(native ? !allowed : "Notification" in window && Notification.permission === "denied");
      if (!allowed) setNotificationsEnabled(false);
    }
    document.addEventListener("visibilitychange", checkPermission);
    window.addEventListener("focus", checkPermission);
    return () => {
      document.removeEventListener("visibilitychange", checkPermission);
      window.removeEventListener("focus", checkPermission);
    };
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    const onMessage = (event: MessageEvent) => {
      if (event.data?.type !== "PUSH_ALERT") return;
      const payload = event.data.payload || {};
      const id = Number(payload.reportId);
      if (!Number.isInteger(id)) return;

      showToast(
        id,
        payload.title || "Alerta OTAM · 🚨 Alerta cercana",
        payload.body || "Se registró una alerta cerca tuyo.",
        payload.priority === "critical" || payload.priority === "high"
      );
    };

    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (!notificationsEnabled || latitude === null || longitude === null) return;

    const currentLatitude = latitude;
    const currentLongitude = longitude;
    let active = true;

    async function checkNearbyAlerts() {
      try {
        const response = await fetch("/api/reports", { cache: "no-store" });
        const data = await response.json();
        if (!active || !data.success || !Array.isArray(data.reports)) return;

        const currentReports: PublicReport[] = data.reports;

        if (!baselineReadyRef.current) {
          currentReports.forEach((report) => saveNotifiedId(report.id));
          baselineReadyRef.current = true;
          return;
        }

        for (const report of currentReports) {
          if (
            getNotifiedIds().has(report.id) ||
            report.category === "Persona sospechosa" ||
            report.category === "Vehículo sospechoso" ||
            report.latitude === null ||
            report.longitude === null ||
            ["resuelta", "descartada"].includes(report.status)
          ) {
            continue;
          }

          const distance = calcularDistanciaKm(
            currentLatitude,
            currentLongitude,
            report.latitude,
            report.longitude
          );

          if (distance <= 5) {
            const important = IMPORTANT_CATEGORIES.has(report.category);
            showToast(
              report.id,
              important ? "Alerta OTAM · 🚨 Alerta cercana" : "Alerta OTAM · ℹ️ Aviso cerca tuyo",
              `${categories.find(category => category.title === report.category)?.label ?? report.category} a aproximadamente ${distance.toFixed(1)} km de tu ubicación.`,
              important
            );
          }
        }
      } catch (error) {
        console.error("Error consultando alertas cercanas:", error);
      }
    }

    void checkNearbyAlerts();
    const interval = window.setInterval(checkNearbyAlerts, 12_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [notificationsEnabled, latitude, longitude]);

  async function openNearbyPharmacies() {
    navigation.openModal("pharmacies");
    setPharmaciesLoading(true);
    setPharmaciesError("");
    setNearbyPharmacies([]);

    try {
      if (!navigator.geolocation) {
        throw new Error("Este dispositivo no permite obtener la ubicación.");
      }

      const position = await getPosition();
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;

      const response = await fetch(
        `/api/pharmacies?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
        { cache: "no-store" }
      );
      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "No se pudieron buscar farmacias cercanas.");
      }

      setNearbyPharmacies(Array.isArray(data.pharmacies) ? data.pharmacies : []);
      setPharmacySearchRadiusKm(Number(data.radiusKm) || 5);
    } catch (error) {
      setPharmaciesError(
        error instanceof Error ? error.message : "No se pudieron buscar farmacias cercanas."
      );
    } finally {
      setPharmaciesLoading(false);
    }
  }

  async function openNearbyPoliceStations() {
    navigation.openModal("police");
    setPoliceLoading(true);
    setPoliceError("");
    setNearbyPoliceStations([]);

    try {
      if (!navigator.geolocation) {
        throw new Error("Este dispositivo no permite obtener la ubicación.");
      }

      const position = await getPosition();
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;

      const response = await fetch(
        `/api/police-stations?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
        { cache: "no-store" }
      );
      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "No se pudieron buscar comisarías cercanas.");
      }

      setNearbyPoliceStations(Array.isArray(data.stations) ? data.stations : []);
      setPoliceSearchRadiusKm(Number(data.radiusKm) || 5);
    } catch (error) {
      setPoliceError(
        error instanceof Error ? error.message : "No se pudieron buscar comisarías cercanas."
      );
    } finally {
      setPoliceLoading(false);
    }
  }

  async function openNearbyHealthCenters() {
    navigation.openModal("health");
    setHealthLoading(true);
    setHealthError("");

    const CACHE_KEY = "alerta_health_centers_cache";
    const CACHE_MAX_AGE_MS = 30 * 60 * 1000;

    function loadCachedCenters(lat: number, lon: number) {
      try {
        const raw = localStorage.getItem(CACHE_KEY);
        if (!raw) return null;

        const cached = JSON.parse(raw);
        if (
          !cached ||
          !Array.isArray(cached.centers) ||
          !Number.isFinite(cached.latitude) ||
          !Number.isFinite(cached.longitude) ||
          !Number.isFinite(cached.savedAt)
        ) {
          return null;
        }

        const age = Date.now() - cached.savedAt;
        const distance = calcularDistanciaKm(
          lat,
          lon,
          cached.latitude,
          cached.longitude
        );

        if (age > CACHE_MAX_AGE_MS || distance > 5) return null;
        return cached;
      } catch {
        return null;
      }
    }

    try {
      if (!navigator.geolocation) {
        throw new Error("Este dispositivo no permite obtener la ubicación.");
      }

      let lat = latitude;
      let lon = longitude;

      if (lat === null || lon === null) {
        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: false,
            timeout: 6000,
            maximumAge: 5 * 60_000,
          });
        });

        lat = position.coords.latitude;
        lon = position.coords.longitude;
        setLatitude(lat);
        setLongitude(lon);
      }

      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 15000);

      try {
        const response = await fetch(
          `/api/health-centers?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
          { cache: "no-store", signal: controller.signal }
        );
        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(
            data.message || "No se pudieron buscar centros de salud cercanos."
          );
        }

        const centers = Array.isArray(data.centers) ? data.centers : [];
        const radiusKm = Number(data.radiusKm) || 8;

        setNearbyHealthCenters(centers);
        setHealthSearchRadiusKm(radiusKm);

        localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({
            centers,
            radiusKm,
            latitude: lat,
            longitude: lon,
            savedAt: Date.now(),
          })
        );
      } finally {
        window.clearTimeout(timer);
      }
    } catch (error) {
      const currentLat = latitude;
      const currentLon = longitude;
      const fallback =
        currentLat !== null && currentLon !== null
          ? loadCachedCenters(currentLat, currentLon)
          : null;

      if (fallback) {
        setNearbyHealthCenters(fallback.centers);
        setHealthSearchRadiusKm(Number(fallback.radiusKm) || 8);
        setHealthError(
          "⚠️ El servicio está lento. Te mostramos la última búsqueda disponible para esta zona."
        );
      } else {
        setNearbyHealthCenters([]);
        setHealthError(
          error instanceof DOMException && error.name === "AbortError"
            ? "La búsqueda tardó demasiado. Tocá Reintentar."
            : error instanceof Error
              ? error.message
              : "No se pudieron buscar centros de salud cercanos."
        );
      }
    } finally {
      setHealthLoading(false);
    }
  }

  async function startRecording() {
    if (recordingBusyRef.current || sendingRef.current || mediaRecorderRef.current?.state === "recording") return;
    recordingBusyRef.current = true;
    setRecordingBusy(true);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMimeType = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
      ].find((type) => MediaRecorder.isTypeSupported(type));

      const recorder = preferredMimeType
        ? new MediaRecorder(stream, { mimeType: preferredMimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      recorder.onstop = () => {
        const mimeType = recorder.mimeType || preferredMimeType || "audio/webm";
        const extension = mimeType.includes("mp4") ? "mp4" : "webm";
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        const file = new File([blob], `audio-${Date.now()}.${extension}`, { type: mimeType });
        if (validateFile(file, 15, "El audio") && file.size > 0) {
          setAudio(file);
          setMessage("");
        }
        setIsRecording(false);
        recordingBusyRef.current = false;
        setRecordingBusy(false);
        recorder.stream.getTracks().forEach((track) => track.stop());
      };

      recorder.onerror = () => {
        recorder.stream.getTracks().forEach((track) => track.stop());
        recordingBusyRef.current = false;
        setRecordingBusy(false);
        setIsRecording(false);
        setMessage("❌ No se pudo grabar el audio. Podés enviar el reporte sin adjuntos.");
      };
      recorder.start();
      setIsRecording(true);
      setRecordingBusy(false);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      recordingBusyRef.current = false;
      setRecordingBusy(false);
      console.error("Error al acceder al micrófono:", error);

      const errorName =
        error instanceof DOMException
          ? error.name
          : error instanceof Error
            ? error.name
            : "Error";

      const errorMessage =
        error instanceof Error
          ? error.message
          : String(error);

      setMessage(
        `❌ Micrófono: ${errorName} — ${errorMessage}`
      );

      setIsRecording(false);
    }
  }

  function stopRecording() {
    const recorder = mediaRecorderRef.current;
    if (recorder?.state === "recording") recorder.stop();
  }

  function validateFile(file: File | null, maxMb: number, label: string) {
    if (!file) return true;
    if (file.size > maxMb * 1024 * 1024) {
      setMessage(`⚠️ ${label} supera el máximo de ${maxMb} MB.`);
      return false;
    }
    return true;
  }

  function chooseEvidence(file: File | undefined, kind: "photo" | "video") {
    if (!file) return;
    const isPhoto = kind === "photo";
    if (!validateFile(file, isPhoto ? 10 : 50, isPhoto ? "La foto" : "El video")) return;
    setMessage("");
    if (isPhoto) setPhoto(file);
    else setVideo(file);
  }

  async function uploadMedia(file: File, folder: string) {
    const authorization = await fetch("/api/media/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        folder,
        fileName: file.name,
        contentType: file.type,
        size: file.size,
      }),
    });
    const permission = await authorization.json().catch(() => null);
    if (!authorization.ok || !permission?.success) {
      throw new Error(permission?.error || "No se pudo autorizar la subida.");
    }
    const { error } = await supabase.storage.from("alertas").uploadToSignedUrl(
      permission.path,
      permission.token,
      file,
      {
      contentType: file.type || undefined,
      }
    );
    if (error) throw error;
    return String(permission.publicUrl);
  }

  async function sendReport() {
    if (sendingRef.current) return;
    if (recordingBusyRef.current) {
      setMessage("⚠️ Terminá de grabar el audio antes de enviar.");
      return;
    }
    if (!selected) {
      setMessage("⚠️ Elegí primero qué está pasando.");
      return;
    }
    if (selected === "Defensa Civil" && !civilDefenseType) {
      setMessage("⚠️ Elegí el tipo de situación de Defensa Civil.");
      civilTypeRef.current?.focus();
      return;
    }
    if (selected === PET_CATEGORY) {
      const problem = petValidation(petKind, description, petPhone, Boolean(photo));
      if (problem) { setMessage("⚠️ " + problem); return; }
      if (!photo || !/^image\/(jpeg|png|webp|heic|heif)$/i.test(photo.type) || photo.size <= 0) { setMessage("⚠️ Elegí una imagen JPG, PNG, WebP o HEIC."); return; }
    }
    if (description.trim().length < 3) {
      setMessage("⚠️ Escribí al menos 3 caracteres sobre la situación.");
      descriptionRef.current?.focus();
      return;
    }
    if (!validateFile(photo, 10, "La foto")) return;
    if (!validateFile(video, 50, "El video")) return;
    if (!validateFile(audio, 15, "El audio")) return;

    sendingRef.current = true;
    setSending(true);
    setMessage("");
    setSendStep("COMPROBANDO LÍMITE…");

    try {
      const installationId = getOrCreateInstallationId();
      // Preflight avoids uploading files for a report that cannot be accepted.
      const preview = await fetch("/api/reports?quota=1&category=" + encodeURIComponent(selected), {
        headers: { "x-otam-installation": installationId }, cache: "no-store",
      });
      const quota = await preview.json().catch(() => null);
      if (!preview.ok || !quota?.success) {
        setMessage("❌ " + (quota?.message || "No se pudo comprobar el límite. Reintentá. Ante peligro inmediato, contactá a los servicios oficiales."));
        return;
      }
      setReportQuota(quota);
      if (!quota.allowed) { setMessage("⚠️ " + quota.message); return; }
      setSendStep("CONFIRMANDO UBICACIÓN…");
      let position: GeolocationPosition;
      try {
        position = await getReportPosition();
      } catch {
        setMessage("❌ No se pudo obtener tu ubicación. Activá el GPS y reintentá.");
        return;
      }
      const reportLatitude = position.coords.latitude;
      const reportLongitude = position.coords.longitude;

      if (photo || video || audio) setSendStep("SUBIENDO ARCHIVOS…");
      const imageUrl = photo ? await uploadMedia(photo, "fotos") : null;
      const videoUrl = video ? await uploadMedia(video, "videos") : null;
      const audioUrl = audio ? await uploadMedia(audio, "audios") : null;
      setSendStep("ENVIANDO REPORTE…");

      const reportDescription =
        selected === "Defensa Civil"
          ? `[Defensa Civil · ${civilDefenseType}] ${description.trim()}`
          : description.trim();

      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: selected,
          installationId,
          description: reportDescription,
          latitude: reportLatitude,
          longitude: reportLongitude,
          imageUrl,
          videoUrl,
          audioUrl,
          ...(selected === PET_CATEGORY ? { petKind, petPhone: normalizeContact(petPhone) } : {}),
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success || !data.report?.id) {
        setMessage(`❌ ${data.message || "No se pudo confirmar el envío del reporte."}`);
        return;
      }

      // A device-storage failure after server acceptance must never look like a failed report.
      try {
        const savedReports: number[] = JSON.parse(localStorage.getItem("mis_reportes") || "[]");
        if (!savedReports.includes(data.report.id)) {
          savedReports.push(data.report.id);
          localStorage.setItem("mis_reportes", JSON.stringify(savedReports.slice(-100)));
        }
      } catch (error) {
        console.warn("Reporte recibido, no se pudo guardar el número en el dispositivo:", error);
      }

      setMessage(data.reviewOnly ? `✅ Urgencia enviada solo al centro para revisión. Sin avisos automáticos. Reporte #${data.report.id}. Ante peligro inmediato, usá los servicios oficiales.` : `✅ Alerta enviada. Número de reporte: #${data.report.id}`);
      setDescription("");
      setPetKind("lost");
      lastReportCategoryRef.current = "";
      setPetPhone("");
      navigation.finishReport();
      setCivilDefenseType("");
      setPhoto(null);
      setVideo(null);
      setAudio(null);
      setReportLocationStatus("idle");
      reportPositionRef.current = null;
      window.scrollTo({ top: 0, behavior: "instant" });
      if (!notificationsEnabled) {
        setLatitude(null);
        setLongitude(null);
        setLocationMessage("");
      }
    } catch (error) {
      console.error("Error enviando alerta:", error);
      setMessage("❌ Error de conexión con el sistema.");
    } finally {
      sendingRef.current = false;
      setSending(false);
      setSendStep("");
    }
  }

  useEffect(() => {
    setReportQuota(null);
    if (mainView !== "formulario" || !selected) return;
    const controller = new AbortController();
    fetch("/api/reports?quota=1&category=" + encodeURIComponent(selected), {
      headers: { "x-otam-installation": getOrCreateInstallationId() },
      cache: "no-store", signal: controller.signal,
    }).then(r => r.ok ? r.json() : null).then(q => {
      if (q?.success && !controller.signal.aborted) setReportQuota(q);
    }).catch(() => {});
    return () => controller.abort();
  }, [mainView, selected]);

  useEffect(() => {
    if (mainView !== "formulario" || !selected) return;
    if (selected !== lastReportCategoryRef.current) {
      if (selected === PET_CATEGORY || lastReportCategoryRef.current === PET_CATEGORY) {
        setDescription(""); setPhoto(null); setVideo(null); setAudio(null); setPetPhone(""); setPetKind("lost");
      }
      lastReportCategoryRef.current = selected;
      setCivilDefenseType("");
      setMessage("");
    }
    void getLocation();
  }, [mainView, selected]);

  const selectedCategory = categories.find((category) => category.title === selected);

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      {nearbyToast && (
        <div
          className={`citizen-safe-banner fixed inset-x-3 top-3 z-[99999] mx-auto max-w-md rounded-2xl border p-4 shadow-2xl backdrop-blur ${
            nearbyToast.important
              ? "border-red-500/70 bg-red-950/95"
              : "border-slate-600 bg-slate-900/95"
          }`}
        >
          <div className="flex items-start gap-3">
            <div className="text-2xl">{nearbyToast.important ? "🚨" : "📍"}</div>
            <div className="min-w-0 flex-1">
              <p className="font-black">{nearbyToast.title}</p>
              <p className="mt-1 text-sm text-slate-200">{nearbyToast.body}</p>
              <button
                onClick={() => (window.location.href = "/mapa")}
                className="mt-3 text-xs font-bold text-white underline underline-offset-4"
              >
                Ver mapa de alertas
              </button>
            </div>
            <button onClick={() => setNearbyToast(null)} className="text-slate-400">✕</button>
          </div>
        </div>
      )}

      {infoOpen && (
        <div
          className="citizen-safe-overlay fixed inset-0 z-[99999] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => navigation.closeModal("info")}
        >
          <div
            className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-3xl border border-slate-700 bg-slate-950 p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-red-300">
                  Información
                </p>
                <h2 className="mt-1 text-2xl font-black">🚨 Alerta OTAM</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Plataforma de prevención, información y alertas comunitarias disponible para cualquier localidad de Argentina.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigation.closeModal("info")}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 text-slate-300"
                aria-label="Cerrar información"
              >
                ✕
              </button>
            </div>

            <div className="mt-5 space-y-3 text-sm leading-5 text-slate-300">
              <div className="rounded-2xl bg-slate-900 p-3">
                <p className="font-bold text-white">📱 Nuevo reporte</p>
                <p className="mt-1">Elegí una categoría, describí qué pasó y confirmá tu ubicación. Adjuntá foto, video o audio si es seguro hacerlo. Las ocho opciones son: Hurto / Robo / Disturbio, Persona sospechosa, Vehículo sospechoso, Accidente, Incendio, Emergencia, Defensa Civil y Mascotas perdidas.</p>
              </div>
              <div className="rounded-2xl border border-amber-500/30 bg-amber-950/25 p-3">
                <p className="font-bold text-white">🛡️ Uso responsable</p>
                <p className="mt-1">Podés enviar hasta 2 reportes normales por día y 5 por mes por cuenta verificada (o instalación mientras el registro sea opcional). Los límites se renuevan a medianoche y al inicio de cada mes (hora argentina). Si ya los alcanzaste, las urgencias reales de robo/disturbio, accidente, incendio o emergencia se reciben solo para revisión del centro, sin avisos automáticos a los vecinos. No envíes reportes inventados ni repetidos.</p>
              </div>
              <div className="rounded-2xl bg-slate-900 p-3">
                <p className="font-bold text-white">🐾 Mascotas perdidas o encontradas</p>
                <p className="mt-1">Elegí si la perdiste o la encontraste. Es obligatorio adjuntar una foto, descripción y teléfono de contacto, que queda reservado para el centro. El sistema puede detectar posibles coincidencias entre mascotas reportadas.</p>
              </div>
              <div className="rounded-2xl bg-slate-900 p-3">
                <p className="font-bold text-white">🔎 Buscados</p>
                <p className="mt-1">Consultá imágenes de mascotas, vehículos y bicicletas de búsquedas autorizadas por el centro de monitoreo cerca de tu ubicación. Solo se muestran publicaciones aprobadas. Si tenés información, enviá un aporte desde la publicación; no persigas ni intervengas.</p>
              </div>
              <div className="rounded-2xl bg-slate-900 p-3">
                <p className="font-bold text-white">🔔 Alertas cercanas</p>
                <p className="mt-1">Activá las notificaciones y el permiso de ubicación desde el inicio. Podés recibir avisos relevantes a hasta 5 km de tu ubicación registrada, incluyendo búsquedas aprobadas y avisos preventivos por coincidencias. La recepción depende de los permisos, conexión y disponibilidad del servicio.</p>
              </div>
              <div className="rounded-2xl bg-slate-900 p-3">
                <p className="font-bold text-white">🗺️ Mapa comunitario</p>
                <p className="mt-1">Consultá alertas públicas recientes de los últimos 30 minutos en un radio de 5 km. Las ubicaciones son aproximadas; no se muestran fotos, datos personales ni todos los reportes recibidos.</p>
              </div>
              <div className="rounded-2xl bg-slate-900 p-3">
                <p className="font-bold text-white">🌦️ Alertas meteorológicas</p>
                <p className="mt-1">Recibí avisos oficiales del Servicio Meteorológico Nacional (SMN) según tu zona cuando estén disponibles. Revisá las recomendaciones y mantené las notificaciones activadas.</p>
              </div>
              <div className="rounded-2xl bg-slate-900 p-3">
                <p className="font-bold text-white">🏥 Servicios útiles</p>
                <p className="mt-1">Buscá centros de salud, farmacias y comisarías cercanas. Consultá sus datos, llamá si hay un teléfono disponible y abrí las indicaciones para llegar. En Emergencias tenés accesos a teléfonos oficiales.</p>
              </div>
              <div className="rounded-2xl bg-slate-900 p-3">
                <p className="font-bold text-white">📋 Mis reportes</p>
                <p className="mt-1">Consultá los números y estados de tus reportes. Con una cuenta verificada podés acceder a los nuevos reportes que enviaste desde otros dispositivos. Conservá el número para identificar tu aviso ante el centro.</p>
              </div>
              <div className="rounded-2xl bg-slate-900 p-3">
                <p className="font-bold text-white">🖥️ Centro de Monitoreo</p>
                <p className="mt-1">Los centros habilitados reciben y gestionan los reportes de su jurisdicción, revisan evidencias y prioridades, coordinan organismos y autorizan publicaciones en Buscados. Los operadores pueden consultar historial y estadísticas.</p>
              </div>
              <div className="rounded-2xl bg-slate-900 p-3">
                <p className="font-bold text-white">🧠 Análisis inteligente</p>
                <p className="mt-1">El sistema ayuda a organizar alertas y detectar posibles coincidencias de mascotas, vehículos o personas en búsqueda. Las coincidencias de personas y vehículos pueden vincular jurisdicciones distintas. Son indicios para revisión humana, no identificaciones concluyentes.</p>
              </div>
              <div className="rounded-2xl border border-amber-500/30 bg-amber-950/25 p-3">
                <p className="font-bold text-white">⚠️ Seguridad y privacidad</p>
                <p className="mt-1">No te expongas, no persigas, no acuses a nadie ni intervengas para obtener imágenes. Salvo la foto obligatoria de mascotas, adjuntar archivos es opcional. Usá datos verídicos y respetá la privacidad de otras personas.</p>
              </div>
              <div className="rounded-2xl border border-amber-500/30 bg-amber-950/25 p-3">
                <p className="font-bold text-white">☎️ Ante peligro inmediato</p>
                <p className="mt-1">Alerta OTAM no reemplaza a Policía, Bomberos, Defensa Civil ni emergencias médicas y no garantiza una respuesta de los organismos. Contactá directamente a los servicios oficiales si necesitás asistencia urgente.</p>
              </div>
              <div className="rounded-2xl bg-slate-900 p-3">
                <p className="font-bold text-white">🇦🇷 Alerta OTAM en todo el país</p>
                <p className="mt-1">La app adapta reportes, servicios y avisos según la ubicación del teléfono. La gestión operativa depende de que exista un centro habilitado para la jurisdicción correspondiente.</p>
              </div>
              <a href="/privacidad" className="block text-center font-bold text-sky-300 underline">Política de privacidad</a>
            </div>

            <button
              type="button"
              onClick={() => navigation.closeModal("info")}
              className="mt-5 w-full rounded-2xl bg-red-500 py-3 font-black transition active:scale-[0.99]"
            >
              Entendido
            </button>

            <p className="mt-4 text-center text-[11px] font-semibold tracking-wider text-slate-600">
              RVS DESARROLLADOR
            </p>
          </div>
        </div>
      )}

      {healthOpen && (
        <div
          className="citizen-safe-overlay fixed inset-0 z-[99999] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => navigation.closeModal("health")}
        >
          <div
            className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-3xl border border-slate-700 bg-slate-950 p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-rose-300">
                  Atención médica cerca tuyo
                </p>
                <h2 className="mt-1 text-2xl font-black">🏥 Centros de salud</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Hospitales, clínicas, CAPS y centros médicos registrados cerca de tu ubicación.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigation.closeModal("health")}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 text-slate-300"
              >
                ✕
              </button>
            </div>

            {healthLoading && (
              <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-900 p-5 text-center">
                <div className="text-3xl">📍</div>
                <p className="mt-2 font-bold">Buscando centros de salud cercanos…</p>
                <p className="mt-1 text-xs text-slate-500">
                  Esperá unos segundos mientras obtenemos tu ubicación.
                </p>
              </div>
            )}

            {!healthLoading && healthError && (
              <div className="mt-5 rounded-2xl border border-red-500/30 bg-red-950/30 p-4">
                <p className="font-bold text-red-200">No pudimos completar la búsqueda</p>
                <p className="mt-1 text-sm text-slate-300">{healthError}</p>
                <button
                  type="button"
                  onClick={() => void openNearbyHealthCenters()}
                  className="mt-3 rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold"
                >
                  Reintentar
                </button>
              </div>
            )}

            {!healthLoading && !healthError && nearbyHealthCenters.length === 0 && (
              <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-900 p-4 text-center">
                <p className="font-bold">No encontramos centros registrados cerca.</p>
                <p className="mt-1 text-xs text-slate-500">
                  La búsqueda se amplió hasta {healthSearchRadiusKm} km.
                </p>
              </div>
            )}

            {!healthLoading && nearbyHealthCenters.length > 0 && (
              <div className="mt-5 space-y-3">
                <p className="text-xs text-slate-500">
                  Mostrando los más cercanos dentro de {healthSearchRadiusKm} km.
                </p>

                {nearbyHealthCenters.map((center) => (
                  <div
                    key={center.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900 p-4"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-xl">
                        🏥
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-black text-white">{center.name}</p>
                        <p className="mt-1 text-xs font-bold text-rose-300">
                          {center.kind} · 📍 A {center.distanceKm.toFixed(1)} km aprox.
                        </p>
                        {center.address && (
                          <p className="mt-1 text-xs leading-5 text-slate-400">{center.address}</p>
                        )}
                        {center.openingHours && (
                          <p className="mt-1 text-xs text-slate-500">🕐 {center.openingHours}</p>
                        )}
                        {center.emergency && (
                          <p className="mt-1 text-xs font-bold text-red-300">
                            🚑 Guardia / emergencia registrada
                          </p>
                        )}
                      </div>
                    </div>

                    <div className={`mt-3 grid gap-2 ${center.phone ? "grid-cols-2" : "grid-cols-1"}`}>
                      {center.phone && (
                        <a
                          href={`tel:${center.phone.replace(/[^+\d]/g, "")}`}
                          className="rounded-xl bg-slate-800 px-3 py-2 text-center text-xs font-bold"
                        >
                          ☎️ Llamar
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          window.open(
                            `https://www.google.com/maps/dir/?api=1&destination=${center.latitude},${center.longitude}`,
                            "_blank",
                            "noopener,noreferrer"
                          )
                        }
                        className="rounded-xl bg-rose-600 px-3 py-2 text-center text-xs font-bold"
                      >
                        🧭 Cómo llegar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-5 rounded-2xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-5 text-amber-100/80">
              ℹ️ Los datos provienen de mapas públicos y pueden no reflejar horarios o teléfonos actualizados.
            </div>
          </div>
        </div>
      )}

      {policeOpen && (
        <div
          className="citizen-safe-overlay fixed inset-0 z-[99999] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => navigation.closeModal("police")}
        >
          <div
            className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-3xl border border-slate-700 bg-slate-950 p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-blue-300">
                  Cerca de tu ubicación
                </p>
                <h2 className="mt-1 text-2xl font-black">👮 Comisarías cercanas</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Se buscan automáticamente usando la ubicación de tu teléfono.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigation.closeModal("police")}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 text-slate-300"
                aria-label="Cerrar comisarías cercanas"
              >
                ✕
              </button>
            </div>

            {policeLoading && (
              <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-900 p-5 text-center">
                <div className="text-3xl">📍</div>
                <p className="mt-2 font-bold">Buscando comisarías cercanas…</p>
                <p className="mt-1 text-xs text-slate-500">Esperá unos segundos mientras obtenemos tu ubicación.</p>
              </div>
            )}

            {!policeLoading && policeError && (
              <div className="mt-5 rounded-2xl border border-red-500/30 bg-red-950/30 p-4">
                <p className="font-bold text-red-200">No pudimos completar la búsqueda</p>
                <p className="mt-1 text-sm text-slate-300">{policeError}</p>
                <button
                  type="button"
                  onClick={() => void openNearbyPoliceStations()}
                  className="mt-3 rounded-xl bg-slate-800 px-4 py-2 text-sm font-bold"
                >
                  Reintentar
                </button>
              </div>
            )}

            {!policeLoading && !policeError && nearbyPoliceStations.length === 0 && (
              <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-900 p-4 text-center">
                <p className="font-bold">No encontramos comisarías registradas cerca.</p>
                <p className="mt-1 text-xs text-slate-500">
                  La búsqueda se amplió hasta {policeSearchRadiusKm} km.
                </p>
              </div>
            )}

            {!policeLoading && nearbyPoliceStations.length > 0 && (
              <div className="mt-5 space-y-3">
                <p className="text-xs text-slate-500">
                  Mostrando las más cercanas dentro de {policeSearchRadiusKm} km.
                </p>

                {nearbyPoliceStations.map((station) => (
                  <div
                    key={station.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900 p-4"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-xl">
                        👮
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-black text-white">{station.name}</p>
                        <p className="mt-1 text-xs font-bold text-blue-300">
                          📍 A {station.distanceKm.toFixed(1)} km aprox.
                        </p>
                        {station.address && (
                          <p className="mt-1 text-xs leading-5 text-slate-400">{station.address}</p>
                        )}
                      </div>
                    </div>

                    <div className={`mt-3 grid gap-2 ${station.phone ? "grid-cols-2" : "grid-cols-1"}`}>
                      {station.phone && (
                        <a
                          href={`tel:${station.phone.replace(/[^+\d]/g, "")}`}
                          className="rounded-xl bg-slate-800 px-3 py-2 text-center text-xs font-bold"
                        >
                          ☎️ Llamar
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          window.open(
                            `https://www.google.com/maps/dir/?api=1&destination=${station.latitude},${station.longitude}`,
                            "_blank",
                            "noopener,noreferrer"
                          )
                        }
                        className="rounded-xl bg-blue-600 px-3 py-2 text-center text-xs font-bold"
                      >
                        🧭 Cómo llegar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-5 rounded-2xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-5 text-amber-100/80">
              ℹ️ Esta opción muestra dependencias policiales registradas en mapas públicos. Ante una emergencia inmediata, utilizá el 911.
            </div>

            <p className="mt-4 text-center text-[11px] font-semibold tracking-wider text-slate-600">
              RVS DESARROLLADOR
            </p>
          </div>
        </div>
      )}

      {pharmaciesOpen && (
        <div
          className="citizen-safe-overlay fixed inset-0 z-[99999] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => navigation.closeModal("pharmacies")}
        >
          <div
            className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-3xl border border-slate-700 bg-slate-950 p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Cerca de tu ubicación
                </p>
                <h2 className="mt-1 text-2xl font-black"><span className="text-emerald-400">✚</span> Farmacias cercanas</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Se buscan automáticamente usando la ubicación de tu teléfono.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigation.closeModal("pharmacies")}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 text-slate-300"
                aria-label="Cerrar farmacias cercanas"
              >
                ✕
              </button>
            </div>

            {pharmaciesLoading && (
              <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-900 p-5 text-center">
                <div className="text-3xl">📍</div>
                <p className="mt-2 font-bold">Buscando farmacias cercanas…</p>
                <p className="mt-1 text-xs text-slate-500">Esperá unos segundos mientras obtenemos tu ubicación.</p>
              </div>
            )}

            {!pharmaciesLoading && pharmaciesError && (
              <div className="mt-5 rounded-2xl border border-red-500/30 bg-red-950/30 p-4">
                <p className="font-bold text-red-200">No pudimos completar la búsqueda</p>
                <p className="mt-1 text-sm text-slate-300">{pharmaciesError}</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void openNearbyPharmacies()}
                    className="rounded-xl bg-red-500 px-4 py-2 text-sm font-black text-white"
                  >
                    Reintentar
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      window.open(
                        "https://www.google.com/maps/search/?api=1&query=farmacias",
                        "_blank",
                        "noopener,noreferrer"
                      )
                    }
                    className="rounded-xl border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-black text-white"
                  >
                    Google Maps
                  </button>
                </div>
              </div>
            )}

            {!pharmaciesLoading && !pharmaciesError && nearbyPharmacies.length === 0 && (
              <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-900 p-4 text-center">
                <p className="font-bold">No encontramos farmacias registradas cerca.</p>
                <p className="mt-1 text-xs text-slate-500">
                  La búsqueda se amplió hasta {pharmacySearchRadiusKm} km.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    window.open(
                      "https://www.google.com/maps/search/?api=1&query=farmacias",
                      "_blank",
                      "noopener,noreferrer"
                    )
                  }
                  className="mt-3 w-full rounded-xl border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-black text-white"
                >
                  Buscar en Google Maps
                </button>
              </div>
            )}

            {!pharmaciesLoading && nearbyPharmacies.length > 0 && (
              <div className="mt-5 space-y-3">
                <p className="text-xs text-slate-500">
                  Mostrando las más cercanas dentro de {pharmacySearchRadiusKm} km.
                </p>

                {nearbyPharmacies.map((pharmacy) => (
                  <div
                    key={pharmacy.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900 p-4"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-2xl font-black text-emerald-400">
                        ✚
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-black text-white">{pharmacy.name}</p>
                        <p className="mt-1 text-xs font-bold text-emerald-300">
                          📍 A {pharmacy.distanceKm.toFixed(1)} km aprox.
                        </p>
                        {pharmacy.address && (
                          <p className="mt-1 text-xs leading-5 text-slate-400">{pharmacy.address}</p>
                        )}
                      </div>
                    </div>

                    <div className={`mt-3 grid gap-2 ${pharmacy.phone ? "grid-cols-2" : "grid-cols-1"}`}>
                      {pharmacy.phone && (
                        <a
                          href={`tel:${pharmacy.phone.replace(/[^+\d]/g, "")}`}
                          className="rounded-xl bg-slate-800 px-3 py-2 text-center text-xs font-bold"
                        >
                          ☎️ Llamar
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          window.open(
                            `https://www.google.com/maps/dir/?api=1&destination=${pharmacy.latitude},${pharmacy.longitude}`,
                            "_blank",
                            "noopener,noreferrer"
                          )
                        }
                        className="rounded-xl bg-emerald-600 px-3 py-2 text-center text-xs font-bold"
                      >
                        🧭 Cómo llegar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-5 rounded-2xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-5 text-amber-100/80">
              ℹ️ Esta opción muestra farmacias cercanas registradas en mapas públicos. No indica necesariamente cuál está de turno ni garantiza horarios de atención.
            </div>

            <p className="mt-4 text-center text-[11px] font-semibold tracking-wider text-slate-600">
              RVS DESARROLLADOR
            </p>
          </div>
        </div>
      )}

      <div ref={reportShellRef} className={mainView === "formulario" ? "citizen-report-shell" : "mx-auto max-w-md px-4 pb-10 sm:px-5"}>
        {mainView === "formulario" ? (
          <header className="citizen-report-top">
            <button type="button" aria-label="Volver a categorías" title="Cambiar categoría"
              disabled={sending || isRecording || recordingBusy}
              onClick={() => {
                if (sendingRef.current || recordingBusyRef.current) return;
                navigation.back(); setCivilDefenseType(""); setMessage("");
                window.scrollTo({ top: 0, behavior: "instant" });
              }}
              className="citizen-report-back rounded-xl border border-slate-700 bg-slate-900 font-black disabled:opacity-50">←</button>
            <h1 className="min-w-0 flex-1 text-base font-black leading-tight">{selectedCategory?.icon} {selectedCategory?.label ?? selected}</h1>
            <button type="button" onClick={() => navigation.openModal("emergency")}
              className="citizen-report-call rounded-xl border border-red-500/45 bg-red-950/40 px-2 text-xs font-bold text-red-100">☎ Emergencias</button>
          </header>
        ) : <header className="citizen-safe-header sticky top-0 z-30 -mx-4 flex items-center justify-between border-b border-slate-900 bg-slate-950/90 px-4 py-4 backdrop-blur sm:-mx-5 sm:px-5">
          <button
            type="button"
            onClick={() => {
              if (mainView !== "inicio") {
                navigation.back();
                setCivilDefenseType("");
                setMessage("");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }
            }}
            className="flex items-center gap-2 text-left"
            aria-label="Volver al inicio"
          >
            <Image src={brandIcon("siren", 192)} width={44} height={44} alt="" className="shrink-0 rounded-xl shadow-lg shadow-red-950/40" />
            <div>
              <h1 className="text-xl font-black tracking-tight">ALERTA OTAM</h1>
              <p className="text-xs text-slate-500">Comunidad conectada</p>
            </div>
          </button>

          <button
            onClick={() => void toggleNotifications()}
            disabled={notificationBusy}
            className={`flex h-11 w-11 items-center justify-center rounded-full border text-xl transition disabled:opacity-50 ${
              notificationsEnabled
                ? "border-yellow-400 bg-yellow-500 text-slate-950"
                : "border-slate-700 bg-slate-900"
            }`}
            title={notificationsEnabled ? "Desactivar alertas cercanas" : "Activar alertas cercanas"}
          >
            {notificationBusy ? "…" : notificationsEnabled ? "🔔" : "🔕"}
          </button>
        </header>}

        {mainView === "inicio" && (
          <>
            <section className="pt-3">
              <h2 className="text-xl font-black leading-tight">¿Qué necesitás hacer?</h2>
              {citizenAccount && (citizenAccount.mode !== "OFF" || citizenAccount.account) && <a href="/cuenta" className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm">
                <span className="min-w-0"><b className="block text-cyan-100">{citizenAccount.account ? "✓ Mi cuenta verificada" : "👤 Ingresar con correo"}</b><span className="block truncate text-xs text-slate-400">{citizenAccount.account?.email || (citizenAccount.mode==="REQUIRED"?"Necesario para enviar reportes":"Registrate para guardar tu historial")}</span></span><span className="text-cyan-300">›</span>
              </a>}
            </section>

            <section className="mt-3 space-y-2">
              <button
                type="button"
                onClick={() => {
                  if (citizenAccount?.mode === "REQUIRED" && !citizenAccount.account) { window.location.href="/cuenta"; return; }
                  setCivilDefenseType("");
                  setMessage("");
                  navigation.openView("alertas");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="relative w-full overflow-hidden rounded-2xl border-2 border-red-500 bg-[#020305] p-3 text-left shadow-[0_0_5px_rgba(255,35,55,0.95),0_0_15px_rgba(255,20,45,0.82),0_0_30px_rgba(255,0,35,0.38),inset_0_1px_0_rgba(255,255,255,0.10),inset_0_-2px_0_rgba(120,0,15,0.48)] transition-all active:translate-y-[2px] active:scale-[0.99]"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-red-500 text-2xl shadow-lg shadow-red-950/50">🚨</div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xl font-black text-white">NUEVO REPORTE</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">Informá rápidamente una situación y enviá tu ubicación.</p>
                  </div>
                  <span className="text-2xl text-red-300">›</span>
                </div>
              </button>

              {notificationChecked && !notificationsEnabled && !notificationReminderDismissed && (
                <aside className="rounded-2xl border border-amber-400/40 bg-amber-950/35 p-3 text-amber-100" aria-label="Recordatorio de notificaciones">
                  <div className="flex items-start gap-2">
                    <span aria-hidden="true" className="text-xl">🔕</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-black">Activá las alertas cercanas</p>
                      <p className="mt-1 text-xs leading-5">{notificationPermissionBlocked ? "Habilitá las notificaciones de Alerta OTAM en los ajustes del teléfono o navegador y luego activalas acá." : "Recibí avisos importantes y meteorológicos. La campanita está desactivada."}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button type="button" disabled={notificationBusy} onClick={() => void enableNotifications()} className="min-h-10 rounded-xl bg-amber-400 px-3 text-xs font-black text-slate-950 disabled:opacity-50">{notificationBusy ? "Activando…" : "Activar alertas"}</button>
                        <button type="button" onClick={() => setNotificationReminderDismissed(true)} className="min-h-10 px-2 text-xs font-semibold text-amber-100">Ahora no</button>
                      </div>
                      {message && <p role="status" className="mt-2 text-xs">{message}</p>}
                    </div>
                  </div>
                </aside>
              )}
              <button
                type="button"
                onClick={() => (window.location.href = "/mapa")}
                className="w-full rounded-2xl border border-sky-400/50 bg-gradient-to-b from-sky-500/20 to-sky-950/50 p-3 text-left shadow-[0_4px_0_rgba(3,105,161,0.35),0_10px_20px_rgba(0,0,0,0.25)] transition-all active:translate-y-[2px]"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-sky-500/20 text-2xl">🗺️</div>
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-black text-sky-100">Ver mapa</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">Consultá las alertas y situaciones recientes de la zona.</p>
                  </div>
                  <span className="text-2xl text-sky-300">›</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => (window.location.href = "/mis-reportes")}
                className="w-full rounded-2xl border border-amber-400/50 bg-gradient-to-b from-amber-500/20 to-amber-950/40 p-3 text-left shadow-[0_4px_0_rgba(180,83,9,0.35),0_10px_20px_rgba(0,0,0,0.25)] transition-all active:translate-y-[2px]"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-500/20 text-2xl">📋</div>
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-black text-amber-100">Mis reportes</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">Revisá tus alertas y el historial de tu cuenta o dispositivo.</p>
                  </div>
                  <span className="text-2xl text-amber-300">›</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  navigation.openView("servicios");
                  setMessage("");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="w-full rounded-2xl border border-emerald-400/45 bg-gradient-to-b from-emerald-500/18 to-emerald-950/45 p-3 text-left shadow-[0_4px_0_rgba(5,150,105,0.32),0_10px_20px_rgba(0,0,0,0.25)] transition-all active:translate-y-[2px]"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-2xl">🏥</div>
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-black text-emerald-100">Servicios útiles</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">Centros de salud, farmacias y comisarías cercanas.</p>
                  </div>
                  <span className="text-2xl text-emerald-300">›</span>
                </div>
              </button>
            </section>

            {message && !(notificationChecked && !notificationsEnabled && !notificationReminderDismissed) && (
              <div className="mt-4 rounded-2xl border border-slate-700 bg-slate-900 p-4 text-center text-sm font-semibold">{message}</div>
            )}

            <CommunitySearchGallery accountRequired={citizenAccount?.mode==="REQUIRED" && !citizenAccount.account} latitude={latitude} longitude={longitude} detailId={modal === "search" ? navigation.screen.detailId ?? null : null} onOpen={id => navigation.openModal("search", id)} onClose={() => navigation.closeModal("search")} />
            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs">
              <span>Alertas cercanas · 5 km</span><span className={notificationsEnabled ? "text-emerald-300 font-bold" : "text-slate-400"}>{notificationChecked ? notificationsEnabled ? "🔔 Activas" : "🔕 Desactivadas" : "Comprobando…"}</span>
            </div>

            <section className="mt-3 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => navigation.openModal("info")}
                className="rounded-2xl border border-sky-400/40 bg-sky-950/35 px-4 py-3 text-sm font-bold text-sky-100 transition active:scale-[0.98]"
              >
                ⓘ Cómo funciona
              </button>
              <button
                type="button"
                onClick={() => (window.location.href = "/operativo")}
                className="rounded-2xl border border-cyan-400/35 bg-cyan-950/35 px-4 py-3 text-sm font-bold text-cyan-100 transition active:scale-[0.98]"
              >
                🛡️ Acceso operativo
              </button>
            </section>

          </>
        )}

        {mainView === "servicios" && (
          <>
            <section className="pt-6">
              <button
                type="button"
                onClick={() => {
                  navigation.back();
                  setMessage("");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-300"
              >
                ← Volver al inicio
              </button>
              <h2 className="mt-4 text-3xl font-black">Servicios útiles</h2>
              <p className="mt-2 text-sm leading-6 text-slate-400">
                Elegí qué necesitás encontrar cerca de tu ubicación.
              </p>
            </section>

            <section className="mt-6 space-y-3">
              <button
                type="button"
                onClick={() => void openNearbyHealthCenters()}
                className="w-full rounded-3xl border border-rose-400/45 bg-rose-950/30 p-5 text-left transition active:scale-[0.99]"
              >
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 text-3xl">🏥</div>
                  <div className="flex-1">
                    <p className="text-lg font-black">Centros de salud</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">Hospitales, clínicas, CAPS y centros médicos cercanos.</p>
                  </div>
                  <span className="text-2xl text-rose-300">›</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => void openNearbyPharmacies()}
                className="w-full rounded-3xl border border-emerald-400/45 bg-emerald-950/30 p-5 text-left transition active:scale-[0.99]"
              >
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-3xl font-black text-emerald-300">✚</div>
                  <div className="flex-1">
                    <p className="text-lg font-black">Farmacias cercanas</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">Buscá farmacias registradas próximas a tu ubicación.</p>
                  </div>
                  <span className="text-2xl text-emerald-300">›</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => void openNearbyPoliceStations()}
                className="w-full rounded-3xl border border-blue-400/45 bg-blue-950/30 p-5 text-left transition active:scale-[0.99]"
              >
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-500/15 text-3xl">👮</div>
                  <div className="flex-1">
                    <p className="text-lg font-black">Comisarías cercanas</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">Encontrá dependencias policiales y cómo llegar.</p>
                  </div>
                  <span className="text-2xl text-blue-300">›</span>
                </div>
              </button>
            </section>

            <div className="mt-6 rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4 text-xs leading-5 text-amber-100/80">
              ☎️ Ante una emergencia inmediata o peligro actual, utilizá los servicios oficiales correspondientes.
            </div>
          </>
        )}

        {mainView === "alertas" && (
          <>
            <section className="pt-3">
              <button
                type="button"
                onClick={() => {
                  navigation.back();
                  setCivilDefenseType("");
                  setMessage("");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-300"
              >
                ← Volver al inicio
              </button>
              <h2 className="mt-2 text-xl font-black leading-tight">¿Qué está pasando?</h2>
            </section>

            {message && <div role="status" className="mt-3 rounded-xl border border-emerald-600/50 bg-slate-900 p-3 text-sm font-bold">{message}</div>}
            <section className="mt-3 grid grid-cols-2 gap-2">
              {categories.filter((category) => !category.utility).map((category) => (
                <button
                  key={category.title}
                  onClick={() => {
                    if (category.title !== lastReportCategoryRef.current && (category.title === PET_CATEGORY || lastReportCategoryRef.current === PET_CATEGORY)) { setDescription(""); setPhoto(null); setVideo(null); setAudio(null); setPetPhone(""); setPetKind("lost"); }
                    lastReportCategoryRef.current = category.title;
                    setCivilDefenseType("");
                    setMessage("");
                    navigation.openView("formulario", category.title);
                    window.scrollTo({ top: 0, behavior: "instant" });
                  }}
                  className="relative min-h-[94px] overflow-hidden rounded-2xl border-2 border-red-500 bg-[#020305] p-3 text-left shadow-[0_0_4px_rgba(255,35,55,0.90),0_0_12px_rgba(255,20,45,0.78),0_0_24px_rgba(255,0,35,0.34),inset_0_1px_0_rgba(255,255,255,0.08),inset_0_-2px_0_rgba(120,0,15,0.42)] transition-all duration-150 before:pointer-events-none before:absolute before:inset-x-3 before:top-0 before:h-10 before:rounded-full before:bg-gradient-to-b before:from-white/10 before:to-transparent before:blur-md hover:border-red-400 active:translate-y-[2px] active:scale-[0.985]"
                >
                  <div className={`mb-2 flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 ${category.color} text-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_3px_8px_rgba(0,0,0,0.28)]`}>
                    {category.icon}
                  </div>
                  <p className="text-sm font-black text-white">{category.label ?? category.title}</p>
                  <p className="mt-1 text-[11px] leading-4 text-slate-400">{category.helper}</p>
                </button>
              ))}
            </section>


          </>
        )}

        {mainView === "formulario" && selected && (
          <>
            <div className="citizen-report-body">
              <div className="citizen-report-fields rounded-2xl border border-slate-800 bg-slate-900">
                <div className="rounded-xl border border-slate-700 bg-slate-950 p-2.5 text-xs text-slate-300" aria-live="polite">
                  <p className="font-bold text-white">Uso responsable · 2 por día / 5 por mes</p>
                  {citizenAccount?.mode === "REQUIRED" && !citizenAccount.account && <a href="/cuenta" className="mt-2 block rounded-lg bg-sky-900 p-2 text-center font-bold text-sky-100">Ingresar con correo para reportar</a>}
                  {reportQuota && <p className="mt-1">Disponibles: {reportQuota.dailyRemaining} hoy · {reportQuota.monthlyRemaining} este mes.</p>}
                  {reportQuota?.message && <p className="mt-1 text-amber-200">{reportQuota.message}</p>}
                </div>
                {selected === PET_CATEGORY && (
                  <div className="grid grid-cols-2 gap-2" aria-label="Tipo de reporte de mascota">
                    {(["lost", "found"] as const).map(kind => <button key={kind} type="button" disabled={sending} aria-pressed={petKind === kind} onClick={() => setPetKind(kind)}
                      className={`min-h-11 rounded-xl border px-2 text-xs font-bold ${petKind === kind ? "border-teal-400 bg-teal-950 text-teal-100" : "border-slate-700 bg-slate-950 text-slate-300"}`}>
                      {kind === "lost" ? "La perdí" : "La encontré"}
                    </button>)}
                  </div>
                )}
                {selected === "Defensa Civil" && (
                  <div>
                    <label htmlFor="civil-type" className="block text-sm font-bold text-cyan-100">Tipo de situación</label>
                    <select id="civil-type" ref={civilTypeRef} disabled={sending}
                      value={civilDefenseType} onChange={(event) => setCivilDefenseType(event.target.value)}
                      className="mt-1 w-full rounded-xl border border-cyan-800/60 bg-slate-950 px-3 py-2 text-base text-white outline-none focus:border-cyan-500">
                      <option value="">Elegí una opción</option>
                      <option value="Poste o cable caído">Poste o cable caído</option>
                      <option value="Árbol o rama caída">Árbol o rama caída</option>
                      <option value="Animal suelto">Animal suelto</option>
                      <option value="Anegamiento o inundación">Anegamiento o inundación</option>
                      <option value="Riesgo estructural">Riesgo estructural</option>
                      <option value="Obstáculo o peligro en la vía pública">Obstáculo o peligro en la vía pública</option>
                      <option value="Otro">Otro</option>
                    </select>
                  </div>
                )}
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="report-description" className="text-sm font-bold">{selected === PET_CATEGORY ? "Descripción obligatoria" : "¿Qué está pasando?"}</label>
                    <span className="text-xs text-slate-400 tabular-nums">{description.length}/1000</span>
                  </div>
                  <textarea id="report-description" ref={descriptionRef} value={description} disabled={sending}
                    maxLength={1000} onChange={(e) => setDescription(e.target.value)}
                    placeholder={selected === PET_CATEGORY ? "Nombre, especie, pelaje, collar y lugar donde se perdió o encontró…" : selected === "Delito / Robo" ? "Contá brevemente qué pasó: hurto, robo, pelea o disturbio…" : "Describí brevemente lo que está pasando…"}
                    className="citizen-report-description mt-1 w-full resize-none rounded-xl border border-slate-700 bg-slate-950 p-2.5 text-base outline-none placeholder:text-slate-500 focus:border-red-500" />
                </div>

                {selected === PET_CATEGORY && <div>
                  <label htmlFor="pet-phone" className="text-sm font-bold">Teléfono de contacto (obligatorio)</label>
                  <input id="pet-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={40} required value={petPhone} disabled={sending} onChange={e => setPetPhone(e.target.value)} placeholder="Código de área + número" className="mt-1 min-h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-base outline-none focus:border-teal-400" />
                  <p className="mt-1 text-xs text-slate-400">Solo el centro autorizado verá tu teléfono. No lo incluyas en la descripción ni en la foto.</p>
                </div>}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-950 p-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-bold">📍 {selected === PET_CATEGORY ? "Tu ubicación actual" : "Ubicación"}</p>
                    <p role="status" className={`mt-0.5 text-xs ${reportLocationStatus === "ready" ? "text-emerald-300" : reportLocationStatus === "error" ? "text-amber-300" : "text-slate-400"}`}>
                      {reportLocationStatus === "loading" ? "Buscando tu ubicación…" : reportLocationStatus === "ready" ? "Ubicación confirmada" : reportLocationStatus === "error" ? "No disponible. Activá el GPS." : "Se confirma al enviar"}
                    </p>
                  </div>
                  <button type="button" disabled={sending || reportLocationStatus === "loading"}
                    onClick={() => void getLocation(true)}
                    className="min-h-11 shrink-0 rounded-xl bg-slate-800 px-3 text-xs font-bold disabled:opacity-50">
                    {reportLocationStatus === "ready" ? "Actualizar" : reportLocationStatus === "error" ? "Reintentar" : "Obtener"}
                  </button>
                </div>

                <div>
                  <p className="text-sm font-bold">{selected === PET_CATEGORY ? "Foto obligatoria · Video y audio opcionales" : <>Adjuntos <span className="font-normal text-slate-400">(opcionales)</span></>}</p>
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                    <label className={`citizen-evidence-control rounded-xl border text-center font-semibold focus-within:outline focus-within:outline-cyan-400 ${photo ? "border-emerald-500/60 bg-emerald-950/40 text-emerald-200" : "border-slate-700 bg-slate-800"} ${sending ? "opacity-50" : "cursor-pointer"}`}>
                      📷 {photo ? "Foto ✓" : "Foto"}
                      <input aria-label="Adjuntar foto" type="file" accept="image/*" capture={selected === PET_CATEGORY ? undefined : "environment"} disabled={sending} className="sr-only" onChange={(e) => { chooseEvidence(e.target.files?.[0], "photo"); e.currentTarget.value = ""; }} />
                    </label>
                    <label className={`citizen-evidence-control rounded-xl border text-center font-semibold focus-within:outline focus-within:outline-cyan-400 ${video ? "border-emerald-500/60 bg-emerald-950/40 text-emerald-200" : "border-slate-700 bg-slate-800"} ${sending ? "opacity-50" : "cursor-pointer"}`}>
                      🎥 {video ? "Video ✓" : "Video"}
                      <input aria-label="Adjuntar video" type="file" accept="video/*" capture="environment" disabled={sending} className="sr-only" onChange={(e) => { chooseEvidence(e.target.files?.[0], "video"); e.currentTarget.value = ""; }} />
                    </label>
                    <button type="button" disabled={sending || recordingBusy}
                      onClick={() => { if (isRecording) stopRecording(); else void startRecording(); }}
                      className={`citizen-evidence-control rounded-xl border font-semibold disabled:opacity-50 ${isRecording ? "border-red-400 bg-red-700" : audio ? "border-emerald-500/60 bg-emerald-950/40 text-emerald-200" : "border-slate-700 bg-slate-800"}`}>
                      {isRecording ? "⏹ Detener" : recordingBusy ? "Esperá…" : audio ? "🎙 Audio ✓" : "🎙 Audio"}
                    </button>
                  </div>
                  {(photo || video || audio) && <div className="mt-1 flex flex-wrap gap-1">
                    {photo && <button type="button" disabled={sending} onClick={() => { setPhoto(null); setMessage(""); }} className="min-h-11 rounded-lg px-2 text-xs text-slate-300">✕ Quitar foto</button>}
                    {video && <button type="button" disabled={sending} onClick={() => { setVideo(null); setMessage(""); }} className="min-h-11 rounded-lg px-2 text-xs text-slate-300">✕ Quitar video</button>}
                    {audio && <button type="button" disabled={sending || isRecording || recordingBusy} onClick={() => { setAudio(null); setMessage(""); }} className="min-h-11 rounded-lg px-2 text-xs text-slate-300">✕ Quitar audio</button>}
                  </div>}
                  <p className="mt-1 text-xs leading-snug text-amber-100/85">{selected === PET_CATEGORY ? "Elegí una foto reciente y clara de la mascota. El operador comparará posibles coincidencias." : "No te expongas para obtener evidencia. Los adjuntos no son obligatorios."}</p>
                </div>
              </div>
            </div>

            <div className="citizen-report-actions">
              {message && <div role="alert" className="citizen-report-feedback rounded-lg border border-amber-500/40 bg-amber-950/30 px-2.5 py-2 text-xs font-semibold text-amber-100">{message}</div>}
              <button type="button" onClick={() => void sendReport()} disabled={sending}
                className="citizen-report-send w-full rounded-xl bg-red-600 font-black text-white shadow-lg shadow-red-950/30 transition active:bg-red-700 disabled:opacity-70">
                {sending ? sendStep || "ENVIANDO REPORTE…" : selected === PET_CATEGORY ? "🐾 ENVIAR REPORTE" : "🚨 ENVIAR REPORTE"}
              </button>
              <p className="text-center text-[11px] leading-tight text-slate-400">Ante peligro inmediato, llamá a emergencias.</p>
            </div>
              {emergencyMenuOpen && (
                <div
                  ref={emergencyMenuRef}
                  role="dialog" aria-label="Teléfonos de emergencia"
                  className="citizen-safe-emergency absolute inset-x-3 bottom-3 z-[9999] mx-auto max-h-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl border border-red-500/30 bg-slate-950 p-4 shadow-2xl"
                >
                  <p className="mb-3 text-center font-bold">Si hay peligro inmediato, llamá al servicio correspondiente</p>
                  <div className="grid gap-2">
                    <a href="tel:911" className="rounded-xl bg-red-600 p-3 text-center font-bold">🆘 Emergencias 911</a>
                    <a href="tel:101" className="rounded-xl bg-blue-600 p-3 text-center font-bold">🚓 Policía 101</a>
                    <a href="tel:107" className="rounded-xl bg-emerald-600 p-3 text-center font-bold">🚑 Emergencia médica 107</a>
                    <a href="tel:100" className="rounded-xl bg-orange-600 p-3 text-center font-bold">🚒 Bomberos 100</a>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigation.closeModal("emergency")}
                    className="mt-3 w-full rounded-xl bg-slate-800 p-3 text-center text-sm font-bold"
                  >
                    Cerrar
                  </button>
                </div>
              )}


          </>
        )}

        {mainView !== "formulario" && <footer className="py-6 text-center">
          <p className="text-xs text-slate-400">ALERTA OTAM · Comunidad conectada</p>
          <p className="mt-2 text-xs font-bold tracking-widest text-slate-300">RVS DESARROLLADOR</p>
          <a href="https://rvsdesarrollador.com" target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-[11px] text-sky-300 underline-offset-2 hover:underline">rvsdesarrollador.com</a>
        </footer>}
      </div>
    </main>
  );
}
