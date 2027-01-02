"use client";
import { useEffect } from "react";
import L from "leaflet";
import { MapContainer, TileLayer, Marker, Circle, CircleMarker, Popup, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { COMMUNITY_RADIUS_KM } from "@/lib/communityMap.mjs";

export type CommunityPosition = { latitude: number; longitude: number };
export type CommunityMarker = CommunityPosition & { key: string; category: string; createdAt: string };
const styles: Record<string, { emoji: string; label: string; color: string }> = {
  "Delito / Robo": { emoji: "🚨", label: "Hurto / Robo / Disturbio", color: "#dc2626" },
  "Accidente": { emoji: "⚠️", label: "Accidente", color: "#2563eb" },
  "Incendio": { emoji: "🔥", label: "Incendio", color: "#ea580c" },
  "Emergencia": { emoji: "🆘", label: "Emergencia", color: "#dc2626" },
  "Defensa Civil": { emoji: "🛡️", label: "Defensa Civil", color: "#0891b2" },
  "Aviso preventivo": { emoji: "⚠️", label: "Aviso preventivo", color: "#ca8a04" },
};
function LocalView({ position }: { position: CommunityPosition }) {
  const map = useMap();
  useEffect(() => {
    const bounds = L.latLng(position.latitude, position.longitude).toBounds(COMMUNITY_RADIUS_KM * 2000);
    map.setMinZoom(0);
    map.setMaxBounds(bounds.pad(0.25));
    map.fitBounds(bounds, { padding: [12, 12], animate: false });
    map.setMinZoom(Math.max(0, map.getZoom() - 1));
  }, [map, position.latitude, position.longitude]);
  return null;
}
export default function CommunityMapLeaflet({ position, markers }: { position: CommunityPosition; markers: CommunityMarker[] }) {
  const center: [number, number] = [position.latitude, position.longitude];
  // Combine coincident approximate points so overlapping reports remain accessible.
  const groups = new Map<string, CommunityMarker[]>();
  for (const marker of markers) {
    if (!styles[marker.category]) continue;
    const key = marker.latitude + "," + marker.longitude;
    groups.set(key, [...(groups.get(key) ?? []), marker]);
  }
  return (
    <MapContainer center={center} zoom={13} maxBoundsViscosity={1} scrollWheelZoom className="h-full w-full" style={{ background: "#cbd5e1" }}>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <LocalView position={position} />
      <Circle center={center} radius={COMMUNITY_RADIUS_KM * 1000} pathOptions={{ color: "#2563eb", weight: 1, fillOpacity: 0.025, dashArray: "5 8" }} interactive={false} />
      <CircleMarker center={center} radius={8} pathOptions={{ color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1 }}><Popup>Tu ubicación aproximada</Popup></CircleMarker>
      {Array.from(groups.entries()).map(([key, items]) => {
        const first = items[0];
        const style = styles[first.category];
        const icon = L.divIcon({ className: "", iconSize: [36, 36], iconAnchor: [18, 18], html: '<div style="display:grid;place-items:center;background:' + style.color + ';border:2px solid white;border-radius:50%;width:36px;height:36px;font-size:18px;box-shadow:0 2px 6px #0005">' + (items.length > 1 ? '<span style="color:white;font-weight:bold">' + items.length + '</span>' : style.emoji) + '</div>' });
        return <Marker key={key} position={[first.latitude, first.longitude]} icon={icon} title={items.length > 1 ? items.length + " avisos" : style.label}>
          <Popup>{items.map(item => <div key={item.key} style={{ marginBottom: 5 }}><strong>{styles[item.category].label}</strong><br />{new Date(item.createdAt).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}</div>)}<small>Ubicación aproximada</small></Popup>
        </Marker>;
      })}
    </MapContainer>
  );
}
