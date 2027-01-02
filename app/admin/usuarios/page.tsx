"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { zoneKey } from "@/lib/centerZones.mjs";
import { monitoringHasAccess, type CenterLicense } from "@/lib/centerLicense";
import { retirementBlock } from "@/lib/userRetirement";
import { priceLabel } from "@/lib/customPricing";

type Zone = { province: string; district: string; locality: string | null };
type Province = { id: string; nombre: string };
type LocalityOption = { id: string; name: string };
type User = {
  id: number;
  username: string;
  name: string;
  role: string;
  organizationType: string;
  active: boolean;
  archivedAt: string | null;
  mpPlanId: string | null;
  lastLoginAt: string | null;
  zones: Zone[];
  centerId: number | null;
  center?: CenterLicense | null;
  billingEmail: string | null;
  subscriptionPlan: string;
  subscriptionStatus: string;
  subscriptionStartedAt: string | null;
  subscriptionEndsAt: string | null;
  subscriptionAutoRenew: boolean;
  mpStatus: string | null;
  mpLastPaymentAt: string | null;
  customMonthlyCents: number | null;
  customAnnualCents: number | null;
  customCheckoutCents: number | null;
  customCheckoutPlan: string | null;
  customCheckoutState: string | null;
  customCheckoutUrl: string | null;
  mpPreapprovalId: string | null;
};

const planLabel: Record<string, string> = {
  COURTESY: "Cortesía",
  TRIAL: "Prueba",
  MONTHLY: "Mensual",
  ANNUAL: "Anual",
};
const statusLabel: Record<string, string> = {
  ACTIVE: "Activa",
  PENDING: "Pendiente",
  PAST_DUE: "Pago pendiente",
  SUSPENDED: "Suspendida",
  CANCELED: "Cancelada",
};
const roleLabel: Record<string, string> = {
  ADMIN: "Superadministrador",
  CENTER_ADMIN: "Administrador del organismo",
  OPERATOR: "Operador",
  INSTITUTIONAL: "Visualizador / Consulta",
};

const organizationLabel: Record<string, string> = {
  POLICE: "Policía",
  FIRE: "Bomberos",
  MEDICAL: "Salud / Emergencias médicas",
  CIVIL_DEFENSE: "Defensa Civil",
  MUNICIPAL: "Municipio / Centro de Monitoreo",
};

const organizationIcon: Record<string, string> = {
  POLICE: "🚓",
  FIRE: "🚒",
  MEDICAL: "🚑",
  CIVIL_DEFENSE: "🛡️",
  MUNICIPAL: "🏛️",
};

const organizationPermissions: Record<string, string[]> = {
  POLICE: ["Hurto / Robo / Disturbio", "Personas sospechosas", "Vehículos sospechosos", "Accidentes", "Emergencias"],
  FIRE: ["Incendios", "Accidentes", "Emergencias"],
  MEDICAL: ["Accidentes", "Emergencias"],
  CIVIL_DEFENSE: ["Defensa Civil", "Incendios", "Accidentes", "Emergencias"],
  MUNICIPAL: ["Todas las categorías"],
};

function statusClass(status: string) {
  if (status === "ACTIVE") return "bg-emerald-500/10 text-emerald-300 border-emerald-500/30";
  if (status === "PENDING") return "bg-amber-500/10 text-amber-300 border-amber-500/30";
  return "bg-red-500/10 text-red-300 border-red-500/30";
}

type AccessScope = "DISTRICT" | "LOCALITY";

