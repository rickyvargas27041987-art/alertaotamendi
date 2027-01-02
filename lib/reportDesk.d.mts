type DeskReport = { id:number; category:string; status:string; createdAt:string|Date; aiPriority?:string|null; acknowledgedAt?:string|Date|null; resolvedAt?:string|Date|null };
export const DESK_WEEK_MS:number;
export function isArchivedReport(report:DeskReport, nowMs?:number):boolean;
export function isRetentionCandidate(report:DeskReport, nowMs?:number):boolean;
export const VERIFIED_NORMAL_WINDOW_MS: number;
export function isImmediateReport(report:DeskReport, nowMs?:number):boolean;
export function isOlderVerified(report:DeskReport, nowMs?:number):boolean;
export function compareImmediate(a:DeskReport,b:DeskReport):number;
