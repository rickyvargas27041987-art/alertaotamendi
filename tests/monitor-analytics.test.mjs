import test from "node:test";
import assert from "node:assert/strict";
import {argentinaDay,withinArgentinaDates,territorialKey,territoryOptions,summarizeReports,activitySeries,hotZones,sameAnalysisJurisdiction,livePreventivePattern,patternAuthorized} from "../lib/monitorAnalytics.mjs";
const now = Date.parse("2027-01-02T12:00:00Z");
const report = (id,extra={}) => ({id,category:"Delito / Robo",status:"pendiente",createdAt:"2027-01-02T10:00:00Z",province:"Buenos Aires",district:"General Alvarado",locality:"Otamendi",latitude:-38.12,longitude:-57.84,...extra});
test("Argentina: fecha y extremos inclusivos",()=>{
 assert.equal(argentinaDay("2027-01-02T02:59:59Z"),"2027-01-01");
 assert.equal(argentinaDay("2027-01-02T03:00:00Z"),"2027-01-02");
 assert.equal(withinArgentinaDates("2027-01-03T02:59:59Z","2027-01-02","2027-01-02"),true);
 assert.equal(withinArgentinaDates("2027-01-03T03:00:00Z","2027-01-02","2027-01-02"),false);
 assert.equal(argentinaDay(null),"");
});
test("Estadísticas: prioridad mínima, descartes y tiempos válidos",()=>{
 const s=summarizeReports([report(1,{aiPriority:"low",acknowledgedAt:"2027-01-02T10:12:00Z"}),report(2,{status:"resuelta",acknowledgedAt:"2027-01-02T09:00:00Z"}),report(3,{status:"descartada",category:"Incendio",aiPriority:"low"}),report(4,{category:"Accidente",acknowledgedAt:"invalid"})]);
 assert.deepEqual([s.total,s.active,s.resolved,s.discarded,s.averageResponse,s.responseSamples,s.resolutionPercent],[4,2,1,1,12,1,25]);
 assert.deepEqual(s.priorities,[["critical",2],["high",2]]);
 assert.equal(summarizeReports([]).averageResponse,null);
});
test("Localidades homónimas pertenecen a jurisdicciones distintas",()=>{
 const a=report(1),b=report(2,{district:"Otro"});
 assert.notEqual(territorialKey(a),territorialKey(b));
 assert.equal(territoryOptions([a,b]).length,2);
 assert.equal(sameAnalysisJurisdiction(a,b),false);
 assert.equal(sameAnalysisJurisdiction(a,report(3,{district:" GENERAL ALVARADO "})),true);
 assert.equal(sameAnalysisJurisdiction(a,report(4,{district:null})),false);
});
test("Actividad: periodos completos sin contar fuera del rango",()=>{
 const reports=[report(1),report(2,{createdAt:"2027-01-03T02:59:59Z"}),report(3,{createdAt:"2027-01-03T03:00:00Z"})];
 assert.equal(activitySeries(reports,"2027-01-02","2027-01-02")[0].count,2);
 const bins=activitySeries(reports,"2026-01-01","2027-01-02");
 assert.ok(bins.length<=31);
 assert.equal(bins.reduce((n,b)=>n+b.count,0),2);
 assert.deepEqual(activitySeries(reports,"2027-01-03","2027-01-02"),[]);
});
test("Zonas calientes: mínimo dos, sin descartes, duplicados ni coordenadas inválidas",()=>{
 const zones=hotZones([report(1),report(1),report(2),report(3,{status:"descartada"}),report(4,{latitude:null}),report(5,{latitude:99}),report(6,{latitude:-40})]);
 assert.equal(zones.length,1);
 assert.equal(zones[0].count,2);
 assert.deepEqual(hotZones([report(1),report(2,{status:"descartada"})]),[]);
});
test("Perímetro activo solo con datos válidos, 3 reportes y ventana de 30 minutos",()=>{
 const alert={status:"pendiente",reportCount:3,lastReportAt:new Date(now-1799999),centerLatitude:-38.12,centerLongitude:-57.84,radiusKm:.4};
 assert.equal(livePreventivePattern(alert,now),true);
 assert.equal(livePreventivePattern({...alert,lastReportAt:new Date(now-1800000)},now),false);
 for(const extra of [{status:"resuelta"},{reportCount:2},{radiusKm:9},{centerLatitude:null},{lastReportAt:new Date(now+1)}]) assert.equal(livePreventivePattern({...alert,...extra},now),false);
});
test("Patrón: todos los reportes deben pertenecer al ámbito autorizado",()=>{
 const reports=[report(1),report(2),report(3,{district:"Otro"})];
 const allowed=r=>r.district==="General Alvarado";
 assert.equal(patternAuthorized({reportIds:[1,2,3]},reports,allowed),false);
 assert.equal(patternAuthorized({reportIds:[1,2,3]},reports,()=>true),true);
 assert.equal(patternAuthorized({reportIds:[1,2,2]},reports,()=>true),false);
 assert.equal(patternAuthorized({reportIds:[1,2,4]},reports,()=>true),false);
});
