type Zone = {province?:string|null;district?:string|null;locality?:string|null};
type CatalogItem = {provincia:string;municipio?:string|null;departamento?:string|null;nombre:string};
export function missingJurisdiction(report:Zone):boolean;
export function validReportCoordinates(report:{latitude?:number|null;longitude?:number|null}):boolean;
export function canonicalJurisdiction(input:Zone,catalog:CatalogItem[]):{province:string;district:string;locality:string|null}|null;
export function sameKnownJurisdiction(existing:Zone,proposed:Zone):boolean;
