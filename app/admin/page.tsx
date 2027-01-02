"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { brandIcon } from "@/lib/brand";
import { connectionStatus, needsReview, reconcileAlerts, reportPriority } from "@/lib/monitorReliability.mjs";
import { isImmediateReport, isOlderVerified, compareImmediate, isArchivedReport, isRetentionCandidate } from "@/lib/reportDesk.mjs";
import { hotZones, territorialKey, territoryOptions, withinArgentinaDates } from "@/lib/monitorAnalytics.mjs";
import { missingJurisdiction, validReportCoordinates } from "@/lib/reportJurisdiction.mjs";
import ReportRetentionButton from "../components/ReportRetentionButton";
import ReportJurisdictionEditor from "../components/ReportJurisdictionEditor";
import PersonPatternAlerts from "../components/PersonPatternAlerts";
import OperationalStatistics from "../components/OperationalStatistics";
import OperationalAccessPanel from "../components/OperationalAccessPanel";
import AppUserStatistics from "../components/AppUserStatistics";
import WeatherAlertsPanel from "../components/WeatherAlertsPanel";
import OperationalNetworkPanel from "../components/OperationalNetworkPanel";

const MapaAlertas = dynamic(() => import("../components/MapaAlertas"), {
  ssr: false,
});

type Report = {
  id: number;
  category: string;
  description?: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
  imageUrl: string | null;
  videoUrl: string | null;
  audioUrl: string | null;
  mediaCleanupPending?: boolean;
  reviewOnly?: boolean;
  createdAt: string;
  updatedAt?: string;
  acknowledgedAt?: string | null;
  resolvedAt?: string | null;
  assignedAt?: string | null;
  assignedToId?: number | null;
  assignedTo?: { id: number; name: string; username: string } | null;

  aiAnalyzed?: boolean;
  aiCategory?: string | null;
  aiPriority?: string | null;
  aiSummary?: string | null;
  aiConfidence?: number | null;
  aiPossibleSpam?: boolean | null;
  aiReason?: string | null;
  aiAnalyzedAt?: string | null;
  province?: string | null;
  district?: string | null;
  locality?: string | null;
};

type AiAnalysisResult = {
  category: string;
  priority: "critical" | "high" | "medium" | "low";
  summary: string;
  confidence: number;
  possibleSpam: boolean;
  reason: string;
  relatedReports: boolean;
  relatedReportIds: number[];
  relationSummary: string;
};

type RelatedSearchResult = {
  radiusKm: number;
  timeMinutes: number;
  candidatesFound: number;
  candidates: Array<{
    id: number;
    category: string;
    distanceMeters: number;
    createdAt: string;
  }>;
};