function UserAccessEditor({
  user,
  provinces,
  disabled,
  save,
}: {
  user: User;
  provinces: Province[];
  disabled: boolean;
  save: (body: Record<string, unknown>) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [assigned, setAssigned] = useState<Zone[]>([]);
  const [originalKeys, setOriginalKeys] = useState<string[]>([]);
  const [role, setRole] = useState(user.role);
  const [organizationType, setOrganizationType] = useState(user.organizationType || "MUNICIPAL");
  const [provinceId, setProvinceId] = useState("");
  const [scope, setScope] = useState<AccessScope>(user.zones[0]?.locality ? "LOCALITY" : "DISTRICT");
  const [district, setDistrict] = useState(user.zones[0]?.district ?? "");
  const [locality, setLocality] = useState(user.zones[0]?.locality ?? "");
  const [districts, setDistricts] = useState<string[]>([]);
  const [localities, setLocalities] = useState<LocalityOption[]>([]);
  const [localError, setLocalError] = useState("");

  function openEditor() {
    setAssigned(user.zones.map(zone => ({ ...zone })));
    setOriginalKeys(user.zones.map(zoneKey).sort());
    setRole(user.role);
    setOrganizationType(user.organizationType || "MUNICIPAL");
    setProvinceId("");
    setScope("DISTRICT");
    setDistrict("");
    setLocality("");
    setLocalError("");
    setOpen(true);
  }

  useEffect(() => {
    if (!open || !provinceId) return;
    const controller = new AbortController();
    fetch(`/api/admin/jurisdictions?provinceId=${encodeURIComponent(provinceId)}`, { cache: "no-store", signal: controller.signal })
      .then(response => response.json())
      .then(data => { if (!controller.signal.aborted) { if (data.success) setDistricts(data.districts ?? []); else setLocalError(data.error || "No se pudieron cargar los partidos."); } })
      .catch(() => { if (!controller.signal.aborted) setLocalError("No se pudieron cargar los partidos."); });
    return () => controller.abort();
  }, [open, provinceId]);

  useEffect(() => {
    if (!open || scope !== "LOCALITY" || !provinceId || !district) return;
    const controller = new AbortController();
    fetch(`/api/admin/jurisdictions?provinceId=${encodeURIComponent(provinceId)}&district=${encodeURIComponent(district)}`, { cache: "no-store", signal: controller.signal })
      .then(response => response.json())
      .then(data => { if (!controller.signal.aborted) { if (data.success) setLocalities(data.localities ?? []); else setLocalError(data.error || "No se pudieron cargar las localidades."); } })
      .catch(() => { if (!controller.signal.aborted) setLocalError("No se pudieron cargar las localidades."); });
    return () => controller.abort();
  }, [district, open, provinceId, scope]);

  function addZone() {
    const province = provinces.find(item => item.id === provinceId)?.nombre ?? "";
    if (!province || !districts.includes(district) || (scope === "LOCALITY" && !localities.some(item => item.name === locality))) {
      setLocalError("Seleccioná una jurisdicción completa del listado."); return;
    }
    const zone = { province, district, locality: scope === "LOCALITY" ? locality : null };
    if (assigned.some(item => zoneKey(item) === zoneKey(zone))) { setLocalError("Esa jurisdicción ya está asignada."); return; }
    setAssigned(current => [...current, zone]); setLocalError("");
    setProvinceId(""); setDistrict(""); setLocality(""); setDistricts([]); setLocalities([]);
  }

  async function submit() {
    if (provinceId) { setLocalError("Agregá la jurisdicción seleccionada o limpiá el selector antes de guardar."); return; }
    const changed = JSON.stringify(assigned.map(zoneKey).sort()) !== JSON.stringify(originalKeys);
    if (changed && !assigned.length) { setLocalError("Conservá al menos una jurisdicción."); return; }
    setLocalError("");
    const saved = await save({ role, organizationType, ...(changed ? { zones: assigned, expectedZones: originalKeys } : {}) });
    if (saved) setOpen(false);
  }

  if (!open) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={openEditor}
        className="rounded-xl border border-amber-700/70 bg-amber-950/30 px-4 py-2 text-sm font-bold text-amber-200 disabled:opacity-50"
      >
        ✏️ Editar organismo, rol y jurisdicción
      </button>
    );
  }

  return (
    <div className="mt-4 rounded-2xl border border-amber-700/60 bg-slate-950/80 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-black text-amber-200">Editar acceso</p>
          <p className="text-xs text-slate-400">Agregá o quitá zonas individualmente. Las demás se conservan.</p>
        </div>
        <button type="button" onClick={() => setOpen(false)} className="text-sm font-bold text-slate-400">Cerrar</button>
      </div>

      {localError && <div className="mt-3 rounded-xl border border-red-800 bg-red-950/40 p-3 text-sm text-red-200">{localError}</div>}

      <div className="mt-3 space-y-2">
        <p className="text-sm font-bold text-slate-200">Jurisdicciones asignadas ({assigned.length})</p>
        {assigned.length === 0 && <p className="text-xs text-amber-300">Sin zonas asignadas.</p>}
        {assigned.map((zone, index) => <div key={index} className="flex items-center justify-between gap-2 rounded-lg border border-slate-700 p-2 text-sm">
          <span>{zone.province} · {zone.district} · {zone.locality ?? "Partido completo"}</span>
          <button type="button" disabled={disabled} onClick={() => setAssigned(current => current.filter((_, i) => i !== index))} className="text-xs font-bold text-red-300">Quitar</button>
        </div>)}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-slate-300">Organismo
          <select value={organizationType} onChange={(event) => setOrganizationType(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3">
            {user.role === "ADMIN" && <option value="MUNICIPAL">Administración general</option>}
            <option value="MUNICIPAL">Municipio / Centro de Monitoreo</option>
            <option value="POLICE">Policía</option>
            <option value="FIRE">Bomberos</option>
            <option value="MEDICAL">Salud / Emergencias médicas</option>
            <option value="CIVIL_DEFENSE">Defensa Civil</option>
          </select>
        </label>
        <label className="text-sm text-slate-300">Rol
          <select value={role} onChange={(event) => setRole(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3">
            {user.role === "ADMIN" && <option value="ADMIN">Superadministrador</option>}
            <option value="OPERATOR">Operador</option>
            <option value="INSTITUTIONAL">Visualizador / Consulta</option>
            <option value="CENTER_ADMIN">Administrador del organismo</option>
          </select>
        </label>
        <label className="text-sm text-slate-300">Provincia
          <select
            value={provinceId}
            onChange={(event) => { setProvinceId(event.target.value); setDistrict(""); setLocality(""); setDistricts([]); setLocalities([]); }}
            className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3"
          >
            <option value="">Seleccionar provincia</option>
            {provinces.map((province) => <option key={province.id} value={province.id}>{province.nombre}</option>)}
          </select>
        </label>
        <label className="text-sm text-slate-300">Alcance territorial
          <select
            value={scope}
            onChange={(event) => { const value = event.target.value as AccessScope; setScope(value); if (value === "DISTRICT") setLocality(""); }}
            className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3"
          >
            <option value="DISTRICT">Partido / departamento completo</option>
            <option value="LOCALITY">Una localidad específica</option>
          </select>
        </label>
        <label className="text-sm text-slate-300">Partido / departamento
          <select
            value={district}
            onChange={(event) => { setDistrict(event.target.value); setLocality(""); setLocalities([]); }}
            className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3"
            disabled={!provinceId}
          >
            <option value="">Seleccionar</option>
            {districts.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        {scope === "LOCALITY" && <label className="text-sm text-slate-300 sm:col-span-2">Localidad
          <select value={locality} onChange={(event) => setLocality(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3" disabled={!district}>
            <option value="">Seleccionar localidad</option>
            {localities.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
          </select>
        </label>}
      </div>

      <div className="mt-3 flex gap-2">
        <button type="button" disabled={disabled || !provinceId} onClick={addZone} className="rounded-lg bg-cyan-800 px-3 py-2 text-sm font-bold disabled:opacity-40">+ Agregar jurisdicción</button>
        <button type="button" onClick={() => { setProvinceId(""); setDistrict(""); setLocality(""); setDistricts([]); setLocalities([]); setLocalError(""); }} className="rounded-lg border border-slate-700 px-3 py-2 text-sm">Limpiar selector</button>
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-bold text-slate-300">Cancelar</button>
        <button type="button" disabled={disabled} onClick={submit} className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-black text-white disabled:opacity-50">Guardar acceso</button>
      </div>
    </div>
  );
}

export default function UsuariosPage() {
  const router = useRouter();
  const [users, setUsers] = useState<User[]>([]);
  const [search, setSearch] = useState("");
  const [accountFilter, setAccountFilter] = useState("all");
  const [commercialFilter, setCommercialFilter] = useState("all");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [sessionActor, setSessionActor] = useState<{ id: number | null; kind: string; username: string } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [provinces, setProvinces] = useState<Province[]>([]);
  const [districts, setDistricts] = useState<string[]>([]);
  const [localities, setLocalities] = useState<LocalityOption[]>([]);
  const [provinceId, setProvinceId] = useState("06");
  const [scope, setScope] = useState<"DISTRICT" | "LOCALITY">("DISTRICT");
  const [form, setForm] = useState({
    username: "",
    name: "",
    password: "",
    role: "OPERATOR",
    organizationType: "MUNICIPAL",
    province: "Buenos Aires",
    district: "",
    locality: "",
    billingEmail: "",
    subscriptionPlan: "COURTESY",
  });

  async function load() {
    const me = await fetch("/api/admin/me", { cache: "no-store" });
    if (!me.ok) {
      router.push("/admin/login");
      return;
    }
    const md = await me.json();
    if (md.user?.role !== "ADMIN") {
      router.push("/admin");
      return;
    }
    setSessionActor(md.user);
    const r = await fetch("/api/admin/users", { cache: "no-store" });
    const d = await r.json();
    if (d.success) setUsers(d.users);
    else setError(d.error || "No se pudieron cargar los usuarios.");
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    fetch("/api/admin/jurisdictions", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => { if (data.success) setProvinces(data.provinces ?? []); })
      .catch(() => setError("No se pudo cargar el listado de provincias."));
  }, []);

  useEffect(() => {
    if (!provinceId) return;
    const controller = new AbortController();
    fetch(`/api/admin/jurisdictions?provinceId=${encodeURIComponent(provinceId)}`, { cache: "no-store", signal: controller.signal })
      .then(response => response.json())
      .then(data => {
        if (controller.signal.aborted) return;
        if (!data.success) { setError(data.error || "No se pudo cargar el partido."); return; }
        setDistricts(data.districts ?? []);
        setForm(current => ({ ...current, province: data.province.nombre, district: "", locality: "" }));
      })
      .catch(() => { if (!controller.signal.aborted) setError("No se pudo cargar el listado de partidos o departamentos."); });
    return () => controller.abort();
  }, [provinceId]);

  useEffect(() => {
    if (scope !== "LOCALITY" || !form.district) return;
    const controller = new AbortController();
    fetch(`/api/admin/jurisdictions?provinceId=${encodeURIComponent(provinceId)}&district=${encodeURIComponent(form.district)}`, { cache: "no-store", signal: controller.signal })
      .then(response => response.json())
      .then(data => {
        if (controller.signal.aborted) return;
        if (data.success) setLocalities(data.localities ?? []);
        else setError(data.error || "No se pudo cargar el listado de localidades.");
      })
      .catch(() => { if (!controller.signal.aborted) setError("No se pudo cargar el listado de localidades."); });
    return () => controller.abort();
  }, [form.district, provinceId, scope]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!districts.includes(form.district) || (scope === "LOCALITY" && !localities.some(item => item.name === form.locality))) {
      setError("Elegí el partido/departamento y, si corresponde, la localidad.");
      return;
    }
    const zones = [{ province: form.province, district: form.district, locality: scope === "LOCALITY" ? form.locality : null }];
    const r = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, zones }),
    });
    const d = await r.json();
    if (!d.success) {
      setError(d.error || "Error");
      return;
    }
    setForm({ ...form, username: "", name: "", password: "", district: "", locality: "", billingEmail: "" });
    load();
  }

  async function patch(id: number, body: Record<string, unknown>) {
    setBusyId(id);
    setMessage("");
    setError("");
    try {
      const r = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...body }),
      });
      const d = await r.json();
      if (!d.success) { setError(d.error || "No se pudo actualizar."); return false; }
      await load();
      if (body.accountAction === "restore") setMessage("Cuenta restaurada como suspendida. Revisá sus permisos antes de activarla.");
      return true;
    } catch {
      setError("Error de conexión. Actualizá para comprobar si el cambio se guardó.");
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function removeUser(user: User) {
    if (retirementBlock(user, sessionActor?.id)) return;
    const typed = window.prompt(`Retirar la cuenta de ${user.name}. Si tiene historial, se archivará para conservarlo; si no, se eliminará definitivamente. Escribí el usuario ${user.username} para confirmar (sin @).`);
    if (typed === null) return;
    setMessage(""); setError("");
    if (typed.trim() !== user.username) { setError("El nombre de usuario no coincide."); return; }
    setBusyId(user.id);
    try {
      const r = await fetch("/api/admin/users", {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: user.id, confirmedUsername: typed.trim() }),
      });
      const d = await r.json();
      if (!r.ok || !d.success) { setError(d.error || "No se pudo retirar la cuenta."); return; }
      setMessage(d.mode === "archived" ? "Cuenta archivada. Su historial se conserva y ya no tiene acceso." : "Cuenta eliminada definitivamente.");
      await load();
    } catch { setError("No se pudo confirmar el cambio. Actualizá el panel antes de repetirlo."); }
    finally { setBusyId(null); }
  }

  const counts = useMemo(() => {
    const customers = users.filter(u => !u.archivedAt && u.role !== "ADMIN" && !u.centerId);
    const active = customers.filter(u => monitoringHasAccess(u)).length;
    const pending = customers.length - active;
    return { total: users.filter(u => !u.archivedAt).length, archived: users.filter(u => u.archivedAt).length, active, pending };
  }, [users]);

  const visibleUsers = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("es-AR");
    return users.filter((u) => (commercialFilter === "all" || (commercialFilter === "access" ? u.role !== "ADMIN" && monitoringHasAccess(u) : commercialFilter === "blocked" ? u.role !== "ADMIN" && !monitoringHasAccess(u) : commercialFilter === "courtesy" ? (u.center?.subscriptionPlan ?? u.subscriptionPlan) === "COURTESY" && u.role !== "ADMIN" : (u.center?.subscriptionPlan ?? u.subscriptionPlan) === commercialFilter)) && (accountFilter === "archived" ? Boolean(u.archivedAt) : !u.archivedAt && (accountFilter === "all" || (accountFilter === "active" ? u.active : !u.active))) &&
      (!term || [u.name, u.username, u.center?.name, roleLabel[u.role] || u.role, organizationLabel[u.organizationType] || u.organizationType, ...u.zones.flatMap((z) => [z.province, z.district, z.locality])]
        .some((value) => value?.toLocaleLowerCase("es-AR").includes(term))));
  }, [users, search, accountFilter, commercialFilter]);

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <div className="ops-page mx-auto max-w-[1920px]">
        <header className="ops-heading rounded-2xl border border-slate-800 bg-slate-900/80">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-red-400">Administración</p>
            <h1 className="text-xl font-black">Usuarios del Centro</h1>
            <p className="mt-1 text-sm text-slate-400">Organismos, permisos, jurisdicciones y suscripciones.</p>
            {sessionActor && <p className="mt-1 text-xs font-bold text-cyan-200">Superadministrador nacional · @{sessionActor.username} · Todo el país{sessionActor.kind === "legacy_admin" ? " · Acceso maestro sin licencia" : ""}</p>}
          </div>
          <div className="flex gap-2">
            <a href="/admin/centros" className="rounded-xl border border-cyan-700 px-4 py-2 text-cyan-200">🏢 Centros y licencias</a>
            <a href="/admin/auditoria" className="rounded-xl border border-slate-700 px-4 py-2">📋 Auditoría</a>
            <button onClick={() => router.push("/admin")} className="rounded-xl border border-slate-700 px-4 py-2">← Monitoreo</button>
          </div>
        </header>

        <div className="ops-toolbar ops-counts">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-500">Usuarios</p><p className="text-2xl font-black">{counts.total}</p></div>
          <div className="rounded-2xl border border-emerald-900/50 bg-slate-900 p-4"><p className="text-xs text-slate-500">Accesos individuales habilitados</p><p className="text-2xl font-black text-emerald-300">{counts.active}</p></div>
          <div className="rounded-2xl border border-amber-900/50 bg-slate-900 p-4"><p className="text-xs text-slate-500">Sin acceso individual</p><p className="text-2xl font-black text-amber-300">{counts.pending}</p></div>
        </div>

        {message && <div role="status" className="ops-notice rounded-xl border border-emerald-800 bg-emerald-950/40 text-sm text-emerald-200">{message}</div>}
        {error && <div className="ops-notice rounded-xl border border-red-800 bg-red-950/40 text-sm font-semibold text-red-200">{error}</div>}

        <div className="ops-workspace ops-users">
          <form onSubmit={create} className="ops-pane ops-compact rounded-2xl border border-slate-800 bg-slate-900">
            <h2 className="ops-pane-title font-black">Crear usuario</h2>
            <div className="ops-scroll ops-form-fields">
            {[
              ["name", "Nombre"],
              ["username", "Usuario"],
              ["password", "Contraseña (mín. 8)"],
              ["billingEmail", "Email de facturación"],
            ].map(([k, l]) => (
              <label key={k} className="mt-4 block text-sm text-slate-300">
                {l}
                <input
                  type={k === "password" ? "password" : k === "billingEmail" ? "email" : "text"}
                  value={(form as any)[k]}
                  onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3"
                  required={["name", "username", "password"].includes(k)}
                />
              </label>
            ))}
            <label className="mt-4 block text-sm">Organismo
              <select value={form.organizationType} onChange={(e) => setForm({ ...form, organizationType: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3">
                <option value="MUNICIPAL">🏛️ Municipio / Centro de Monitoreo</option>
                <option value="POLICE">🚓 Policía</option>
                <option value="FIRE">🚒 Bomberos</option>
                <option value="MEDICAL">🚑 Salud / Emergencias médicas</option>
                <option value="CIVIL_DEFENSE">🛡️ Defensa Civil</option>
              </select>
            </label>
            <label className="mt-4 block text-sm text-slate-300">Provincia
              <select value={provinceId} onChange={(e) => { setProvinceId(e.target.value); setDistricts([]); setLocalities([]); setForm(current => ({ ...current, province: provinces.find(p => p.id === e.target.value)?.nombre ?? "", district: "", locality: "" })); }} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3" required>
                <option value="">Seleccionar provincia</option>
                {provinces.map((province) => <option key={province.id} value={province.id}>{province.nombre}</option>)}
              </select>
            </label>
            <label className="mt-4 block text-sm text-slate-300">Alcance territorial
              <select value={scope} onChange={(e) => { setScope(e.target.value as AccessScope); setForm(current => ({ ...current, locality: "" })); setLocalities([]); }} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3">
                <option value="DISTRICT">Partido / departamento completo</option>
                <option value="LOCALITY">Una localidad específica</option>
              </select>
            </label>
            <label className="mt-4 block text-sm text-slate-300">{form.province === "Buenos Aires" ? "Partido" : "Departamento / municipio"}
              <select value={form.district} onChange={(e) => { setLocalities([]); setForm({ ...form, district: e.target.value, locality: "" }); }} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3" required>
                <option value="">Seleccionar</option>
                {districts.map((district) => <option key={district} value={district}>{district}</option>)}
              </select>
            </label>
            {scope === "LOCALITY" && <label className="mt-4 block text-sm text-slate-300">Localidad
              <select value={form.locality} onChange={(e) => setForm({ ...form, locality: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3" required disabled={!form.district}>
                <option value="">Seleccionar localidad</option>
                {localities.map((locality) => <option key={locality.id} value={locality.name}>{locality.name}</option>)}
              </select>
            </label>}
            <label className="mt-4 block text-sm">Rol
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3">
                <option value="OPERATOR">Operador</option>
                <option value="INSTITUTIONAL">Consulta institucional (civil)</option>
                <option value="CENTER_ADMIN">Administrador del centro</option>
              </select>
            </label>
            <label className="mt-4 block text-sm">Plan inicial
              <select value={form.subscriptionPlan} onChange={(e) => setForm({ ...form, subscriptionPlan: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3">
                <option value="COURTESY">Cortesía</option>
                <option value="TRIAL">Prueba 15 días</option>
                <option value="MONTHLY">Mensual · pendiente de pago</option>
                <option value="ANNUAL">Anual · pendiente de pago</option>
              </select>
            </label>
            <p className="ops-wide text-xs leading-5 text-slate-400">“Partido completo” incluye todas sus localidades. El perfil institucional solo recibe mapa aproximado, actividad y estadísticas: no recibe direcciones exactas, descripción, evidencia, responsables ni controles operativos.</p>
            </div>
            <button type="submit" className="ops-submit rounded-xl bg-red-600 font-black">Crear usuario</button>
          </form>

          <section className="ops-pane ops-compact rounded-2xl border border-slate-800 bg-slate-900/60">
            <div className="ops-pane-title flex items-center justify-between gap-2"><h2 className="font-black">Usuarios registrados</h2><span className="text-xs text-slate-400">{visibleUsers.length} de {accountFilter === "archived" ? counts.archived : counts.total}</span></div>
            <div className="ops-toolbar"><input aria-label="Buscar usuarios" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar nombre, usuario, organismo o zona" className="ops-search min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950" /><select aria-label="Estado de la cuenta" value={accountFilter} onChange={(e) => { setAccountFilter(e.target.value); if (e.target.value === "archived") setCommercialFilter("all"); }} className="rounded-lg border border-slate-700 bg-slate-950 text-sm"><option value="all">Todas las cuentas</option><option value="active">Activas</option><option value="inactive">Suspendidas</option><option value="archived">Archivadas ({counts.archived})</option></select><select aria-label="Filtrar suscripciones" value={commercialFilter} onChange={e => setCommercialFilter(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 text-sm"><option value="all">Todos los planes</option><option value="access">Con acceso</option><option value="blocked">Sin acceso</option><option value="courtesy">Cortesía</option><option value="TRIAL">Prueba</option><option value="MONTHLY">Mensual</option><option value="ANNUAL">Anual</option></select></div>
            <div className="ops-scroll space-y-2">
            {visibleUsers.length === 0 && <p className="rounded-xl bg-slate-950 p-4 text-sm text-slate-400">No hay usuarios en esta vista.</p>}
            {visibleUsers.map((u) => (
              <article key={u.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-[250px] flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-black">{u.name}</h3>
                      <span className="rounded-full bg-slate-800 px-2 py-1 text-xs">{roleLabel[u.role] || u.role}</span>
                      <span className="rounded-full border border-cyan-800/70 bg-cyan-950/30 px-2 py-1 text-xs font-bold text-cyan-200">
                        {organizationIcon[u.organizationType] || "🏛️"} {organizationLabel[u.organizationType] || u.organizationType}
                      </span>
                      <span className={u.archivedAt ? "text-slate-400" : u.active ? "text-emerald-400" : "text-red-400"}>{u.archivedAt ? "● Cuenta archivada" : u.active ? "● Cuenta activa" : "● Cuenta suspendida"}</span>
                    </div>
                    <p className="text-sm text-slate-400">@{u.username}</p>
                    {u.username === "admin" && u.role !== "ADMIN" && <p className="text-xs text-amber-300">Cuenta local: no es el acceso maestro nacional.</p>}
                    <div className="mt-2 text-sm text-slate-300">
                      {u.role === "ADMIN" ? <div>🌐 Todo el país</div> : u.zones.length ? u.zones.map((z, i) => <div key={i}>📍 {z.locality ? `${z.locality} · ` : `Todo ${z.district} · `}{z.locality ? z.district : ""}{z.locality ? " · " : ""}{z.province}</div>) : <div>🌐 Sin zonas asignadas</div>}
                    </div>
                    <p className="mt-2 text-xs text-slate-500">Último acceso: {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString("es-AR") : "Nunca"}</p>
                    <div className="mt-3">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Permisos por organismo</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {(organizationPermissions[u.organizationType] || ["Según configuración"]).map((permission) => (
                          <span key={permission} className="rounded-full border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-300">{permission}</span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {u.archivedAt ? <p className="w-full text-xs text-slate-400">Archivada el {new Date(u.archivedAt).toLocaleString("es-AR")}. Sin acceso; historial conservado.</p> : u.role === "ADMIN" ? <p className="text-xs text-cyan-200">Acceso nacional protegido, independiente de las licencias.</p> : u.centerId ? <div className="w-full rounded-lg border border-cyan-800 bg-cyan-950/30 p-3 text-sm"><p className="font-bold">Licencia compartida: {u.center?.name || "Centro no disponible"}</p><p className="text-xs text-slate-400">{monitoringHasAccess(u) ? "Acceso habilitado" : "Sin acceso"} · Facturación centralizada</p><a className="text-cyan-200 underline" href="/admin/centros">Administrar centro</a></div> : <details className="ops-user-details w-full rounded-xl border border-slate-700 bg-slate-950/70">
                    <summary className="cursor-pointer px-3 py-2 text-sm font-bold text-slate-200">Suscripción: {planLabel[u.subscriptionPlan] || u.subscriptionPlan} · <span className={monitoringHasAccess(u) ? "text-emerald-300" : "text-amber-300"}>{!u.active ? "Cuenta suspendida" : u.subscriptionStatus === "ACTIVE" && !monitoringHasAccess(u) ? "Vencida / sin acceso" : statusLabel[u.subscriptionStatus] || u.subscriptionStatus}</span> — Administrar</summary>
                    <div className="p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Suscripción</p>
                        <p className="font-black">{planLabel[u.subscriptionPlan] || u.subscriptionPlan}</p>
                      </div>
                      <span className={`rounded-full border px-3 py-1 text-xs font-bold ${statusClass(monitoringHasAccess(u) ? "ACTIVE" : "PENDING")}`}>{!u.active ? "Cuenta suspendida" : u.subscriptionStatus === "ACTIVE" && !monitoringHasAccess(u) ? "Vencida / sin acceso" : statusLabel[u.subscriptionStatus] || u.subscriptionStatus}</span>
                    </div>
                    <div className="mt-3 grid gap-2 text-xs text-slate-400 sm:grid-cols-2">
                      <div>📧 {u.billingEmail || "Sin email de facturación"}</div>
                      <div>🔁 {u.subscriptionAutoRenew ? "Renovación automática" : "Renovación manual"}</div>
                      <div>📅 Vence: {u.subscriptionEndsAt ? new Date(u.subscriptionEndsAt).toLocaleDateString("es-AR") : u.subscriptionPlan === "COURTESY" ? "Sin vencimiento" : "Sin fecha confirmada"}</div>
                      <div>💳 Mercado Pago: {u.mpStatus || "No vinculado"}</div>
                      <div>Último pago registrado: {u.mpLastPaymentAt ? new Date(u.mpLastPaymentAt).toLocaleString("es-AR") : "Sin pago registrado"}</div>
                      {u.mpStatus === "authorized" && <div className="text-amber-200">La autorización del medio de pago no confirma un cobro.</div>}
                    </div>

                    {u.role !== "ADMIN" && <p className="mt-3 text-xs text-cyan-200">Los nuevos precios y cobros se administran desde <a href="/admin/centros" className="underline font-bold">Centros y licencias</a>.</p>}
                    {u.customCheckoutCents !== null && <p className="mt-3 text-xs text-slate-400">Importe del último enlace solicitado: {priceLabel(u.customCheckoutCents)} · {u.customCheckoutPlan === "ANNUAL" ? "anual" : "mensual"}. No confirma un pago.</p>}
                    {u.mpPreapprovalId && <p className="mt-2 text-xs text-amber-200">Contrato ya vinculado. Su importe vigente debe consultarse en Mercado Pago; editar estos precios no lo modifica.</p>}
                    {u.customCheckoutState && !u.mpPreapprovalId && <p role="alert" className="mt-2 text-xs text-amber-200">Solicitud en proceso o pendiente de revisión. Verificá Mercado Pago antes de generar otra.</p>}
                    {u.mpStatus === "pending" && u.customCheckoutUrl && <a href={u.customCheckoutUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs text-sky-200 underline">Abrir enlace pendiente existente</a>}
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button disabled={busyId === u.id} onClick={() => { const email = window.prompt("Email de facturación", u.billingEmail || ""); if (email !== null) patch(u.id, { billingEmail: email }); }} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-200">✉️ Email</button>
                      <button disabled={busyId === u.id} onClick={() => patch(u.id, { subscriptionAction: "TRIAL_15" })} className="rounded-lg border border-sky-800 bg-sky-950/40 px-3 py-2 text-xs font-bold text-sky-200">15 días prueba</button>
                      <button disabled={busyId === u.id} onClick={() => patch(u.id, { subscriptionAction: "EXTEND_30" })} className="rounded-lg border border-emerald-800 bg-emerald-950/40 px-3 py-2 text-xs font-bold text-emerald-200">+30 días</button>
                      <button disabled={busyId === u.id} onClick={() => patch(u.id, { subscriptionAction: "EXTEND_365" })} className="rounded-lg border border-emerald-800 bg-emerald-950/40 px-3 py-2 text-xs font-bold text-emerald-200">+1 año</button>
                      <button disabled={busyId === u.id} onClick={() => patch(u.id, { subscriptionAction: "COURTESY" })} className="rounded-lg border border-violet-800 bg-violet-950/40 px-3 py-2 text-xs font-bold text-violet-200">Cortesía</button>
                    </div>

                    {u.role !== "ADMIN" && (
                      <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-800 pt-3"><a href="/admin/centros" className="rounded-lg bg-cyan-800 px-3 py-2 text-xs font-bold">Contratar licencia de centro</a>
                        <button disabled={busyId === u.id} onClick={() => patch(u.id, { subscriptionAction: u.subscriptionStatus === "SUSPENDED" ? "REACTIVATE" : "SUSPEND_SUBSCRIPTION" })} className="rounded-lg border border-red-800 px-3 py-2 text-xs font-bold text-red-300">{u.subscriptionStatus === "SUSPENDED" ? "Reactivar" : "Suspender suscripción"}</button>
                      </div>
                    )}
                  </div>
                  </details>}
                </div>

                <div className="mt-3 flex justify-end">
                  <div className="flex flex-wrap justify-end gap-2">
                    {u.archivedAt ? <button disabled={busyId !== null} onClick={() => { if (window.confirm("Se restaurará como suspendida. Revisá sus permisos antes de habilitarla.")) void patch(u.id, { accountAction: "restore" }); }} className="rounded-xl border border-cyan-800 px-4 py-2 text-sm font-bold text-cyan-200 disabled:opacity-50">Restaurar cuenta</button> : u.role === "ADMIN" ? null : <>
                    <UserAccessEditor user={u} provinces={provinces} disabled={busyId === u.id} save={(body) => patch(u.id, body)} />
                    <button disabled={busyId === u.id} onClick={() => patch(u.id, { active: !u.active })} className={`rounded-xl px-4 py-2 text-sm font-bold ${u.active ? "bg-red-950 text-red-300" : "bg-emerald-950 text-emerald-300"}`}>{u.active ? "Suspender cuenta" : "Activar cuenta"}</button>
                    <button disabled={busyId !== null || !sessionActor || Boolean(retirementBlock(u, sessionActor.id))} title={retirementBlock(u, sessionActor?.id) || "Eliminar o archivar cuenta sin acceso"} onClick={() => void removeUser(u)} className="rounded-xl border border-red-700 px-4 py-2 text-sm font-bold text-red-300 disabled:opacity-40">Eliminar cuenta</button>
                    {retirementBlock(u, sessionActor?.id) && <p className="w-full text-right text-xs text-slate-400">{retirementBlock(u, sessionActor?.id)}</p>}
                    </>}
                  </div>
                </div>
              </article>
            ))}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
