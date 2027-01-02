"use client";

import { activitySeries, summarizeReports } from "@/lib/monitorAnalytics.mjs";

type StatsReport = {
  id: number;
  category: string;
  status: string;
  createdAt: string;
  acknowledgedAt?: string | null;
  resolvedAt?: string | null;
  aiPriority?: string | null;
  locality?: string | null;
  district?: string | null;
  province?: string | null;
};

const COLORS = ["bg-red-500", "bg-orange-500", "bg-yellow-500", "bg-cyan-500", "bg-violet-500", "bg-emerald-500"];

function Bars({ title, values, labels }: { title: string; values: Array<[string, number]>; labels?: Record<string, string> }) {
  const max = Math.max(1, ...values.map(([, count]) => count));
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
      <h3 className="font-black">{title}</h3>
      <div className="mt-4 space-y-3">
        {values.length === 0 && <p className="text-sm text-slate-500">Sin datos para este período.</p>}
        {values.map(([name, count], index) => (
          <div key={name}>
            <div className="mb-1 flex items-center justify-between gap-3 text-xs">
              <span className="truncate text-slate-300">{labels?.[name] || name}</span>
              <b className="tabular-nums">{count}</b>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-800">
              <div className={`h-full rounded-full ${COLORS[index % COLORS.length]}`} style={{ width: `${Math.max(4, (count / max) * 100)}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function OperationalStatistics({ reports, from = "", to = "" }: { reports: StatsReport[]; from?: string; to?: string }) {
  const stats = summarizeReports(reports);
  const days = activitySeries(reports, from, to);
  const dayMax = Math.max(1, ...days.map(day => day.count));

  return (
    <div className="ops-compact space-y-2">
      <div className="ops-toolbar ops-counts">
        {[
          ["Reportes", stats.total, "text-white"],
          ["Sin cerrar", stats.active, "text-orange-300"],
          ["Resueltos", stats.resolved, "text-emerald-300"],
          ["Descartados", stats.discarded, "text-slate-300"],
          ["Resolución", stats.resolutionPercent === null ? "—" : `${stats.resolutionPercent}%`, "text-cyan-300"],
          ["Respuesta promedio", stats.averageResponse === null ? "Sin datos" : `${stats.averageResponse} min · ${stats.responseSamples} casos`, "text-violet-300"],
        ].map(([label, value, color]) => (
          <div key={String(label)} className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
            <p className="text-xs text-slate-500">{label}</p>
            <p className={`mt-1 text-2xl font-black ${color}`}>{value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div className="flex items-end justify-between">
          <div><h3 className="font-black">{from || to ? "Actividad del período" : "Actividad de los últimos 7 días"}</h3><p className="mt-1 text-xs text-slate-500">Reportes recibidos · hora argentina</p></div>
          <span className="text-xs font-bold text-cyan-300">{days.length ? `${days[0].from} a ${days[days.length-1].to}` : "Sin período válido"}</span>
        </div>
        <div className="mt-3 flex h-36 items-end gap-2 overflow-x-auto">
          {days.map((day) => (
            <div key={day.key} title={`${day.from} a ${day.to}`} className="flex min-w-12 h-full flex-1 flex-col items-center justify-end gap-2">
              <b className="text-xs tabular-nums text-slate-300">{day.count}</b>
              <div className="w-full rounded-t-lg bg-gradient-to-t from-cyan-700 to-cyan-400 transition-all" style={{ height: `${(day.count / dayMax) * 84}px` }} />
              <span className="text-[10px] uppercase text-slate-500">{day.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <Bars title="Por categoría" values={stats.categories} labels={{"Delito / Robo":"Hurto / Robo / Disturbio"}} />
        <Bars title="Por prioridad" values={stats.priorities} labels={{ critical: "🔴 Crítica", high: "🟠 Alta", medium: "🟡 Media", low: "🟢 Baja" }} />
        <Bars title="Por estado" values={stats.statuses} labels={{ pendiente: "Pendiente", en_analisis: "En análisis", verificada: "Verificada", resuelta: "Resuelta", descartada: "Descartada" }} />
        <Bars title="Localidades con más reportes" values={stats.localities} />
        <Bars title="Horarios con mayor actividad" values={stats.peakHours} />
      </div>

      <p className="rounded-xl border border-cyan-500/20 bg-cyan-950/20 p-3 text-xs leading-5 text-cyan-100/70">
        Los resultados respetan los filtros seleccionados y la jurisdicción habilitada para el operador. Incluyen descartados y archivos conservados; la resolución es sobre el total filtrado. La respuesta mide el tiempo hasta el primer reconocimiento, en los casos con datos válidos. Las estadísticas son apoyo para la gestión y no representan una conclusión policial.
      </p>
    </div>
  );
}
