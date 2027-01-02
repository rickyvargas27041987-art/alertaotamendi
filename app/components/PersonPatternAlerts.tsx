"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type PersonPatternAlert = {
  id: number;
  category: string;
  triggerReportId: number;
  reportIds: number[];
  reportCount: number;
  centerLatitude: number | null;
  centerLongitude: number | null;
  radiusKm: number;
  timeWindowMinutes: number;
  summary: string;
  reason: string | null;
  confidence: number | null;
  status: string;
  lastReportAt: string;
  createdAt: string;
  updatedAt: string;
  mapActive?: boolean;
};

type Props = {
  open?: boolean;
  onClose?: () => void;
  onOpenReport: (reportId: number) => void;
};

export default function PersonPatternAlerts({
  onOpenReport,
  open = false,
  onClose,
}: Props) {
  const [alerts, setAlerts] = useState<PersonPatternAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState<number[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);

  const initializedRef = useRef(false);
  const knownAlertsRef = useRef(new Set<number>());

  const playPatternAlarm = useCallback(() => {
    try {
      const AudioContextClass =
        window.AudioContext ||
        (
          window as typeof window & {
            webkitAudioContext?: typeof AudioContext;
          }
        ).webkitAudioContext;

      if (!AudioContextClass) return;

      const audioContext = new AudioContextClass();

      const tone = (
        frequency: number,
        start: number,
        duration: number
      ) => {
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();

        oscillator.connect(gain);
        gain.connect(audioContext.destination);

        oscillator.frequency.value = frequency;
        oscillator.type = "sine";

        gain.gain.setValueAtTime(
          0.2,
          audioContext.currentTime + start
        );

        gain.gain.exponentialRampToValueAtTime(
          0.01,
          audioContext.currentTime + start + duration
        );

        oscillator.start(
          audioContext.currentTime + start
        );

        oscillator.stop(
          audioContext.currentTime + start + duration
        );
      };

      tone(880, 0, 0.22);
      tone(660, 0.28, 0.22);
      tone(880, 0.56, 0.22);
      tone(1100, 0.84, 0.4);

      window.setTimeout(() => {
        void audioContext.close();
      }, 1600);
    } catch (error) {
      console.error(
        "No se pudo reproducir la alarma de patrón:",
        error
      );
    }
  }, []);

  const loadAlerts = useCallback(async () => {
    try {
      const response = await fetch(
        "/api/person-pattern-alerts",
        {
          cache: "no-store",
        }
      );

      const data = await response.json();

      if (
        !response.ok ||
        !data.success ||
        !Array.isArray(data.alerts)
      ) {
        setLoadFailed(true);
        if (response.status === 401 || response.status === 403) setAlerts([]);
        return;
      }

      setLoadFailed(false);
      const nextAlerts =
        data.alerts as PersonPatternAlert[];

      setAlerts(nextAlerts);

      const fresh = nextAlerts.filter(alert => alert.mapActive !== false);
      const hasNew = fresh.some(alert => !knownAlertsRef.current.has(alert.id));
      for (const alert of nextAlerts) knownAlertsRef.current.add(alert.id);
      if (initializedRef.current && hasNew) playPatternAlarm();
      initializedRef.current = true;
    } catch (error) {
      setLoadFailed(true);
      console.error(
        "Error cargando alertas de patrón:",
        error
      );
    } finally {
      setLoading(false);
    }
  }, [playPatternAlarm]);

  useEffect(() => {
    void loadAlerts();

    const interval = window.setInterval(
      () => void loadAlerts(),
      3000
    );

    return () => {
      window.clearInterval(interval);
    };
  }, [loadAlerts]);

  async function changeStatus(
    id: number,
    status:
      | "pendiente"
      | "en_revision"
      | "resuelta"
      | "descartada"
  ) {
    try {
      setActionId(id);

      const response = await fetch(
        "/api/person-pattern-alerts",
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            id,
            status,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        window.alert(
          data.error ||
            "No se pudo actualizar la alerta de patrón."
        );
        return;
      }

      await loadAlerts();
    } catch (error) {
      console.error(error);
      window.alert(
        "Error al actualizar la alerta de patrón."
      );
    } finally {
      setActionId(null);
    }
  }

  const alert = open
    ? alerts.find(item => item.id === selectedId) ?? alerts[0]
    : alerts.find(item => item.mapActive === true && !dismissed.includes(item.id));

  if (!open && (loading || !alert || loadFailed)) return null;

  function closePanel() {
    if (alert) setDismissed(previous => previous.includes(alert.id) ? previous : [...previous, alert.id]);
    onClose?.();
  }
  function openReport(reportId: number) {
    closePanel();
    onOpenReport(reportId);
  }

  return (
    <div role={open ? "dialog" : "region"} aria-label="Perímetros preventivos" aria-modal={open || undefined}
      className={open ? "fixed inset-0 z-[99998] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm" : "fixed bottom-4 right-4 z-[99998] w-[calc(100%-2rem)] max-w-lg"}>
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 p-3">
          <div><h2 className="font-black text-white">Perímetros preventivos</h2><p className="text-xs text-slate-400">{open ? "Patrones vigentes y pendientes de revisión" : "Nueva coincidencia por revisar"}</p></div>
          <button type="button" onClick={closePanel} aria-label="Cerrar panel sin cambiar el estado" className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold hover:bg-slate-800">Cerrar</button>
        </div>
        {open && <div className="border-b border-slate-800 p-3">
          {loadFailed && <p role="status" className="mb-2 rounded-lg bg-amber-950 p-2 text-sm text-amber-200">No se pudo actualizar la lista. {alerts.length ? "Se muestran los datos recibidos anteriormente." : "Reintentando…"}</p>}
          {alerts.length > 0 && <>
            <div className="mb-2 flex flex-wrap gap-2 text-xs font-semibold"><span className="rounded-lg bg-emerald-950 px-3 py-2 text-emerald-200">Vigentes: {alerts.filter(item => item.mapActive === true).length}</span><span className="rounded-lg bg-slate-800 px-3 py-2 text-slate-200">Pendientes de revisión: {alerts.length}</span></div>
            <label className="block text-xs text-slate-400">Seleccionar coincidencia
              <select value={alert?.id ?? ""} onChange={event => setSelectedId(Number(event.target.value))} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-sm text-white">
                {alerts.map(item => <option key={item.id} value={item.id}>#{item.id} · {item.category} · {item.mapActive === true ? "Vigente" : "No vigente"} · {item.reportCount} reportes</option>)}
              </select>
            </label>
          </>}
          {!alert && !loadFailed && <p className="py-5 text-center text-sm text-slate-300">{loading ? "Cargando perímetros…" : "No hay perímetros pendientes de revisión."}</p>}
        </div>}
        {alert && <>
      <div className="border-b border-amber-400/30 bg-amber-500/15 p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-amber-400 px-3 py-1 text-[11px] font-black uppercase tracking-[0.14em] text-black">
              {alert.mapActive === false ? "Revisión de patrón anterior" : "⚠️ Alerta preventiva generada"}
            </div>

            <h2 className="mt-3 text-xl font-black text-white">
              {alert.category === "Vehículo sospechoso" ? "🚗" : "👤"} {alert.reportCount} reportes coincidentes
            </h2>

            <p className="mt-1 text-sm font-semibold text-amber-100">
              {alert.category} · misma zona
            </p>
          </div>

          <span className="rounded-xl border border-amber-400/30 bg-black/30 px-3 py-2 text-xs font-bold text-amber-200">
            Posible coincidencia
          </span>
        </div>
      </div>

      <div className="space-y-3 p-4">
        <p className="text-sm leading-5 text-slate-200">
          {alert.summary}
        </p>
        {alert.mapActive === false && <p className="text-xs text-amber-200">Perímetro no vigente; queda pendiente de revisión.</p>}

        {alert.reason && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
              Motivo de la coincidencia
            </p>
            <p className="mt-1 text-xs leading-5 text-slate-300">
              {alert.reason}
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2">
            <span className="text-slate-500">Zona:</span>{" "}
            <strong>hasta {alert.radiusKm} km</strong>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2">
            <span className="text-slate-500">Ventana:</span>{" "}
            <strong>{alert.timeWindowMinutes} min</strong>
          </div>
        </div>

        <div>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
            Reportes relacionados
          </p>

          <div className="flex flex-wrap gap-2">
            {alert.reportIds.map((reportId) => (
              <button
                key={reportId}
                onClick={() => openReport(reportId)}
                className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/20"
              >
                #{reportId}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <button
            onClick={() =>
              openReport(alert.triggerReportId)
            }
            className="rounded-xl bg-amber-400 px-3 py-3 text-xs font-black text-black hover:bg-amber-300"
          >
            Abrir último reporte
          </button>

          <button
            disabled={actionId === alert.id || loadFailed}
            onClick={() =>
              void changeStatus(
                alert.id,
                "en_revision"
              )
            }
            className="rounded-xl border border-blue-400/30 bg-blue-500/15 px-3 py-3 text-xs font-bold text-blue-200 hover:bg-blue-500/25 disabled:opacity-50"
          >
            En revisión
          </button>

          <button
            disabled={actionId === alert.id || loadFailed}
            onClick={() =>
              void changeStatus(
                alert.id,
                "resuelta"
              )
            }
            className="rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-3 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
          >
            Resolver
          </button>
        </div>

        <button
          disabled={actionId === alert.id || loadFailed}
          onClick={() =>
            void changeStatus(
              alert.id,
              "descartada"
            )
          }
          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-400 hover:bg-slate-800 disabled:opacity-50"
        >
          Descartar coincidencia
        </button>

        <p className="text-[10px] leading-4 text-slate-500">
          Esta alerta es preventiva: informa coincidencias entre reportes y no identifica ni acusa a ninguna persona.
        </p>
      </div>
        </>}
      </div>
    </div>
  );
}