type VehicleWatch = {
  id: number;
  sourceReportId: number;
  imageUrl: string;
  plate: string | null;
  make: string | null;
  model: string | null;
  color: string | null;
  vehicleType: string | null;
  distinctive: string | null;
  visualSummary: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

const CATEGORIES = [
  "todas",
  "Emergencia",
  "Delito / Robo",
  "Accidente",
  "Incendio",
  "Defensa Civil",
  "Vehículo sospechoso",
  "Persona sospechosa",
  "Mascotas perdidas",
];

function displayCategory(category: string) {
  // Conservamos el valor interno histórico para no romper base de datos, APIs ni filtros.
  // En pantalla usamos una denominación jurídicamente más prudente.
  return category === "Delito / Robo" ? "Hurto / Robo / Disturbio" : category;
}

function routedServices(category: string) {
  const routes: Record<string, string[]> = {
    "Delito / Robo": ["Policía", "Centro / Municipio"],
    "Persona sospechosa": ["Policía", "Centro / Municipio"],
    "Vehículo sospechoso": ["Policía", "Centro / Municipio"],
    Accidente: ["Policía", "Bomberos", "Salud", "Defensa Civil", "Centro / Municipio"],
    Incendio: ["Bomberos", "Defensa Civil", "Policía", "Centro / Municipio"],
    "Defensa Civil": ["Defensa Civil", "Centro / Municipio"],
    Emergencia: ["Policía", "Bomberos", "Salud", "Defensa Civil", "Centro / Municipio"],
  };
  return routes[category] ?? ["Centro / Municipio"];
}


function esActiva(status: string) {
  return !["resuelta", "descartada"].includes(status);
}

function formatDate(date: string) {
  return new Date(date).toLocaleString("es-AR");
}

function relativeTime(date: string) {
  const diff = Math.max(0, Date.now() - new Date(date).getTime());
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} d`;
}

function alertAgeClass(report: Report) {
  if (!esActiva(report.status)) return "opacity-60";
  const minutes = Math.max(0, Date.now() - new Date(report.createdAt).getTime()) / 60000;
  const priority = reportPriority(report);
  if (priority === "critical" && !report.acknowledgedAt) return "border-red-400 ring-2 ring-red-500/25";
  if (minutes <= 10) return "border-cyan-500/60 shadow-lg shadow-cyan-950/20";
  if (minutes >= 120 && priority === "low") return "opacity-70";
  return "border-slate-800";
}

function statusLabel(status: string) {
  switch (status) {
    case "pendiente":
      return "PENDIENTE";
    case "en_analisis":
      return "EN ANÁLISIS";
    case "verificada":
      return "VERIFICADA";
    case "resuelta":
      return "RESUELTA";
    case "descartada":
      return "DESCARTADA";
    default:
      return status.toUpperCase();
  }
}

function statusClass(status: string) {
  switch (status) {
    case "pendiente":
      return "border-orange-500/30 bg-orange-500/15 text-orange-300";
    case "en_analisis":
      return "border-blue-500/30 bg-blue-500/15 text-blue-300";
    case "verificada":
      return "border-violet-500/30 bg-violet-500/15 text-violet-300";
    case "resuelta":
      return "border-emerald-500/30 bg-emerald-500/15 text-emerald-300";
    case "descartada":
      return "border-slate-600 bg-slate-800 text-slate-300";
    default:
      return "border-slate-700 bg-slate-800 text-slate-300";
  }
}

function categoryEmoji(category: string) {
  const values: Record<string, string> = {
    "Delito / Robo": "🚨",
    "Persona sospechosa": "👤",
    "Mascotas perdidas": "🐾",
    "Vehículo sospechoso": "🚗",
    Accidente: "⚠️",
    Incendio: "🔥",
    Emergencia: "🆘",
  };
  return values[category] || "📍";
}

export default function AdminPage() {
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [selectedReport, setSelectedReport] = useState<Report | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
const [aiResult, setAiResult] = useState<AiAnalysisResult | null>(null);
const [relatedSearch, setRelatedSearch] = useState<RelatedSearchResult | null>(null);
const [aiError, setAiError] = useState<string | null>(null);
  const [openActionsId, setOpenActionsId] = useState<number | null>(null);
  const [mapPeriod, setMapPeriod] = useState("1h");
  const [alertQueue, setAlertQueue] = useState<number[]>([]);
  const previousPriorities = useRef(new Map<number, number>());
  const alertasSinRevisar = useMemo(() => reports.filter(needsReview).map(r => r.id), [reports]);
  const alertaNueva = reports.find(r => r.id === alertQueue[0]) ?? null;
  const activeAlertId = alertaNueva?.id;
  const activeAlertPriority = alertaNueva ? reportPriority(alertaNueva) : "low";
  const [now, setNow] = useState(new Date());
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("todos");
  const [categoryFilter, setCategoryFilter] = useState("todas");
  const [onlyUnreviewed, setOnlyUnreviewed] = useState(false);
  const [onlyUnassignedJurisdiction, setOnlyUnassignedJurisdiction] = useState(false);
  const [deskFocus, setDeskFocus] = useState<"all"|"immediate"|"older"|"archive"|"overdue"|"cleanup"|"any"|"locality">("all");
  const [repairBusy,setRepairBusy] = useState(false);
  const [repairAttempted,setRepairAttempted] = useState<number[]>([]);
  const [repairNotice,setRepairNotice] = useState<string[]>([]);
  const [listLimit, setListLimit] = useState(12);
  const [vehicleWatches, setVehicleWatches] = useState<VehicleWatch[]>([]);
  const [vehicleWatchLoading, setVehicleWatchLoading] = useState(false);
  const [vehicleWatchActionId, setVehicleWatchActionId] = useState<number | null>(null);
  const [currentUser, setCurrentUser] = useState<{
    id?: number | null;
    username?: string;
    role: string;
    name: string;
    zones?: Array<{ province: string; district: string; locality: string | null }>;
  } | null>(null);
  const [selectedAddress, setSelectedAddress] = useState<{ address: string; area: string; displayName?: string | null } | null>(null);
  const [addressLoading, setAddressLoading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyTab, setHistoryTab] = useState<"historial" | "estadisticas" | "zonas">("historial");
  const [historySearch, setHistorySearch] = useState("");
  const [historyStatus, setHistoryStatus] = useState("todos");
  const [historyCategory, setHistoryCategory] = useState("todas");
  const [historyPriority, setHistoryPriority] = useState("todas");
  const [historyTerritory, setHistoryTerritory] = useState("");
  const [historyFrom, setHistoryFrom] = useState("");
  const [historyTo, setHistoryTo] = useState("");
  const [emergencyMode, setEmergencyMode] = useState(false);
  const [operationalView, setOperationalView] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(true);
  const [patternsOpen, setPatternsOpen] = useState(false);
  useEffect(() => {
    if (window.matchMedia("(max-width: 999px)").matches) setNavigationOpen(false);
  }, []);

  function openHistory(tab: "historial" | "estadisticas" | "zonas") {
    setHistoryTab(tab);
    setHistoryOpen(true);
  }
  const [deskPanel, setDeskPanel] = useState<"priority" | "reports" | "vehicles" | "users">("priority");
  const [operationLoading, setOperationLoading] = useState(false);
  const [timeline, setTimeline] = useState<Array<{ id: number | string; actorName: string; action: string; details: string | null; createdAt: string }>>([]);
  const isInstitutional = !currentUser || currentUser.role === "INSTITUTIONAL";
  const [petMatchCount, setPetMatchCount] = useState(0);
  const [communityTipCount, setCommunityTipCount] = useState(0);
  const [nationalMatchCount, setNationalMatchCount] = useState(0);
  const [nationalCrossCount, setNationalCrossCount] = useState(0);
  useEffect(() => {
    if (isInstitutional) return;
    const controller = new AbortController();
    let pending = false;
    async function refreshPetCount() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await fetch("/api/admin/mascotas?summary=1", { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!controller.signal.aborted && response.ok && data.success) setPetMatchCount(Number(data.pending) || 0);
        const tipResponse = await fetch("/api/admin/buscados?summary=1", { cache: "no-store", signal: controller.signal });
        const tipData = await tipResponse.json();
        if (!controller.signal.aborted && tipResponse.ok && tipData.success) setCommunityTipCount(Number(tipData.pending) || 0);
      } catch { /* No interrumpir el monitoreo principal. */ }
      finally { pending = false; }
    }
    void refreshPetCount();
    const timer = window.setInterval(() => void refreshPetCount(), 15_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [isInstitutional]);

  useEffect(() => {
    if (isInstitutional) return;
    const controller = new AbortController();
    let pending = false;
    async function refreshNational() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const r = await fetch("/api/admin/tracking-matches?summary=1", {cache:"no-store",signal:controller.signal});
        const data = await r.json();
        if (!controller.signal.aborted && r.ok && data.success) { setNationalMatchCount(Number(data.pending)||0); setNationalCrossCount(Number(data.cross)||0); }
      } catch { /* No interrumpir el centro. */ }
      finally {pending=false;}
    }
    void refreshNational();
    const timer=window.setInterval(()=>void refreshNational(),10000);
    return()=>{controller.abort();window.clearInterval(timer);};
  },[isInstitutional]);

  const [mapFocusTarget, setMapFocusTarget] = useState<{
    latitude: number;
    longitude: number;
    radiusMeters: number;
    key: number;
  } | null>(null);

  const reportRequest = useRef<Promise<void> | null>(null);
  const mutationRevision = useRef(0);
  const [connectionFailed, setConnectionFailed] = useState(false);
  const [syncIssue, setSyncIssue] = useState("");
  const connection = connectionStatus(lastUpdated?.getTime() ?? null, connectionFailed, now.getTime());
  const selectedRequest = useRef(0);
  const selectedIdRef = useRef<number | null>(null);
  const mapSectionRef = useRef<HTMLDivElement | null>(null);

  function loadReports(): Promise<void> {
    if (!currentUser) return Promise.resolve();
    if (reportRequest.current) return reportRequest.current;
    const previous = previousPriorities.current;
    const revision = mutationRevision.current;
    const task = (async () => {
      try {
        const response = await fetch("/api/reports?monitor=1", { cache: "no-store", signal: AbortSignal.timeout(12000) });
        if (response.status === 401) {
          setReports([]);
          setAlertQueue([]);
          window.location.href = "/admin/login";
          throw new Error("Sesión vencida");
        }
        const data = await response.json();
        if (!response.ok || !data.success || !Array.isArray(data.reports)) throw new Error(response.ok ? "Respuesta de monitoreo inválida" : `Servicio de reportes: HTTP ${response.status}`);
        if (revision !== mutationRevision.current) return;
        const incoming: Report[] = data.reports;
        const { next } = reconcileAlerts(incoming, previous, []);
        previousPriorities.current = next;
        if (currentUser && currentUser.role !== "INSTITUTIONAL") {
          setAlertQueue(queue => reconcileAlerts(incoming, previous, queue).queue);
        }
        setReports(incoming);
        setSelectedReport(current => current ? incoming.find(r => r.id === current.id) ?? null : null);
        setLastUpdated(new Date());
        setConnectionFailed(false);
        setSyncIssue("");
      } catch (error) {
        setConnectionFailed(true);
        setSyncIssue(error instanceof Error && /^Servicio de reportes: HTTP \d+$/.test(error.message) ? error.message : "No se pudo actualizar la información.");
        console.error("Error cargando reportes:", error);
      } finally {
        setLoading(false);
        reportRequest.current = null;
      }
    })();
    reportRequest.current = task;
    return task;
  }

  function dismissCurrentAlert() {
    setAlertQueue(queue => queue.filter(id => id !== activeAlertId));
  }

  async function loadVehicleWatches() {
    try {
      setVehicleWatchLoading(true);

      const response = await fetch("/api/vehicle-watch", {
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok || !data.success || !Array.isArray(data.vehicles)) {
        return;
      }

      setVehicleWatches(data.vehicles);
    } catch (error) {
      console.error("Error cargando vehículos en seguimiento:", error);
    } finally {
      setVehicleWatchLoading(false);
    }
  }

  async function addVehicleToWatch(reportId: number) {
    try {
      setVehicleWatchActionId(reportId);

      const response = await fetch("/api/vehicle-watch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ reportId }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        alert(data.error || "No se pudo poner el vehículo en seguimiento.");
        return;
      }

      await loadVehicleWatches();

      alert(
        data.alreadyWatching
          ? "Este vehículo ya estaba en seguimiento."
          : "Vehículo agregado al seguimiento."
      );
    } catch (error) {
      console.error(error);
      alert("Error al agregar el vehículo al seguimiento.");
    } finally {
      setVehicleWatchActionId(null);
    }
  }

  async function finishVehicleWatch(id: number) {
    const confirmed = window.confirm(
      "¿Querés finalizar el seguimiento de este vehículo?"
    );

    if (!confirmed) return;

    try {
      setVehicleWatchActionId(id);

      const response = await fetch("/api/vehicle-watch", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          id,
          active: false,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        alert(data.error || "No se pudo finalizar el seguimiento.");
        return;
      }

      await loadVehicleWatches();
    } catch (error) {
      console.error(error);
      alert("Error al finalizar el seguimiento.");
    } finally {
      setVehicleWatchActionId(null);
    }
  }

  function openVehicleSourceReport(sourceReportId: number) {
    const report = reports.find((item) => item.id === sourceReportId);

    if (!report) {
      alert("El reporte original no está disponible en la lista actual.");
      return;
    }

    openReport(report);
  }

  async function changeStatus(id: number, status: string) {
    try {
      setUpdatingId(id);
      const response = await fetch("/api/reports", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const data = await response.json();

      if (!data.success) {
        alert(data.message || "No se pudo actualizar el estado.");
        return;
      }

      mutationRevision.current++;
      setSelectedReport(prev => prev?.id === id ? { ...prev, ...data.report } : prev);
      setReports(prev => prev.map(r => r.id === id ? { ...r, ...data.report } : r));

      await loadReports();
    } catch (error) {
      console.error(error);
      alert("Error al actualizar el estado.");
    } finally {
      setUpdatingId(null);
    }
  }

  useEffect(() => {
    if (currentUser) return;
    let stopped = false;
    let timer: number | undefined;
    const identify = async () => {
      try {
        const response = await fetch("/api/admin/me", { cache: "no-store", signal: AbortSignal.timeout(12000) });
        if (stopped) return;
        if (response.status === 401) { window.location.href = "/admin/login"; return; }
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error("Sesión no disponible");
        if (!stopped) setCurrentUser(data.user);
      } catch {
        if (!stopped) { setConnectionFailed(true); setSyncIssue("No se pudo comprobar la sesión del operador."); timer = window.setTimeout(identify, 5000); }
      }
    };
    void identify();
    return () => { stopped = true; if (timer !== undefined) window.clearTimeout(timer); };
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    void loadReports();
    if (currentUser.role !== "INSTITUTIONAL") void loadVehicleWatches();
    const interval = window.setInterval(() => void loadReports(), 3000);
    return () => window.clearInterval(interval);
  }, [currentUser?.role]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!activeAlertId) return;

    const AudioContextClass =
      window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (!AudioContextClass) return;
    const audioContext = new AudioContextClass();

    const sonar = (frequency: number, start: number, duration: number) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.frequency.value = frequency;
      oscillator.type = "sine";
      gain.gain.setValueAtTime(0.18, audioContext.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(
        0.01,
        audioContext.currentTime + start + duration
      );
      oscillator.start(audioContext.currentTime + start);
      oscillator.stop(audioContext.currentTime + start + duration);
    };

    const priority = activeAlertPriority;
    if (priority === "critical") {
      sonar(900, 0, 0.28); sonar(900, 0.34, 0.28); sonar(1150, 0.68, 0.42); sonar(1150, 1.18, 0.42);
    } else if (priority === "high") {
      sonar(780, 0, 0.25); sonar(980, 0.32, 0.32); sonar(980, 0.72, 0.32);
    } else if (priority === "medium") {
      sonar(650, 0, 0.22);
    }

    const cleanup = window.setTimeout(() => { if (audioContext.state !== "closed") void audioContext.close(); }, 2000);
    return () => {
      window.clearTimeout(cleanup);
      if (audioContext.state !== "closed") void audioContext.close();
    };
  }, [activeAlertId, activeAlertPriority]);

  async function handleLogout() {
    await fetch("/api/admin/logout", { method: "POST" });
    window.location.href = "/admin/login";
  }

 function openReport(report: Report) {
  const request = ++selectedRequest.current;
  selectedIdRef.current = report.id;
  setAiLoading(false);
  setAddressLoading(false);
  setSelectedReport(report);
  setRelatedSearch(null);
  setAiError(null);
  setSelectedAddress(null);
  setTimeline([]);
  if (!isInstitutional) void loadReportOperations(report.id);

  // El análisis automático ya viene guardado con el reporte.
  if (!isInstitutional && report.aiAnalyzed && report.aiCategory && report.aiPriority && report.aiSummary && report.aiConfidence !== null && report.aiConfidence !== undefined) {
    setAiResult({
      category: report.aiCategory,
      priority: reportPriority(report),
      summary: report.aiSummary,
      confidence: report.aiConfidence,
      possibleSpam: Boolean(report.aiPossibleSpam),
      reason: report.aiReason ?? "Análisis automático completado.",
      relatedReports: false,
      relatedReportIds: [],
      relationSummary: "Las relaciones se actualizan al volver a analizar manualmente.",
    });
  } else {
    setAiResult(null);
  }

  if (!isInstitutional && report.latitude !== null && report.longitude !== null) {
    setAddressLoading(true);
    fetch(`/api/reverse-geocode?lat=${encodeURIComponent(report.latitude)}&lon=${encodeURIComponent(report.longitude)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => { if (request === selectedRequest.current && data.success) setSelectedAddress(data); })
      .catch(() => {})
      .finally(() => { if (request === selectedRequest.current) setAddressLoading(false); });
  }
}

  async function loadReportOperations(reportId: number) {
    const request = selectedRequest.current;
    try {
      const response = await fetch(`/api/admin/report-operations?reportId=${reportId}`, { cache: "no-store" });
      const data = await response.json();
      if (request === selectedRequest.current && selectedIdRef.current === reportId && response.ok && data.success) setTimeline(Array.isArray(data.timeline) ? data.timeline : []);
    } catch (error) {
      console.error("No se pudo cargar la línea de tiempo:", error);
    }
  }

  async function reportOperation(reportId: number, action: "claim" | "release" | "acknowledge") {
    try {
      setOperationLoading(true);
      const response = await fetch("/api/admin/report-operations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportId, action }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        window.alert(data.error || "No se pudo completar la operación.");
        return;
      }
      mutationRevision.current++;
      setSelectedReport((previous) => previous?.id === reportId ? { ...previous, ...data.report } : previous);
      setReports(previous => previous.map(r => r.id === reportId ? { ...r, ...data.report } : r));
      if (action !== "release") setAlertQueue(q => q.filter(id => id !== reportId));
      await Promise.all([loadReports(), loadReportOperations(reportId)]);
    } catch (error) {
      console.error(error);
      window.alert("No se pudo completar la operación.");
    } finally {
      setOperationLoading(false);
    }
  }

  async function analyzeReportWithAi(reportId: number) {
  const request = selectedRequest.current;
  try {
    setAiLoading(true);
    setAiError(null);
    setAiResult(null);
    setRelatedSearch(null);

    const response = await fetch("/api/ai/analyze-report", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        reportId,
      }),
    });

    const data = await response.json();
    if (request !== selectedRequest.current) return;

    if (!response.ok || !data.success) {
      setAiError(
        data.error || "No se pudo analizar el reporte con IA."
      );
      return;
    }

    setAiResult(data.analysis ?? null);
    setRelatedSearch(data.relatedSearch ?? null);

    if (data.report) {
      mutationRevision.current++;
      setSelectedReport((prev) =>
        prev?.id === reportId
          ? {
              ...prev,
              ...data.report,
            }
          : prev
      );

      setReports((prev) =>
        prev.map((report) =>
          report.id === data.report.id
            ? {
                ...report,
                ...data.report,
              }
            : report
        )
      );
    }
  } catch (error) {
    console.error(error);
    if (request === selectedRequest.current) setAiError("Error de conexión al analizar el reporte.");
  } finally {
    if (request === selectedRequest.current) setAiLoading(false);
  }
}
  function highlightInProjection(report: Report) {
    if (report.latitude === null || report.longitude === null) return;
    try {
      window.localStorage.setItem("alerta_otamendi_projection_focus_v1", JSON.stringify({
        reportId: report.id,
        timestamp: Date.now(),
        expiresAt: Date.now() + 2 * 60 * 1000,
      }));
    } catch (error) {
      console.warn("No se pudo enviar la alerta a la proyección:", error);
    }
  }

  function returnToMap() {
    // Conservamos las coordenadas antes de cerrar el detalle.
    // Si existen, el mapa vuelve exactamente a ese marcador mostrando
    // aproximadamente 1,5 km alrededor.
    if (selectedReport?.latitude !== null && selectedReport?.longitude !== null &&
        selectedReport?.latitude !== undefined && selectedReport?.longitude !== undefined) {
      setMapFocusTarget({
        latitude: selectedReport.latitude,
        longitude: selectedReport.longitude,
        radiusMeters: 1500,
        key: Date.now(),
      });
    }

    selectedRequest.current++;
    selectedIdRef.current = null;
    setSelectedReport(null);
    window.setTimeout(() => {
      mapSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  function showDeskReports() {
    setDeskPanel("reports");
    window.setTimeout(() => {
      const panel = document.getElementById("alert-list");
      if (!panel) return;
      if (window.matchMedia("(min-width: 1000px) and (min-height: 560px)").matches) {
        // The desktop panel owns its scroll; moving the whole page hides the header.
        panel.scrollTo({ top: 0, behavior: "auto" });
      } else {
        panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }, 30);
  }

  function resetDeskReportFilters() {
    setSearch("");
    setStatusFilter("todos");
    setCategoryFilter("todas");
    setOnlyUnreviewed(false);
    setOnlyUnassignedJurisdiction(false);
    setDeskFocus("all");
    setListLimit(12);
  }

  const currentMinute = Math.floor(now.getTime() / 60000) * 60000;
  const immediateReports = useMemo(() => reports.filter(r => isImmediateReport(r,currentMinute)).sort(compareImmediate), [reports,currentMinute]);
  const recentReports = useMemo(() => reports.filter(r=>!isArchivedReport(r,currentMinute)),[reports,currentMinute]);
  const archivedReports = useMemo(() => reports.filter(r=>isArchivedReport(r,currentMinute)),[reports,currentMinute]);
  const overdue = useMemo(() => immediateReports.filter(r=>isArchivedReport(r,currentMinute)),[immediateReports,currentMinute]);
  const olderVerified = useMemo(() => recentReports.filter(r => isOlderVerified(r,currentMinute)), [recentReports,currentMinute]);
  const cleanupCandidates = useMemo(()=>archivedReports.filter(r=>isRetentionCandidate(r,currentMinute)&&Boolean(r.imageUrl||r.videoUrl||r.audioUrl||r.mediaCleanupPending)),[archivedReports,currentMinute]);
  const totals = useMemo(() => ({
      total: reports.length,
      pending: reports.filter(r => r.status === "pendiente").length,
      inAnalysis: reports.filter(r => r.status === "en_analisis").length,
      verified: reports.filter(r => r.status === "verificada").length,
      resolved: reports.filter(r => r.status === "resuelta").length,
      critical: immediateReports.filter(r => reportPriority(r) === "critical").length,
      high: immediateReports.filter(r => reportPriority(r) === "high").length,
      normal: immediateReports.filter(r => ["medium","low"].includes(reportPriority(r))).length,
      unassignedJurisdiction: reports.filter(missingJurisdiction).length,
      unassignedDiscarded: reports.filter(r=>missingJurisdiction(r)&&r.status==="descartada").length,
      unassignedResolved: reports.filter(r=>missingJurisdiction(r)&&r.status==="resuelta").length,
      unassignedGps: reports.filter(r=>missingJurisdiction(r)&&validReportCoordinates(r)).length,
      activeUnassigned: immediateReports.filter(missingJurisdiction).length,
  }), [reports,immediateReports]);
  const visibleImmediate = immediateReports.filter(r=>!isArchivedReport(r,currentMinute) && (!emergencyMode || ["critical","high"].includes(reportPriority(r))));
  const attentionReports = visibleImmediate.slice(0,5);

  function jurisdictionSaved(updated: Pick<Report,"id"|"province"|"district"|"locality"|"updatedAt">) {
    mutationRevision.current++;
    setReports(prev=>prev.map(r=>r.id===updated.id?{...r,...updated}:r));
    setSelectedReport(prev=>prev?.id===updated.id?{...prev,...updated}:prev);
  }
  async function recoverBatch(ids:number[]) {
    if (!ids.length || repairBusy) return;
    if (!window.confirm(`Consultar las coordenadas de ${ids.length} reportes? Solo se guardarán jurisdicciones reconocidas en el catálogo. No se reenviarán alertas.`)) return;
    setRepairBusy(true);setRepairNotice([]);
    try {
      const response=await fetch("/api/admin/report-jurisdiction",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"recover",ids})});
      const data=await response.json();
      if(!response.ok||!data.success||!Array.isArray(data.results)) {setRepairNotice([data.error||"No se confirmó la recuperación."]);return;}
      setRepairAttempted(prev=>[...new Set([...prev,...ids])]);
      const saved=data.results.filter((r:{success:boolean})=>r.success);
      saved.forEach((r:{report:Pick<Report,"id"|"province"|"district"|"locality"|"updatedAt">})=>jurisdictionSaved(r.report));
      setRepairNotice([`${saved.length} de ${ids.length} recuperados.`,...data.results.filter((r:{success:boolean})=>!r.success).map((r:{id:number;error:string})=>`#${r.id}: ${r.error}`)]);
      await loadReports();
    } catch {setRepairNotice(["No se confirmó la recuperación. Actualizá antes de reintentar."]);}
    finally {setRepairBusy(false);}
  }

  const mapReports = useMemo(() => {
    const current = currentMinute;

    return reports.filter((report) => {
      if (!esActiva(report.status)) return false;
      if (emergencyMode && !["critical", "high"].includes(reportPriority(report))) return false;
      if (!validReportCoordinates(report) || isArchivedReport(report, current)) return false;
      if (mapPeriod === "todas") return true;

      const createdAt = new Date(report.createdAt).getTime();
      if (!Number.isFinite(createdAt) || createdAt >= current + 60000) return false;

      const diffHours =
        (current - createdAt) / (1000 * 60 * 60); 
      
      if (mapPeriod === "1h") return diffHours <= 1;
      if (mapPeriod === "3h") return diffHours <= 3;
      if (mapPeriod === "6h") return diffHours <= 6;
      if (mapPeriod === "12h") return diffHours <= 12;
      if (mapPeriod === "24h") return diffHours <= 24;
      if (mapPeriod === "week") return diffHours <= 24 * 7;

      return true;
    });
  }, [reports, mapPeriod, emergencyMode,currentMinute]);

  const filteredReports = useMemo(() => {
    const term = search.trim().toLowerCase();

    return reports.filter((report) => {
      if (emergencyMode && !["critical", "high"].includes(reportPriority(report))) return false;
      if (onlyUnreviewed && !alertasSinRevisar.includes(report.id)) return false;
      if (onlyUnassignedJurisdiction && !missingJurisdiction(report)) return false;
      const archived = isArchivedReport(report,currentMinute);
      if (deskFocus === "all" && !onlyUnassignedJurisdiction && archived) return false;
      if (deskFocus === "immediate" && (archived || !isImmediateReport(report,currentMinute))) return false;
      if (deskFocus === "older" && (archived || !isOlderVerified(report,currentMinute))) return false;
      if (deskFocus === "archive" && !archived) return false;
      if (deskFocus === "overdue" && (!archived || !isImmediateReport(report,currentMinute))) return false;
      if (deskFocus === "cleanup" && (!isRetentionCandidate(report,currentMinute)||!Boolean(report.imageUrl||report.videoUrl||report.audioUrl||report.mediaCleanupPending))) return false;
      if (deskFocus === "locality" && (missingJurisdiction(report)||Boolean(report.locality?.trim()))) return false;
      if (statusFilter !== "todos" && report.status !== statusFilter) return false;
      if (categoryFilter !== "todas" && report.category !== categoryFilter) return false;
      if (!term) return true;

      // Si se escribe solamente un número (o #123), buscamos el reporte exacto.
      const reportNumber = term.replace(/^#/, "");
      if (/^\d+$/.test(reportNumber)) {
        return String(report.id) === reportNumber;
      }

      return (
        report.category.toLowerCase().includes(term) || displayCategory(report.category).toLowerCase().includes(term) ||
        (report.description ?? "").toLowerCase().includes(term)
      );
    }).sort((a,b)=>["immediate","overdue"].includes(deskFocus)?compareImmediate(a,b):new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime());
  }, [reports, search, statusFilter, categoryFilter, onlyUnreviewed, onlyUnassignedJurisdiction, alertasSinRevisar, emergencyMode, deskFocus,currentMinute]);
  const recoverableBatch = filteredReports.filter(r=>missingJurisdiction(r)&&validReportCoordinates(r)&&!repairAttempted.includes(r.id)&&currentMinute-new Date(r.createdAt).getTime()>=60000)
    .sort((a,b)=>Number(b.status!=="descartada")-Number(a.status!=="descartada") || Number(isImmediateReport(b,currentMinute))-Number(isImmediateReport(a,currentMinute)))
    .slice(0,5).map(r=>r.id);

  const historyReports = useMemo(() => {
    const term = historySearch.trim().toLowerCase();


    return reports.filter((report) => {
      if (historyStatus !== "todos" && report.status !== historyStatus) return false;
      if (historyCategory !== "todas" && report.category !== historyCategory) return false;
      if (historyPriority !== "todas" && reportPriority(report) !== historyPriority) return false;
      if (historyTerritory && territorialKey(report) !== historyTerritory) return false;
      if (!withinArgentinaDates(report.createdAt, historyFrom, historyTo)) return false;
      if (!term) return true;
      const number = term.replace(/^#/, "");
      if (/^\d+$/.test(number)) return String(report.id) === number;
      return [report.category, displayCategory(report.category), report.description ?? "", report.locality, report.district, report.province]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [reports, historySearch, historyStatus, historyCategory, historyPriority, historyFrom, historyTo, historyTerritory]);

  const historyTerritories = useMemo(() => territoryOptions(reports), [reports]);
  const hotZoneSummary = useMemo(() => hotZones(historyReports), [historyReports]);

  const alertPriority = alertaNueva ? reportPriority(alertaNueva) : "low";
  const alertVisual =
    alertPriority === "critical"
      ? { box: "border-red-400 bg-red-950 ring-4 ring-red-500/30 animate-pulse", badge: "bg-red-600", label: "🔴 PRIORIDAD CRÍTICA" }
      : alertPriority === "high"
      ? { box: "border-orange-400 bg-orange-950 ring-2 ring-orange-500/30", badge: "bg-orange-500", label: "🟠 PRIORIDAD ALTA" }
      : alertPriority === "medium"
      ? { box: "border-yellow-500 bg-yellow-950", badge: "bg-yellow-500 text-black", label: "🟡 PRIORIDAD MEDIA" }
      : { box: "border-emerald-600 bg-emerald-950", badge: "bg-emerald-600", label: "🟢 PRIORIDAD BAJA" };

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      {!isInstitutional && <PersonPatternAlerts
  open={patternsOpen}
  onClose={() => setPatternsOpen(false)}
  onOpenReport={(reportId) => {
    const report = reports.find(
      (item) => item.id === reportId
    );

    if (report) {
      openReport(report);
    } else {
      window.alert(
        `No encontramos el reporte #${reportId} en la lista actual.`
      );
    }
  }}
/>}
      {alertaNueva && (
        <div
          className={`fixed inset-x-4 top-4 z-[99999] mx-auto max-w-xl rounded-2xl border p-4 shadow-2xl ${alertVisual.box}`}
        >
          <div className="flex items-start justify-between gap-4">
            
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/60">
                Alerta por revisar · #{alertaNueva.id} · {alertQueue.length} en cola
              </p>
              <span className={`mt-2 inline-flex rounded-full px-3 py-1 text-xs font-bold ${alertVisual.badge}`}>
                {alertVisual.label}
              </span>
              <h2 className="mt-2 text-xl font-bold">
                {categoryEmoji(alertaNueva.category)} {displayCategory(alertaNueva.category)}
              </h2>
              <p className="mt-1 line-clamp-2 text-sm text-white/75">
                {alertaNueva.description || "Nueva situación importante en la jurisdicción."}
              </p>
            </div>
            <button
              onClick={dismissCurrentAlert} title="Cerrar aviso visual sin marcar como revisada"
              className="rounded-lg bg-black/20 px-3 py-2 text-sm font-bold hover:bg-black/30"
            >
              ✕
            </button>
          </div>
          <button
            onClick={() => {
              openReport(alertaNueva);
              dismissCurrentAlert();
            }}
            className="mt-3 w-full rounded-xl bg-white/10 px-4 py-3 font-bold hover:bg-white/20"
          >
            Abrir alerta
          </button>
        </div>
      )}

      <div className="monitor-desk monitor-desk-redesigned mx-auto w-full max-w-[1920px]">
        <header className="monitor-header rounded-2xl border border-slate-800 bg-slate-900/75">
          <div className="monitor-header-top">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" className="monitor-menu-toggle" aria-expanded={navigationOpen} aria-controls="monitor-navigation" aria-label={navigationOpen ? "Ocultar menú" : "Mostrar menú"} title={navigationOpen ? "Ocultar menú" : "Mostrar menú"} onClick={() => setNavigationOpen(value => !value)}>
              <svg aria-hidden="true" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round"/></svg>
            </button>
            <Image src={brandIcon("monitor", 192)} width={40} height={40} alt="" className="shrink-0 rounded-xl border border-cyan-400/30" />
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-cyan-300">
                Centro de monitoreo
              </p>
              <h1 className="text-lg font-black tracking-tight">
                ALERTA OTAM
              </h1>
              {currentUser?.role === "ADMIN" && <p className="text-[11px] font-bold text-cyan-200">Superadministrador nacional · Todo el país</p>}
            </div>
          </div>

            <div className="monitor-header-actions">
             <WeatherAlertsPanel
              monitorZones={
              currentUser?.zones ?? []
                     }
                     />
            <button
              onClick={() => setEmergencyMode((value) => !value)}
              className={`rounded-2xl border px-4 py-3 text-sm font-black transition ${emergencyMode ? "border-red-300 bg-red-600 text-white shadow-lg shadow-red-950/40 animate-pulse" : "border-red-500/40 bg-red-950/30 text-red-200 hover:bg-red-900/50"}`}
              title="Oculta temporalmente lo no urgente para concentrar la operación"
            >
              {emergencyMode ? "🚨 Emergencia ACTIVA" : "🚨 Modo emergencia"}
            </button>
            <div className="rounded-2xl border border-slate-700 bg-slate-950 px-2 py-1 text-right">
              <p className="text-sm font-black tabular-nums">
                {now.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </p>
              <p className="text-[11px] text-slate-500">
                {now.toLocaleDateString("es-AR", { weekday: "short", day: "2-digit", month: "short" })}
              </p>
            </div>
            <div className="monitor-sync" title={syncIssue || "Actualización automática: 3 segundos"}>
              <span role="status" className={connection === "online" ? "text-emerald-400 font-semibold" : "text-amber-300 font-bold"}>{connection === "online" ? "● EN LÍNEA" : connection === "connecting" ? "● CONECTANDO" : "⚠ SIN SINCRONIZACIÓN"}</span>
              <span className="text-slate-400">{lastUpdated ? "Última: " + lastUpdated.toLocaleTimeString("es-AR") : "Sin datos confirmados"}</span>
            </div>
            <button
              onClick={() => void loadReports()}
              className="rounded-2xl border border-slate-700 bg-slate-800 px-4 py-3 text-sm font-semibold hover:bg-slate-700"
              title="Sincronizar ahora"
            >
              ↻ Sincronizar
            </button>
            </div>
          </div>
        </header>
        <div className={`monitor-layout ${navigationOpen ? "monitor-layout-menu" : ""}`}>
          <nav id="monitor-navigation" aria-label="Herramientas del centro" className="monitor-navigation" hidden={!navigationOpen}>
            <div className="monitor-navigation-content">
              <div className="monitor-menu-group">
                <h2>Operación</h2>
                <button type="button" aria-current="page" onClick={() => { setDeskPanel("priority"); mapSectionRef.current?.scrollIntoView({block:"nearest"}); }}>▣ Panel principal</button>
                <a href="/admin/mapa-grande" target="_blank" rel="noopener noreferrer" title="Abrir el mapa operativo en otra ventana">↗ Mapa grande</a>
                {!isInstitutional && <OperationalNetworkPanel />}
                {!isInstitutional && <OperationalAccessPanel />}
                {!isInstitutional && <a href="/admin/seguimientos">◎ Seguimientos</a>}
                {!isInstitutional && <a href="/admin/buscados">⌕ Buscados {communityTipCount > 0 && <span className="monitor-menu-count" title="Aportes sin revisar">{communityTipCount}</span>}</a>}
                {!isInstitutional && <a href="/admin/mascotas">🐾 Mascotas {petMatchCount > 0 && <span className="monitor-menu-count" title="Coincidencias pendientes">{petMatchCount}</span>}</a>}
              </div>
              <div className="monitor-menu-group">
                <h2>Análisis</h2>
                <button type="button" onClick={() => openHistory("estadisticas")}>▥ Estadísticas</button>
                <button type="button" onClick={() => openHistory("historial")}>◷ Historial</button>
                <button type="button" onClick={() => openHistory("zonas")}>◉ Zonas calientes</button>
                {!isInstitutional && <button type="button" onClick={() => setPatternsOpen(true)}>◎ Perímetros preventivos</button>}
                {!isInstitutional && <a href="/admin/coincidencias">◇ Coincidencias {nationalMatchCount > 0 && <span className="monitor-menu-count monitor-menu-alert" title="Avisos sin leer">{nationalMatchCount}</span>}</a>}
              </div>
              {currentUser?.role === "ADMIN" && <div className="monitor-menu-group">
                <h2>Administración</h2>
                <a href="/admin/cuentas-ciudadanas">♙ Ciudadanos</a>
                <a href="/admin/centros">▦ Centros</a>
                <a href="/admin/usuarios">♟ Usuarios del centro</a>
                <button type="button" onClick={() => setDeskPanel("users")}>▥ Instalaciones app</button>
              </div>}
            </div>
            <div className="monitor-navigation-footer">
              {currentUser && <p className="truncate" title={currentUser.name}>{currentUser.name}</p>}
              <button type="button" onClick={handleLogout}>↪ Cerrar sesión</button>
            </div>
          </nav>
          <div className="monitor-content">
          {!isInstitutional && nationalMatchCount > 0 && <a href="/admin/coincidencias?avisos=1" role="status" className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-500 bg-violet-950/70 px-3 py-2 text-sm font-black text-violet-100"><span>⚠ {nationalMatchCount} aviso(s) de coincidencia sin leer {nationalCrossCount>0 ? "· "+nationalCrossCount+" interjurisdiccionales" : ""}</span><span>Ver coincidencias →</span></a>}


        {connection !== "online" && <div className="monitor-connection-notice" role="status">
          {connection === "connecting" ? "Cargando los reportes del centro…" : (lastUpdated ? "Sin actualización reciente. Se muestran los últimos datos recibidos." : "No hay datos de monitoreo confirmados. Verificá la conexión antes de operar.")}
          {connection === "offline" && syncIssue && <span> {syncIssue}</span>}
        </div>}
        <section aria-label="Resumen operativo" className="monitor-summary">
          <div className="monitor-metric border-red-500/40 bg-red-950/35 text-red-200" title="Críticas sin cerrar, sin límite de antigüedad">
            <span>🔴 Críticas</span><strong>{totals.critical}</strong>
          </div>
          <div className="monitor-metric border-orange-500/30 bg-orange-950/25 text-orange-200" title="Prioridad alta sin cerrar"><span>🟠 Altas</span><strong>{totals.high}</strong></div>
          <div className="monitor-metric border-yellow-500/30 bg-yellow-950/20 text-yellow-200" title="Normales que requieren atención; verificadas hasta 24 horas"><span>🟡 Normales</span><strong>{totals.normal}</strong></div>
          <button onClick={() => { resetDeskReportFilters(); setStatusFilter("pendiente"); setDeskFocus("any"); showDeskReports(); }} className="monitor-metric border-slate-700 bg-slate-900 text-orange-200 hover:bg-slate-800"><span>Pendientes</span><strong>{totals.pending}</strong></button>
          {alertasSinRevisar.length > 0 && (
              <button onClick={() => { resetDeskReportFilters(); setOnlyUnreviewed(true); setDeskFocus("any"); showDeskReports(); }} className="rounded-lg bg-red-600 px-2 py-1 text-white font-bold">{alertasSinRevisar.length} sin revisar</button>
            )}
          <button onClick={() => { resetDeskReportFilters(); setStatusFilter("en_analisis"); setDeskFocus("any"); showDeskReports(); }} className="monitor-metric border-slate-700 bg-slate-900 text-blue-200 hover:bg-slate-800"><span>En análisis</span><strong>{totals.inAnalysis}</strong></button>
          {currentUser?.role === "ADMIN" && totals.unassignedJurisdiction > 0 && (
            <button onClick={() => { resetDeskReportFilters(); setOnlyUnassignedJurisdiction(!onlyUnassignedJurisdiction); showDeskReports(); }} aria-pressed={onlyUnassignedJurisdiction}
              className={`monitor-metric ${totals.activeUnassigned > 0 ? "border-amber-500/40 bg-amber-950/35 text-amber-100" : "border-slate-700 bg-slate-900 text-slate-300"} ${onlyUnassignedJurisdiction ? "ring-1 ring-cyan-500" : "hover:bg-slate-800"}`}
              title={`${totals.activeUnassigned} requieren atención inmediata · ${totals.unassignedJurisdiction} en total, de los cuales ${totals.unassignedDiscarded} descartados`}>
              <span>{totals.activeUnassigned > 0 ? "⚠ Sin jurisdicción activa" : "Sin jurisdicción · revisión"}</span><strong>{totals.activeUnassigned > 0 ? totals.activeUnassigned : totals.unassignedJurisdiction}</strong>
            </button>
          )}

        </section>
        <div className={`monitor-workspace ${operationalView ? "monitor-workspace-expanded" : ""}`}>
          <div ref={mapSectionRef} className="monitor-map min-w-0 rounded-2xl border border-slate-800 bg-slate-900/60">
            <div className="monitor-map-heading flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-black">🗺️ Mapa operativo</h2>
              <div className="monitor-map-actions">
              <button type="button" aria-pressed={operationalView} onClick={() => setOperationalView(value => !value)} title="Amplía el mapa manteniendo el panel operativo visible" className="monitor-map-expand">{operationalView ? "Restaurar mapa" : "Ampliar mapa"}</button>
              <select
                aria-label="Período visible en el mapa"
                value={mapPeriod}
                onChange={(e) => setMapPeriod(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold outline-none"
              >
                <option value="1h">Última 1 hora</option>
                <option value="3h">Últimas 3 horas</option>
                <option value="6h">Últimas 6 horas</option>
                <option value="12h">Últimas 12 horas</option>
                <option value="24h">Últimas 24 horas</option>
                <option value="week">Últimos 7 días</option>
              </select>
              </div>
            </div>

            <MapaAlertas
              reports={mapReports}
              mode="admin"
              onSelectReport={(report) => openReport(report as Report)}
              heightClassName="monitor-map-tiles"
              compactControls
              focusTarget={mapFocusTarget}
              monitorZones={currentUser?.zones ?? []}
              privacyMode={isInstitutional}
            />
          </div>

          <aside className="monitor-side rounded-2xl border border-slate-800 bg-slate-900/60" aria-label="Panel de operaciones">
            <div className="monitor-tabs" aria-label="Vistas de operaciones">
              <button type="button" aria-pressed={deskPanel === "priority"} onClick={() => setDeskPanel("priority")}>Prioridad <span>{visibleImmediate.length}</span></button>
              <button type="button" aria-pressed={deskPanel === "reports"} onClick={() => {resetDeskReportFilters();setDeskPanel("reports");}}>Reportes <span>{recentReports.length}</span></button>
              {!isInstitutional && <button type="button" aria-pressed={deskPanel === "vehicles"} onClick={() => setDeskPanel("vehicles")}>Vehículos <span>{vehicleWatches.length}</span></button>}
              {currentUser?.role === "ADMIN" && <button type="button" aria-pressed={deskPanel === "users"} onClick={() => setDeskPanel("users")} title="Altas y ubicación de usuarios de la app">App</button>}
            </div>
            {deskPanel === "priority" && (
              <div className="monitor-side-scroll">
            <div className="monitor-priority">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-black leading-5">Prioridad inmediata</h2>
                </div>
                <button onClick={() => { resetDeskReportFilters(); setDeskFocus("immediate"); showDeskReports(); }} className="rounded-lg border border-slate-700 px-2 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800">Ver todos →</button>
              </div>

              {overdue.length>0&&<button onClick={()=>{resetDeskReportFilters();setDeskFocus("overdue");showDeskReports();}} className="mb-2 w-full rounded-lg border border-amber-700 bg-amber-950/40 p-2 text-left text-xs font-bold text-amber-200">⚠ Atención atrasada (+7 días): {overdue.length} →</button>}
              {archivedReports.length>0&&<button onClick={()=>{resetDeskReportFilters();setDeskFocus("archive");showDeskReports();}} className="mb-2 w-full rounded-lg border border-slate-700 p-2 text-left text-xs text-slate-300">Archivo (+7 días): {archivedReports.length} →</button>}
              {olderVerified.length > 0 && <button onClick={()=>{resetDeskReportFilters();setDeskFocus("older");showDeskReports();}} className="mb-2 w-full rounded-lg border border-slate-700 p-2 text-left text-xs text-slate-300">Verificadas anteriores (más de 24 h): {olderVerified.length} →</button>}
              <div className="space-y-2">
                {attentionReports.length === 0 && (
                  <div className={`rounded-2xl border p-4 text-sm ${connection === "online" ? "border-emerald-500/20 bg-emerald-950/20 text-emerald-300" : "border-amber-700 bg-amber-950/20 text-amber-200"}`}>
                    {connection === "online" ? "✓ No hay alertas de atención inmediata." : "No se puede confirmar el estado actual de las alertas."}
                  </div>
                )}

                {attentionReports.map((report) => (
                  <button
                    key={report.id}
                    onClick={() => openReport(report)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-left transition hover:border-slate-600 hover:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold leading-5 break-words">
                          {categoryEmoji(report.category)} {displayCategory(report.category)}
                        </p>
                        <p className="text-xs text-slate-400">
                          #{report.id} · {relativeTime(report.createdAt)}
                        </p>
                      </div>
                      <span className={`shrink-0 rounded-full border px-2 py-1 text-[11px] font-bold ${statusClass(report.status)}`}>
                        {statusLabel(report.status)}
                      </span>
                    </div>

                    {report.reviewOnly && <p className="mt-1 text-xs font-bold text-amber-300">⚠ Límite superado · revisión manual</p>}
                    <p className="mt-1 line-clamp-2 text-xs leading-4 text-slate-400">
                      {report.description || "Información general disponible en la vista institucional."}
                    </p>

                    {alertasSinRevisar.includes(report.id) && (
                      <span className="mt-2 inline-flex rounded-full bg-red-600 px-2 py-1 text-[11px] font-black animate-pulse">
                        SIN REVISAR
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

              </div>
            )}
            {deskPanel === "vehicles" && !isInstitutional && (
              <div className="monitor-side-scroll">
                <div className="monitor-vehicles">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-300">
                    🚗 Vehículos
                  </p>
                  <h2 className="text-base font-black leading-5">
                    En seguimiento
                  </h2>
                </div>

                <span className="rounded-full border border-cyan-500/20 bg-slate-950 px-2 py-1 text-xs font-bold text-cyan-300">
                  {vehicleWatches.length}
                </span>
              </div>

              {vehicleWatchLoading && vehicleWatches.length === 0 ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-center text-xs text-slate-500">
                  Cargando...
                </div>
              ) : vehicleWatches.length === 0 ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-center">
                  <div className="text-2xl">🚙</div>
                  <p className="mt-2 text-xs font-bold text-slate-300">
                    Sin vehículos en seguimiento
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Abrí un reporte con foto y agregalo desde el detalle.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {vehicleWatches.map((vehicle) => (
                    <div
                      key={vehicle.id}
                      className="rounded-2xl border border-cyan-500/20 bg-slate-950 p-2.5"
                    >
                      <div className="flex gap-2.5">
                        <img
                          src={vehicle.imageUrl}
                          alt={`Vehículo del reporte ${vehicle.sourceReportId}`}
                          className="h-16 w-20 shrink-0 rounded-xl border border-slate-700 bg-black object-cover"
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-black text-white">
                                Reporte #{vehicle.sourceReportId}
                              </p>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {relativeTime(vehicle.createdAt)}
                              </p>
                            </div>

                            <span className="rounded-full bg-emerald-500/15 px-2 py-1 text-[11px] font-black text-emerald-300">
                              ACTIVO
                            </span>
                          </div>

                          <div className="mt-2 space-y-1 text-xs leading-5">
                            <p>
                              <span className="text-slate-500">Patente:</span>{" "}
                              <span className="font-bold text-white">
                                {vehicle.plate || "No identificada"}
                              </span>
                            </p>
                            <p>
                              <span className="text-slate-500">Tipo:</span>{" "}
                              <span className="text-cyan-200">
                                {vehicle.vehicleType || "No identificado"}
                              </span>
                            </p>
                            <p>
                              <span className="text-slate-500">Marca:</span>{" "}
                              <span className="text-cyan-200">
                                {vehicle.make || "No identificada"}
                              </span>
                            </p>
                            <p>
                              <span className="text-slate-500">Modelo:</span>{" "}
                              <span className="text-cyan-200">
                                {vehicle.model || "No identificado"}
                              </span>
                            </p>
                            <p>
                              <span className="text-slate-500">Color:</span>{" "}
                              <span className="text-cyan-200">
                                {vehicle.color || "No identificado"}
                              </span>
                            </p>
                          </div>
                        </div>
                      </div>

                      {(vehicle.distinctive || vehicle.visualSummary) && (
                        <div className="mt-2 rounded-xl border border-slate-800 bg-slate-900/70 p-2 text-xs leading-5">
                          {vehicle.distinctive && (
                            <p className="text-slate-300">
                              <span className="font-bold text-slate-500">Rasgos:</span>{" "}
                              {vehicle.distinctive}
                            </p>
                          )}
                          {vehicle.visualSummary && (
                            <p className={vehicle.distinctive ? "mt-1 text-slate-400" : "text-slate-400"}>
                              <span className="font-bold text-slate-500">Resumen IA:</span>{" "}
                              {vehicle.visualSummary}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <button
                          onClick={() => openVehicleSourceReport(vehicle.sourceReportId)}
                          className="rounded-lg border border-slate-700 px-2 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800"
                        >
                          Ver reporte
                        </button>

                        <button
                          onClick={() => void finishVehicleWatch(vehicle.id)}
                          disabled={vehicleWatchActionId === vehicle.id}
                          className="rounded-lg border border-red-500/30 bg-red-950/30 px-2 py-2 text-xs font-bold text-red-300 hover:bg-red-950/50 disabled:opacity-50"
                        >
                          Finalizar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
              </div>
            )}
            {deskPanel === "users" && currentUser?.role === "ADMIN" && (
              <div className="monitor-side-scroll"><AppUserStatistics /></div>
            )}
            {deskPanel === "reports" && (
        <section id="alert-list" aria-label="Alertas y seguimiento" className="monitor-report-panel">
          <div className="monitor-report-controls">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-black">Alertas y seguimiento</h2>
                <span className="text-xs text-slate-400">{filteredReports.length} resultados</span>
              </div>
              <div className="monitor-report-totals text-[11px] text-slate-400">
                <span>Últimos 7 días <b className="text-white">{recentReports.length}</b></span>
                <button className="text-cyan-200 underline" onClick={()=>{resetDeskReportFilters();setDeskFocus("archive");}}>Archivados ({archivedReports.length})</button>
                {currentUser?.role==="ADMIN"&&<button className="text-amber-200 underline" onClick={()=>{resetDeskReportFilters();setDeskFocus("locality");}}>Sin localidad</button>}
                {currentUser?.role==="ADMIN"&&cleanupCandidates.length>0&&<button className="text-amber-200 underline" onClick={()=>{resetDeskReportFilters();setDeskFocus("cleanup");}}>Candidatos a depuración ({cleanupCandidates.length})</button>}
                <span>Verificadas <b className="text-violet-300">{totals.verified}</b></span>
                <span>Resueltas <b className="text-emerald-300">{totals.resolved}</b></span>
              </div>
            </div>

            <div className="monitor-report-filters">
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setListLimit(12);
                }}
                aria-label="Buscar reportes"
                placeholder={isInstitutional ? "Buscar N° o categoría" : "Buscar N°, tipo o texto"}
                className="rounded-xl border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs outline-none focus:border-slate-500"
              />
              <select
                aria-label="Estado del reporte"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
              >
                <option value="todos">Todos los estados</option>
                <option value="pendiente">Pendientes</option>
                <option value="en_analisis">En análisis</option>
                <option value="verificada">Verificadas</option>
                <option value="resuelta">Resueltas</option>
                <option value="descartada">Descartadas</option>
              </select>
              <select
                aria-label="Categoría del reporte"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
              >
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category === "todas" ? "Todas las categorías" : displayCategory(category)}
                  </option>
                ))}
              </select>
              <button
                onClick={() => { setOnlyUnreviewed((value) => !value); setOnlyUnassignedJurisdiction(false); setListLimit(12); }}
                className={`rounded-xl border px-2 py-1.5 text-xs font-semibold ${
                  onlyUnreviewed
                    ? "border-red-500 bg-red-600 text-white"
                    : "border-slate-700 bg-slate-950 text-slate-300"
                }`}
              >
                {onlyUnreviewed ? "✓ Sin revisar" : "Solo sin revisar"}
              </button>
              <button onClick={resetDeskReportFilters} className="rounded-xl border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800">Limpiar filtros</button>
            </div>
          </div>

          {deskFocus !== "all" && <button onClick={()=>setDeskFocus("all")} className="rounded-lg border border-cyan-800 p-2 text-left text-xs text-cyan-200">{({immediate:"Solo atención inmediata",older:"Verificadas anteriores",archive:"Archivo · más de 7 días",overdue:"Atención atrasada · más de 7 días",cleanup:"Candidatos a depuración · requieren revisión",any:"Todas las fechas",locality:"Localidad sin confirmar"} as const)[deskFocus]} · Quitar filtro ✕</button>}
          {onlyUnassignedJurisdiction && (
            <div className="monitor-unassigned rounded-lg border border-amber-500/40 bg-amber-950/30 p-2 text-xs text-amber-200 space-y-1.5">
              <button onClick={() => setOnlyUnassignedJurisdiction(false)}>⚠ Sin jurisdicción · Quitar filtro ✕</button>
              {currentUser?.role==="ADMIN" && <>
                <p><strong>{totals.unassignedJurisdiction} sin jurisdicción</strong> · {totals.activeUnassigned} requieren atención inmediata.</p>
                <p>{totals.unassignedDiscarded} descartados · {totals.unassignedResolved} resueltos{totals.unassignedJurisdiction-totals.unassignedDiscarded-totals.unassignedResolved > 0 && ` · ${totals.unassignedJurisdiction-totals.unassignedDiscarded-totals.unassignedResolved} otros`}</p>
                <p>{totals.unassignedGps} con GPS · {totals.unassignedJurisdiction-totals.unassignedGps} sin GPS válido.</p>
                <div className="flex flex-wrap gap-2"><button disabled={repairBusy||!recoverableBatch.length} onClick={()=>void recoverBatch(recoverableBatch)} className="rounded-lg bg-cyan-800 px-2 py-1.5 font-bold text-white disabled:opacity-40">{repairBusy?"Recuperando por GPS…":`Recuperar por GPS (${recoverableBatch.length})`}</button>
                {repairAttempted.length>0&&<button disabled={repairBusy} onClick={()=>{setRepairAttempted([]);setRepairNotice([]);}} className="rounded-lg border border-slate-600 px-2 py-1.5">Reintentar fallidos</button>}</div>
                {repairNotice.length>0&&<div role="status" className="space-y-1">{repairNotice.map((n,i)=><p key={i}>{n}</p>)}</div>}
                <details className="monitor-jurisdiction-details">
                  <summary className="cursor-pointer font-semibold text-cyan-200">Más información y revisión manual</summary>
                  <div className="mt-2 space-y-2 text-slate-300">
                    <p>Se recuperan primero los no descartados. La localidad queda sin confirmar si GeoRef no la identifica.</p>
                    <p>Los descartados permanecen en el historial y no generan zonas calientes. Abrí cada detalle para confirmar una jurisdicción cuando sea necesario.</p>
                    <button className="underline text-cyan-200" onClick={()=>{resetDeskReportFilters();setDeskFocus("locality");}}>Revisar reportes con partido pero sin localidad</button>
                  </div>
                </details>
              </>}
            </div>
          )}
          {deskFocus==="cleanup"&&<p className="rounded-lg border border-amber-800 bg-amber-950/30 p-2 text-xs text-amber-200">Se conservan los pendientes y los casos importantes no descartados. Estos reportes descartados o resueltos de prioridad normal tienen más de 7 días, incluyendo desde su cierre si hay fecha registrada. Solo se retiran sus archivos tras confirmar que no están vinculados a otros casos.</p>}
          {loading ? (
            <div className="mt-2 rounded-xl bg-slate-950 p-4 text-center text-slate-400">Cargando alertas…</div>
          ) : (
            <div className="monitor-report-list space-y-2">
              {filteredReports.slice(0, listLimit).map((report) => (
                <article key={report.id} className={`rounded-xl border bg-slate-950 p-2.5 transition ${alertAgeClass(report)}`}>
                  <div className="flex flex-col gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-slate-800 px-2 py-1 text-xs text-slate-400">#{report.id}</span>
                        <span className={`rounded-lg border px-2 py-1 text-xs font-semibold ${statusClass(report.status)}`}>
                          {statusLabel(report.status)}
                        </span>
                        {report.aiAnalyzed && (
                          <span className={`rounded-lg px-2 py-1 text-[10px] font-black ${
                            reportPriority(report) === "critical" ? "bg-red-600 text-white animate-pulse" :
                            reportPriority(report) === "high" ? "bg-orange-500 text-white" :
                            reportPriority(report) === "medium" ? "bg-yellow-500 text-black" :
                            "bg-emerald-700 text-white"
                          }`}>
                            PRIORIDAD {reportPriority(report) === "critical" ? "CRÍTICA" : reportPriority(report) === "high" ? "ALTA" : reportPriority(report) === "medium" ? "MEDIA" : "BAJA"}
                          </span>
                        )}
                        {alertasSinRevisar.includes(report.id) && (
                          <span className="rounded-full bg-red-600 px-2 py-1 text-[10px] font-black animate-pulse">SIN REVISAR</span>
                        )}
                        {report.assignedTo && (
                          <span className="rounded-full border border-cyan-500/30 bg-cyan-950/40 px-2 py-1 text-[10px] font-bold text-cyan-200">👤 {report.assignedTo.name}</span>
                        )}
                      </div>
                      <h3 className="mt-1 text-sm font-bold">{categoryEmoji(report.category)} {displayCategory(report.category)}</h3>
                      {report.reviewOnly && <p className="mt-1 text-xs font-bold text-amber-300">⚠ Límite superado · revisión manual</p>}
                      <p className={`mt-1 text-xs text-slate-300 ${isInstitutional ? "" : "line-clamp-2"}`}>{report.description || "Detalle protegido · vista institucional"}</p>
                      <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-[11px] text-slate-500">
                        <span>{formatDate(report.createdAt)}</span>
                        {isArchivedReport(report,currentMinute)&&<span className="text-cyan-300">Archivado</span>}
                        {currentUser?.role==="ADMIN" && missingJurisdiction(report) && <span className="text-amber-300">⚠ Sin jurisdicción</span>}
                        {report.imageUrl && <span>📷 Foto</span>}
                        {report.videoUrl && <span>🎥 Video</span>}
                        {report.audioUrl && <span>🎤 Audio</span>}
                        {report.latitude !== null && report.longitude !== null && <span>📍 Ubicación</span>}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap gap-2">
                      {!isInstitutional && <button
                        onClick={() => openReport(report)}
                        className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-600"
                      >
                        Ver detalle
                      </button>}
                      {!isInstitutional && <button
                        onClick={() => setOpenActionsId(openActionsId === report.id ? null : report.id)}
                        className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-800"
                      >
                        {openActionsId === report.id ? "Cerrar acciones" : "Acciones"}
                      </button>}
                    </div>
                  </div>

                  {currentUser?.role==="ADMIN" && deskFocus==="cleanup" && <ReportRetentionButton id={report.id} onSaved={()=>{mutationRevision.current++;void loadReports();}}/>}
                  {!isInstitutional && openActionsId === report.id && (
                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-800 pt-2">
                      <button onClick={() => void changeStatus(report.id, "en_analisis")} disabled={updatingId === report.id} className="rounded-xl bg-blue-600 px-2 py-1.5 text-xs font-semibold disabled:opacity-50">🔎 En análisis</button>
                      <button onClick={() => void changeStatus(report.id, "verificada")} disabled={updatingId === report.id} className="rounded-xl bg-violet-600 px-2 py-1.5 text-xs font-semibold disabled:opacity-50">✓ Verificada</button>
                      <button onClick={() => void changeStatus(report.id, "resuelta")} disabled={updatingId === report.id} className="rounded-xl bg-emerald-600 px-2 py-1.5 text-xs font-semibold disabled:opacity-50">✔ Resuelta</button>
                      <button onClick={() => void changeStatus(report.id, "descartada")} disabled={updatingId === report.id} className="rounded-xl bg-slate-700 px-2 py-1.5 text-xs font-semibold disabled:opacity-50">✕ Descartar</button>
                      <button onClick={() => void changeStatus(report.id, "pendiente")} disabled={updatingId === report.id} className="rounded-xl border border-slate-700 px-2 py-1.5 text-xs font-semibold disabled:opacity-50">↩ Pendiente</button>
                      {report.latitude !== null && report.longitude !== null && (
                        <button onClick={() => highlightInProjection(report)} className="rounded-xl border border-amber-500/50 bg-amber-950/30 px-2 py-1.5 text-xs font-semibold text-amber-200">📺 Proyectar</button>
                      )}
                    </div>
                  )}
                </article>
              ))}

              {filteredReports.length === 0 && (
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-8 text-center text-slate-400">
                  No hay alertas que coincidan con los filtros.
                </div>
              )}

              {filteredReports.length > listLimit && (
                <button
                  onClick={() => setListLimit((value) => value + 12)}
                  className="w-full rounded-2xl border border-slate-700 bg-slate-950 py-3 text-sm font-semibold hover:bg-slate-800"
                >
                  Mostrar más ({filteredReports.length - listLimit} restantes)
                </button>
              )}
            </div>
          )}
        </section>

            )}
          </aside>
        </div>
          </div>
        </div>

        {historyOpen && (
          <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5">
            <div role="dialog" aria-modal="true" aria-label="Historial y estadísticas" className="ops-dialog ops-history ops-compact w-full max-w-6xl rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
              <div className="ops-dialog-heading flex flex-wrap items-center justify-between gap-2 border-b border-slate-800">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-violet-400">Centro de análisis</p>
                  <h2 className="text-xl font-black">Historial y estadísticas</h2>
                  <p className="mt-1 text-sm text-slate-400">Analiza los reportes conservados, incluidos los archivados, dentro de tus permisos.</p>
                </div>
                <button onClick={() => setHistoryOpen(false)} className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-sm font-bold hover:bg-slate-800">✕ Cerrar</button>
              </div>

              <div className="ops-history-filters grid gap-2 md:grid-cols-3 lg:grid-cols-6">
                <input value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} placeholder="N° reporte, texto o localidad" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-violet-500 lg:col-span-2" />
                <select value={historyStatus} onChange={(e) => setHistoryStatus(e.target.value)} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
                  <option value="todos">Todos los estados</option><option value="pendiente">Pendiente</option><option value="en_analisis">En análisis</option><option value="verificada">Verificada</option><option value="resuelta">Resuelta</option><option value="descartada">Descartada</option>
                </select>
                <select value={historyCategory} onChange={(e) => setHistoryCategory(e.target.value)} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
                  {CATEGORIES.map((category) => <option key={category} value={category}>{category === "todas" ? "Todas las categorías" : displayCategory(category)}</option>)}
                </select>
                <select value={historyPriority} onChange={(e) => setHistoryPriority(e.target.value)} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
                  <option value="todas">Todas las prioridades</option><option value="critical">Crítica</option><option value="high">Alta</option><option value="medium">Media</option><option value="low">Baja</option>
                </select>
                <button onClick={() => { setHistorySearch(""); setHistoryStatus("todos"); setHistoryCategory("todas"); setHistoryPriority("todas"); setHistoryTerritory(""); setHistoryFrom(""); setHistoryTo(""); }} className="rounded-xl border border-slate-700 px-3 py-2 text-sm font-bold hover:bg-slate-800">Limpiar filtros</button>
              </div>

              <div className="ops-history-dates grid gap-2 sm:grid-cols-3">
                <label className="text-xs text-slate-400">Jurisdicción<select value={historyTerritory} onChange={(e) => setHistoryTerritory(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"><option value="">Todas las zonas autorizadas</option>{historyTerritories.map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
                <label className="text-xs text-slate-400">Desde<input type="date" value={historyFrom} onChange={(e) => setHistoryFrom(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" /></label>
                <label className="text-xs text-slate-400">Hasta<input type="date" value={historyTo} onChange={(e) => setHistoryTo(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" /></label>
              </div>

              <div className="ops-toolbar shrink-0">
                <button onClick={() => setHistoryTab("historial")} className={`rounded-xl px-4 py-2 text-sm font-black ${historyTab === "historial" ? "bg-violet-600" : "border border-slate-700 bg-slate-950"}`}>📋 Historial ({historyReports.length})</button>
                <button onClick={() => setHistoryTab("estadisticas")} className={`rounded-xl px-4 py-2 text-sm font-black ${historyTab === "estadisticas" ? "bg-violet-600" : "border border-slate-700 bg-slate-950"}`}>📊 Estadísticas</button>
                <button onClick={() => setHistoryTab("zonas")} className={`rounded-xl px-4 py-2 text-sm font-black ${historyTab === "zonas" ? "bg-red-600" : "border border-slate-700 bg-slate-950"}`}>🔥 Zonas calientes</button>
              </div>

              <div className="ops-dialog-scroll">
              {historyTab === "historial" && (
                <div className="space-y-2">
                  {historyReports.length === 0 && <div className="rounded-2xl border border-slate-800 bg-slate-950 p-8 text-center text-slate-400">No hay reportes que coincidan con los filtros.</div>}
                  {historyReports.map((report) => (
                    <button key={report.id} onClick={() => { setHistoryOpen(false); openReport(report); }} className="w-full rounded-2xl border border-slate-800 bg-slate-950 p-3 text-left hover:border-violet-500/60 hover:bg-slate-900">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2"><span className="rounded-lg bg-slate-800 px-2 py-1 text-xs font-black">#{report.id}</span><span className="font-bold">{categoryEmoji(report.category)} {displayCategory(report.category)}</span><span className={`rounded-full border px-2 py-1 text-[11px] font-bold ${statusClass(report.status)}`}>{statusLabel(report.status)}</span></div>
                        <span className="text-xs text-slate-500">{formatDate(report.createdAt)}</span>
                      </div>
                      {report.reviewOnly && <p className="mt-1 text-xs font-bold text-amber-300">⚠ Límite superado · revisión manual</p>}
                      <p className="mt-2 line-clamp-2 text-sm text-slate-300">{report.description || "Detalle protegido · vista institucional"}</p>
                      <p className="mt-1 text-xs text-slate-500">📍 {[report.locality, report.district, report.province].filter(Boolean).join(" · ") || "Ubicación sin nombre"}</p>
                    </button>
                  ))}
                </div>
              )}

              {historyTab === "estadisticas" && (
                <div className="mt-4">
                  <OperationalStatistics reports={historyReports} from={historyFrom} to={historyTo} />
                </div>
              )}

              {historyTab === "zonas" && (
                <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
                  <div className="overflow-hidden rounded-2xl border border-slate-800">
                    <MapaAlertas reports={historyReports} mode="admin" heightClassName="h-[290px] md:h-[340px]" monitorZones={currentUser?.zones ?? []} kioskMode hotZoneMode privacyMode={isInstitutional} />
                  </div>
                  <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                    <h3 className="font-black">🔥 Sectores con mayor concentración</h3>
                    <p className="mt-1 text-xs leading-5 text-slate-500">Hasta 10 sectores con al menos 2 reportes no descartados, agrupados en celdas aproximadas de 1 km. No son límites de delitos ni conclusiones policiales.</p>
                    <div className="mt-3 space-y-2">
                      {hotZoneSummary.length === 0 && <div className="rounded-xl bg-slate-900 p-4 text-sm text-slate-400">Aún no hay suficiente concentración para marcar zonas calientes con estos filtros.</div>}
                      {hotZoneSummary.map((zone, index) => <div key={zone.key} className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="flex items-center justify-between"><b>#{index + 1} · {zone.locality}</b><span className="rounded-full bg-red-500/15 px-2 py-1 text-xs font-black text-red-300">{zone.count} reportes</span></div><p className="mt-1 text-xs text-slate-400">Predomina: {displayCategory(zone.mainCategory)}</p></div>)}
                    </div>
                  </div>
                </div>
              )}
              </div>
            </div>
          </div>
        )}

        {selectedReport && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5">
            <div role="dialog" aria-modal="true" aria-label="Detalle del reporte" className="ops-dialog ops-report ops-compact w-full max-w-6xl rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
              <div className="ops-dialog-heading flex items-start justify-between gap-2 border-b border-slate-800">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">Reporte #{selectedReport.id}</p>
                  <h2 className="text-xl font-black">{categoryEmoji(selectedReport.category)} {displayCategory(selectedReport.category)}</h2>
                  <p className="mt-1 text-sm text-slate-400">{formatDate(selectedReport.createdAt)}</p>
                </div>
                <span className={`rounded-full border px-3 py-1 text-xs font-bold ${statusClass(selectedReport.status)}`}>
                  {statusLabel(selectedReport.status)}
                </span>
              </div>

              <div className={`ops-report-body ${isInstitutional ? "ops-report-readonly" : ""}`}>
                <div className="ops-report-column">
                {selectedReport.reviewOnly && <div className="rounded-xl border border-amber-500/50 bg-amber-950/30 p-3 text-sm text-amber-100"><b>⚠ Límite superado · revisión manual</b><p className="mt-1">Urgencia recibida fuera del cupo. No se difundió a vecinos ni se remitió automáticamente a organismos. Verificá el aviso y coordiná la respuesta si corresponde.</p></div>}
                {isInstitutional && <div className="rounded-2xl border border-sky-700/50 bg-sky-950/30 p-4 text-sm leading-6 text-sky-100">🏛️ Vista institucional: los puntos del mapa son aproximados y los datos sensibles permanecen protegidos.</div>}
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Descripción</p>
                  <p className="mt-2 leading-6 text-slate-200">{selectedReport.description || "Detalle reservado para personal operativo autorizado."}</p>
                </div>

                {!isInstitutional && selectedReport.category === "Mascotas perdidas" && <a href={`/admin/mascotas?reporte=${selectedReport.id}`} className="block rounded-xl border border-teal-500/40 bg-teal-950/30 p-3 text-sm font-bold text-teal-100">🐾 Ver contacto y coincidencias de la mascota →</a>}
                {selectedReport.latitude !== null && selectedReport.longitude !== null && (
                  <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/15 p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">📍 {isInstitutional ? "Zona general" : "Dirección del reporte"}</p>
                    {addressLoading ? (
                      <p className="mt-2 text-sm text-slate-400">Buscando calle y altura…</p>
                    ) : selectedAddress ? (
                      <>
                        <p className="mt-2 text-lg font-bold text-white">{selectedAddress.address}</p>
                        {selectedAddress.area && <p className="mt-1 text-sm text-slate-300">{selectedAddress.area}</p>}
                      </>
                    ) : (
                      <>
                        <p className="mt-2 font-semibold text-slate-200">{[selectedReport.locality, selectedReport.district, selectedReport.province].filter(Boolean).join(" · ") || "Dirección no disponible"}</p>
                        <p className="mt-1 text-xs text-slate-500">{isInstitutional ? "La dirección y las coordenadas exactas están protegidas." : "La ubicación exacta sigue disponible en el mapa operativo."}</p>
                      </>
                    )}
                  </div>
                )}
                {currentUser?.role==="ADMIN" && <ReportJurisdictionEditor key={selectedReport.id} report={selectedReport} onSaved={jurisdictionSaved}/>}
                {(selectedReport.imageUrl || selectedReport.videoUrl || selectedReport.audioUrl) && (
                  <div className="ops-evidence space-y-2">
                    <h3 className="font-bold">Evidencia recibida</h3>
                    {selectedReport.imageUrl && (
                      <img src={selectedReport.imageUrl} alt="Foto de la alerta" className="max-h-[320px] w-full rounded-2xl border border-slate-700 bg-black object-contain" />
                    )}
                    {selectedReport.videoUrl && (
                      <video src={selectedReport.videoUrl} controls className="max-h-[320px] w-full rounded-2xl border border-slate-700 bg-black" />
                    )}
                    {selectedReport.audioUrl && (
                      <audio src={selectedReport.audioUrl} controls className="w-full" />
                    )}
                  </div>
                )}

                {selectedReport.category !== "Mascotas perdidas" && selectedReport.imageUrl && (
                  <div className="rounded-2xl border border-cyan-500/30 bg-cyan-950/20 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                          🚗 Seguimiento de vehículo
                        </p>
                        <p className="mt-1 text-xs leading-5 text-slate-400">
                          Agrega esta foto a la lista de vehículos que el Centro de Monitoreo debe seguir.
                        </p>
                      </div>

                      {vehicleWatches.some(
                        (vehicle) => vehicle.sourceReportId === selectedReport.id
                      ) && (
                        <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-1 text-[10px] font-black text-emerald-300">
                          EN SEGUIMIENTO
                        </span>
                      )}
                    </div>

                    <button
                      onClick={() => void addVehicleToWatch(selectedReport.id)}
                      disabled={
                        vehicleWatchActionId === selectedReport.id ||
                        vehicleWatches.some(
                          (vehicle) => vehicle.sourceReportId === selectedReport.id
                        )
                      }
                      className="mt-4 w-full rounded-xl bg-cyan-600 px-4 py-3 font-bold text-white hover:bg-cyan-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                    >
                      {vehicleWatches.some(
                        (vehicle) => vehicle.sourceReportId === selectedReport.id
                      )
                        ? "✓ Vehículo en seguimiento"
                        : vehicleWatchActionId === selectedReport.id
                        ? "Agregando..."
                        : "🚗 Poner vehículo en seguimiento"}
                    </button>
                  </div>
                )}

                </div>
                <div className="ops-report-column">
                {!isInstitutional && <div className="rounded-2xl border border-blue-500/30 bg-blue-950/20 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-blue-300">👤 Responsable operativo</p>
                      <p className="mt-1 font-bold text-white">
                        {selectedReport.assignedTo ? `Atendida por ${selectedReport.assignedTo.name}` : "Alerta todavía sin asignar"}
                      </p>
                      {selectedReport.acknowledgedAt && <p className="mt-1 text-xs text-emerald-300">Revisada: {formatDate(selectedReport.acknowledgedAt)}</p>}
                      {selectedReport.assignedAt && <p className="mt-1 text-xs text-slate-400">Asignada {relativeTime(selectedReport.assignedAt)}</p>}
                    </div>
                    {selectedReport.assignedTo ? (
                      <button onClick={() => void reportOperation(selectedReport.id, "release")} disabled={operationLoading} className="rounded-xl border border-slate-600 bg-slate-900 px-4 py-3 text-sm font-bold disabled:opacity-50">Liberar alerta</button>
                    ) : (
                      <button onClick={() => void reportOperation(selectedReport.id, currentUser?.id ? "claim" : "acknowledge")} disabled={operationLoading} className="rounded-xl bg-blue-600 px-4 py-3 text-sm font-black hover:bg-blue-500 disabled:opacity-50">{operationLoading ? "Guardando…" : currentUser?.id ? "✋ Tomar alerta" : "✓ Marcar como revisada"}</button>
                    )}
                  </div>
                </div>}

                {!isInstitutional && !selectedReport.reviewOnly && selectedReport.category !== "Mascotas perdidas" && (
                  <div className="rounded-2xl border border-emerald-500/25 bg-emerald-950/15 p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">📡 Derivación operativa automática</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">Los accesos operativos activos de esta jurisdicción reciben el incidente según su tipo de servicio.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {routedServices(selectedReport.category).map((service) => (
                        <span key={service} className="rounded-full border border-emerald-500/30 bg-slate-950 px-3 py-1.5 text-xs font-bold text-emerald-200">✓ {service}</span>
                      ))}
                    </div>
                  </div>
                )}

                {!isInstitutional && <div className="rounded-2xl border border-violet-500/25 bg-violet-950/15 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-violet-300">🕒 Línea de tiempo del incidente</p>
                  <div className="mt-4 space-y-3 border-l-2 border-violet-500/30 pl-4">
                    {timeline.length === 0 && <p className="text-sm text-slate-500">Cargando actividad…</p>}
                    {timeline.map((event) => (
                      <div key={event.id} className="relative rounded-xl bg-slate-950 p-3">
                        <span className="absolute -left-[23px] top-4 h-3 w-3 rounded-full border-2 border-violet-300 bg-slate-950" />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <b className="text-sm text-slate-200">{event.action === "REPORT_CREATED" ? "Alerta recibida" : event.action === "REPORT_CLAIMED" ? "Operador asignado" : event.action === "REPORT_STATUS_CHANGED" ? "Estado actualizado" : event.action === "REPORT_ACKNOWLEDGED" ? "Alerta revisada" : event.action === "REPORT_RELEASED" ? "Alerta liberada" : event.action === "REPORT_JURISDICTION_ASSIGNED" ? "Jurisdicción asignada" : "Actividad registrada"}</b>
                          <span className="text-[11px] text-slate-500">{formatDate(event.createdAt)}</span>
                        </div>
                        <p className="mt-1 text-xs text-slate-400">{event.details || event.actorName} · {event.actorName}</p>
                      </div>
                    ))}
                  </div>
                </div>}

{!isInstitutional && selectedReport.category !== "Mascotas perdidas" && <div className="rounded-2xl border border-cyan-500/30 bg-cyan-950/20 p-4">
  <div>
    <p className="text-xs font-bold uppercase tracking-wider text-cyan-300">
      🤖 Análisis IA
    </p>

    <p className="mt-1 text-xs text-slate-400">
      Análisis automático de prioridad, categoría, posible spam y contexto del reporte.
    </p>
  </div>

  {!aiResult && !aiLoading && (
    <button
      onClick={() => void analyzeReportWithAi(selectedReport.id)}
      className="mt-4 w-full rounded-xl bg-cyan-600 px-4 py-3 font-bold text-white hover:bg-cyan-500"
    >
      🤖 Analizar ahora / reintentar
    </button>
  )}

  {aiLoading && (
    <div className="mt-4 rounded-xl border border-cyan-500/20 bg-slate-950 p-4 text-sm text-cyan-200">
      Analizando reporte y buscando posibles alertas relacionadas...
    </div>
  )}

  {aiError && (
    <div className="mt-4 rounded-xl border border-red-500/30 bg-red-950/30 p-4 text-sm text-red-300">
      {aiError}
    </div>
  )}

  {aiResult && (
    <div className="mt-4 space-y-4">

      <div className="grid gap-3 sm:grid-cols-2">

        <div className="rounded-xl border border-slate-700 bg-slate-950 p-3">
          <p className="text-xs uppercase tracking-wider text-slate-500">
            Prioridad IA
          </p>

          <p className="mt-1 font-bold text-cyan-200">
            {aiResult.priority === "critical"
              ? "🔴 CRÍTICA"
              : aiResult.priority === "high"
              ? "🟠 ALTA"
              : aiResult.priority === "medium"
              ? "🟡 MEDIA"
              : "🟢 BAJA"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-700 bg-slate-950 p-3">
          <p className="text-xs uppercase tracking-wider text-slate-500">
            Confianza
          </p>

          <p className="mt-1 font-bold text-cyan-200">
            {Math.round(aiResult.confidence * 100)}%
          </p>
        </div>

        <div className="rounded-xl border border-slate-700 bg-slate-950 p-3">
          <p className="text-xs uppercase tracking-wider text-slate-500">
            Categoría sugerida
          </p>

          <p className="mt-1 font-bold text-slate-200">
            {displayCategory(aiResult.category)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-700 bg-slate-950 p-3">
          <p className="text-xs uppercase tracking-wider text-slate-500">
            Posible spam
          </p>

          <p className="mt-1 font-bold text-slate-200">
            {aiResult.possibleSpam ? "⚠️ Sí" : "✓ No"}
          </p>
        </div>

      </div>

      <div className="rounded-xl border border-slate-700 bg-slate-950 p-3">
        <p className="text-xs uppercase tracking-wider text-slate-500">
          Resumen IA
        </p>

        <p className="mt-2 leading-6 text-slate-200">
          {aiResult.summary}
        </p>
      </div>

      <div className="rounded-xl border border-slate-700 bg-slate-950 p-3">
        <p className="text-xs uppercase tracking-wider text-slate-500">
          Evaluación
        </p>

        <p className="mt-2 leading-6 text-slate-300">
          {aiResult.reason}
        </p>
      </div>

      <div
        className={`rounded-xl border p-4 ${
          aiResult.relatedReports
            ? "border-violet-500/40 bg-violet-950/30"
            : "border-slate-700 bg-slate-950"
        }`}
      >
        <p className="text-xs font-bold uppercase tracking-wider text-violet-300">
          🔗 Alertas posiblemente relacionadas
        </p>

        {aiResult.relatedReports ? (
          <>
            <p className="mt-3 text-lg font-black text-white">
              {aiResult.relatedReportIds
                .map((id) => `#${id}`)
                .join(" · ")}
            </p>

            <p className="mt-2 leading-6 text-slate-200">
              {aiResult.relationSummary}
            </p>

            {relatedSearch &&
              relatedSearch.candidates.length > 0 && (
                <div className="mt-4 space-y-2">

                  {relatedSearch.candidates
                    .filter((candidate) =>
                      aiResult.relatedReportIds.includes(candidate.id)
                    )
                    .map((candidate) => (
                      <div
                        key={candidate.id}
                        className="rounded-lg border border-violet-500/20 bg-black/20 px-3 py-2 text-sm text-slate-300"
                      >
                        <span className="font-bold text-white">
                          #{candidate.id}
                        </span>

                        {" · "}
                        {displayCategory(candidate.category)}

                        {" · "}
                        {candidate.distanceMeters} m
                      </div>
                    ))}

                </div>
              )}
          </>
        ) : (
          <>
            <p className="mt-2 leading-6 text-slate-400">
              {aiResult.relationSummary}
            </p>

            <p className="mt-2 text-xs text-slate-500">
              No se encontraron coincidencias suficientes para relacionar esta alerta con otra.
            </p>
          </>
        )}
      </div>

      <button
        onClick={() => void analyzeReportWithAi(selectedReport.id)}
        className="w-full rounded-xl border border-cyan-500/30 bg-cyan-950/30 px-4 py-3 font-bold text-cyan-200 hover:bg-cyan-950/50"
      >
        ↻ Volver a analizar
      </button>

    </div>
  )} 
</div>}
                </div>
              </div>
              <div className="ops-report-footer">
                {!isInstitutional && <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Cambiar estado</p>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => void changeStatus(selectedReport.id, "en_analisis")} disabled={updatingId === selectedReport.id} className="rounded-xl bg-blue-600 px-3 py-2 text-sm font-semibold disabled:opacity-50">🔎 En análisis</button>
                    <button onClick={() => void changeStatus(selectedReport.id, "verificada")} disabled={updatingId === selectedReport.id} className="rounded-xl bg-violet-600 px-3 py-2 text-sm font-semibold disabled:opacity-50">✓ Verificada</button>
                    <button onClick={() => void changeStatus(selectedReport.id, "resuelta")} disabled={updatingId === selectedReport.id} className="rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold disabled:opacity-50">✔ Resuelta</button>
                    <button onClick={() => void changeStatus(selectedReport.id, "descartada")} disabled={updatingId === selectedReport.id} className="rounded-xl bg-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-50">✕ Descartar</button>
                  </div>
                </div>}

                {!isInstitutional && selectedReport.latitude !== null && selectedReport.longitude !== null && (
                  <button
                    onClick={() => highlightInProjection(selectedReport)}
                    className="ops-button rounded-xl border border-amber-400/50 bg-amber-500/15 font-black text-amber-200 hover:bg-amber-500/25"
                  >
                    📺 Resaltar 2 min en la proyección
                  </button>
                )}

                <button
                  onClick={returnToMap}
                  className="ops-button rounded-xl bg-red-600 font-black hover:bg-red-500"
                >
                  ← Volver al mapa principal
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
