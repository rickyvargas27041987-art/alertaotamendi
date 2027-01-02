export type CenterZone = { province: string; district: string; locality: string | null };
type CatalogItem = { provincia: string; municipio: string | null; departamento: string | null; nombre: string };
export function zoneName(value: unknown): string;
export function zoneKey(zone: CenterZone): string;
export function zoneCovers(grant: CenterZone, target: CenterZone): boolean;
export function coversZones(grants: CenterZone[], targets: CenterZone[]): boolean;
export function organizationZones(org: {zones: CenterZone[]; network: {province: string; district: string}}): CenterZone[];
export function parseZones(input: unknown, catalog: CatalogItem[], existing?: CenterZone[]): CenterZone[];
