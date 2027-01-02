export type Jurisdiction = {
  province: string | null;
  district: string | null;
  locality: string | null;
};

const EMPTY_JURISDICTION: Jurisdiction = {
  province: null,
  district: null,
  locality: null,
};

export async function resolveJurisdiction(
  latitude: number,
  longitude: number
): Promise<Jurisdiction> {
  try {
    const url = new URL("https://apis.datos.gob.ar/georef/api/v2.0/ubicacion");
    url.searchParams.set("lat", String(latitude));
    url.searchParams.set("lon", String(longitude));

    const response = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return EMPTY_JURISDICTION;

    const data = await response.json();
    const location = data?.ubicacion;

    const name = (value: unknown): string | null => typeof value === "string" && value.trim() ? value.trim() : null;

    return {
      province: name(location?.provincia?.nombre),
      district: name(location?.municipio?.nombre) ?? name(location?.departamento?.nombre),
      // GeoRef ubicación confirma provincia y municipio/departamento.
      // No deducir localidad a partir de centroides cercanos.
      locality: name(location?.localidad?.nombre),
    };
  } catch (error) {
    console.error("No se pudo resolver la jurisdicción:", error);
    return EMPTY_JURISDICTION;
  }
}
