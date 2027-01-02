import { prisma } from "@/lib/prisma";
import { randomUUID } from "crypto";
import type { TrackingTarget } from "@prisma/client";
import { exactPlateInText, validVisualResults } from "@/lib/trackingNational.mjs";

type ReportForTracking = {
  id: number;
  category: string;
  description: string;
  imageUrl: string | null;
  province: string | null;
  district: string | null;
  locality: string | null;
};

type VisualMatch = {
  targetId: number;
  confidence: number;
  reason: string;
};

function normalize(text: string) {
  return text
    .toLocaleLowerCase("es-AR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9ñ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function words(text: string) {
  const stop = new Set([
    "para","pero","como","con","sin","una","uno","unos","unas","que","del","las","los",
    "por","muy","esta","este","ese","esa","sobre","persona","vehiculo","vehículo","auto",
    "moto","camioneta","sospechosa","sospechoso","color","marca","modelo","aproximadamente"
  ]);
  return new Set(
    normalize(text)
      .split(" ")
      .filter((word) => word.length >= 3 && !stop.has(word))
  );
}

function overlapScore(a: string, b: string) {
  const aw = words(a);
  const bw = words(b);
  if (!aw.size || !bw.size) return 0;

  let shared = 0;
  aw.forEach((word) => {
    if (bw.has(word)) shared += 1;
  });

  return shared / Math.max(aw.size, bw.size);
}

function targetText(target: {
  title: string;
  reason: string;
  description: string | null;
  personAge: string | null;
  personFeatures: string | null;
  vehiclePlate: string | null;
  vehicleMake: string | null;
  vehicleModel: string | null;
  vehicleColor: string | null;
  vehicleType: string | null;
  distinctive: string | null;
}) {
  return [
    target.title,
    target.reason,
    target.description,
    target.personAge,
    target.personFeatures,
    target.vehiclePlate,
    target.vehicleMake,
    target.vehicleModel,
    target.vehicleColor,
    target.vehicleType,
    target.distinctive,
  ]
    .filter(Boolean)
    .join(" ");
}

function findOutputText(data: any): string | null {
  if (typeof data?.output_text === "string" && data.output_text.trim()) {
    return data.output_text.trim();
  }

  if (!Array.isArray(data?.output)) return null;

  for (const item of data.output) {
    if (!Array.isArray(item?.content)) continue;
    for (const content of item.content) {
      if (
        content?.type === "output_text" &&
        typeof content?.text === "string" &&
        content.text.trim()
      ) {
        return content.text.trim();
      }
    }
  }

  return null;
}

async function compareImages(
  report: ReportForTracking,
  type: "PERSON" | "VEHICLE",
  targets: Array<{
    id: number;
    title: string;
    imageUrl: string | null;
    reason: string;
    description: string | null;
    personAge: string | null;
    personFeatures: string | null;
    vehiclePlate: string | null;
    vehicleMake: string | null;
    vehicleModel: string | null;
    vehicleColor: string | null;
    vehicleType: string | null;
    distinctive: string | null;
  }>
): Promise<VisualMatch[]> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!report.imageUrl) return [];
  if (!apiKey) throw new Error("IA visual no configurada.");

  const withImages = targets.filter((target) => target.imageUrl);
  if (!withImages.length) return [];

  const referenceContent: any[] = [];

  for (const target of withImages) {
    referenceContent.push({
      type: "input_text",
      text: `Referencia targetId ${target.id}. ${type === "PERSON" ? (target.personFeatures || "Comparar prendas y accesorios visibles; no identidad.") : [target.vehiclePlate,target.vehicleMake,target.vehicleModel,target.vehicleColor,target.vehicleType,target.distinctive].filter(Boolean).join(" ")}`,
    });
    referenceContent.push({
      type: "input_image",
      image_url: target.imageUrl,
      detail: "high",
    });
  }

  const personRules = `
Para PERSONAS:
- NO identificar a la persona.
- NO usar reconocimiento facial.
- NO basarse en identidad, similitud de rostro ni biometría.
- Comparar solamente rasgos visibles no biométricos: ropa, accesorios, mochila, calzado,
  elementos distintivos no biométricos y contexto visible.
- Si la evidencia no alcanza, usar una confianza baja.
  `.trim();

  const vehicleRules = `
Para VEHÍCULOS:
- Comparar patente sólo si es claramente legible.
- Comparar tipo, color, marca/modelo aproximados, daños, calcomanías, llantas,
  accesorios y otros rasgos distintivos.
- No inventar detalles no visibles.
  `.trim();

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-5.6-luna",
        input: [
          {
            role: "user",
            content: [
              {
                type: "input_text",
                text: `
Sos un asistente de apoyo para un Centro de Monitoreo.
Compará la imagen de un REPORTE NUEVO con varias REFERENCIAS DE SEGUIMIENTO.

Tipo: ${type}

REGLAS:
- El resultado es sólo una POSIBLE COINCIDENCIA para revisión humana.
- Nunca afirmar que una persona o vehículo es definitivamente el mismo.
- Ser conservador con la confianza.
${type === "PERSON" ? personRules : vehicleRules}

Devolver únicamente las referencias que tengan una similitud visual útil.
Confidence debe estar entre 0 y 1.
                `.trim(),
              },
              {
                type: "input_text",
                text: `REPORTE NUEVO #${report.id}. Evaluar exclusivamente la evidencia visible autorizada para este tipo.`,
              },
              {
                type: "input_image",
                image_url: report.imageUrl,
                detail: "high",
              },
              ...referenceContent,
            ],
          },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "tracking_visual_matches",
            strict: true,
            schema: {
              type: "object",
              properties: {
                matches: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      targetId: { type: "integer" },
                      confidence: { type: "number" },
                      reason: { type: "string" },
                    },
                    required: ["targetId", "confidence", "reason"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["matches"],
              additionalProperties: false,
            },
          },
        },
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!response.ok) {
      console.error("[TRACKING] Error OpenAI:", response.status);
      throw new Error("IA visual no disponible.");
    }

    const outputText = findOutputText(await response.json());
    if (!outputText) throw new Error("IA visual sin respuesta.");

    const parsed = JSON.parse(outputText) as { matches?: VisualMatch[] };
    if (!Array.isArray(parsed.matches)) throw new Error("IA visual: formato inválido.");
    return validVisualResults(parsed.matches, withImages.map(t=>t.id), type);
  } catch (error) {
    console.error("[TRACKING] Error comparando imágenes:", error);
    throw error;
  }
}

// Durable nationwide scan: the ID snapshot is a finite view of all active references,
// not a geographic restriction or a cap on number of candidates.
export async function evaluateTrackingMatches(report: ReportForTracking) {
  const types: ("PERSON"|"VEHICLE")[] = [];
  if (report.category === "Persona sospechosa" || report.category === "Delito / Robo") types.push("PERSON");
  // Preserve vehicle matching from theft and other incident images as well.
  if (report.category === "Vehículo sospechoso" || report.category === "Delito / Robo" || report.imageUrl) types.push("VEHICLE");
  if (!types.length) return;
  for (const type of types) {
    const upper = await prisma.trackingTarget.findFirst({ where: { active: true, type }, orderBy: { id: "desc" }, select: { id: true } });
    if (!upper) continue;
    await prisma.trackingScan.upsert({
      where: { reportId_type: { reportId: report.id, type } },
      create: { reportId: report.id, type, maxTargetId: upper.id },
      update: {},
    });
  }
  await processTrackingQueue(report.id);
}

async function saveMatches(report: ReportForTracking, findings: { target: TrackingTarget; confidence: number; reason: string }[]) {
  if (!findings.length) return;
  // Do not resurrect a closed target or undo an operator's review.
  const active = await prisma.trackingTarget.findMany({ where: { id: { in: findings.map(f=>f.target.id) }, active: true }, select: { id: true } });
  const ids = new Set(active.map(t=>t.id));
  const rows = findings.filter(f=>ids.has(f.target.id)).map(f=>({
    trackingTargetId: f.target.id, reportId: report.id, confidence:f.confidence, reason:f.reason,
    reportImageUrl: report.imageUrl, reportCategory: report.category,
    reportProvince:report.province, reportDistrict:report.district, reportLocality:report.locality,
  }));
  if (!rows.length) return;
  await prisma.trackingMatch.createMany({ data: rows, skipDuplicates:true });
  for (const row of rows) {
    await prisma.trackingMatch.updateMany({
      where:{ trackingTargetId:row.trackingTargetId,reportId:row.reportId,status:"pendiente",confidence:{lt:row.confidence} },
      data:{ confidence:row.confidence,reason:row.reason },
    });
  }
}

export async function processTrackingQueue(reportId?: number) {
  const now = new Date();
  const eligible = { status: { in: ["queued","running"] }, nextAttemptAt: { lte:now }, OR:[{leaseUntil:null},{leaseUntil:{lt:now}}], ...(reportId ? {reportId} : {}) };
  const job = await prisma.trackingScan.findFirst({ where:eligible, orderBy:[{nextAttemptAt:"asc"},{reportId:"asc"}] });
  if (!job) return;
  const leaseToken = randomUUID();
  const claimed = await prisma.trackingScan.updateMany({where:{...eligible,reportId:job.reportId,type:job.type},data:{leaseToken,leaseUntil:new Date(Date.now()+90000),status:"running"}});
  if (!claimed.count) return;
  const where={reportId:job.reportId,type:job.type,leaseToken};
  const finish=async(data: {status:string;nextAttemptAt?:Date;failures?:number})=>prisma.trackingScan.updateMany({where,data:{...data,leaseToken:null,leaseUntil:null}});
  try {
    const report=await prisma.report.findUnique({where:{id:job.reportId},select:{id:true,category:true,description:true,imageUrl:true,province:true,district:true,locality:true,status:true}});
    if (!report || report.status==="descartada") {await finish({status:"complete"});return;}
    const type=job.type as "PERSON"|"VEHICLE";
    const base={active:true,type,id:{lte:job.maxTargetId}};
    const deadline=Date.now()+27000;
    let cursor=job.textCursor, textComplete=job.textComplete;
    // All text descriptions and plates are evaluated, paginated so old cases cannot be lost.
    while(!textComplete && Date.now()<deadline-3000) {
      const batch=await prisma.trackingTarget.findMany({where:{...base,id:{...base.id,gt:cursor}},orderBy:{id:"asc"},take:200});
      if(!batch.length){textComplete=true;await prisma.trackingScan.updateMany({where,data:{textComplete:true}});break;}
      const findings=batch.flatMap(target=>{
        if (target.legacyVehicleWatchId && target.reason === "Seguimiento desde reporte #"+report.id) return [];
        const exact=type==="VEHICLE"&&exactPlateInText(report.description,target.vehiclePlate);
        const reference=type==="PERSON" ? [target.personFeatures,target.description].filter(Boolean).join(" ") : targetText(target);
        const score=overlapScore(report.description,reference);
        if(!exact && (score<.82 || words(reference).size<3 || words(report.description).size<3))return [];
        return [{target,confidence:exact ? .99 : score,reason:exact?"Patente coincidente en la descripción. Requiere verificación.":"Descripción con alta similitud. Requiere verificación."}];
      });
      await saveMatches(report,findings);
      cursor=batch.at(-1)!.id;
      await prisma.trackingScan.updateMany({where,data:{textCursor:cursor}});
    }
    if(!textComplete){await finish({status:"queued",nextAttemptAt:new Date()});return;}
    if(!report.imageUrl){await finish({status:"complete",failures:0});return;}
    // One bounded visual batch per invocation. The cursor lives in the DB; each
    // subsequent invocation continues where it stopped, even across deployments.
    if(Date.now()>deadline-23000){await finish({status:"queued",nextAttemptAt:new Date()});return;}
    const batch=await prisma.trackingTarget.findMany({where:{...base,id:{...base.id,gt:job.visualCursor},imageUrl:{not:null}},orderBy:{id:"asc"},take:8});
    if(!batch.length){await finish({status:"complete",failures:0});return;}
    const visual=await compareImages(report,type,batch.filter(t=>!t.legacyVehicleWatchId||t.reason!=="Seguimiento desde reporte #"+report.id));
    const targetById=new Map(batch.map(t=>[t.id,t]));
    await saveMatches(report,visual.map(v=>({target:targetById.get(v.targetId)!,confidence:v.confidence,reason:v.reason})));
    await prisma.trackingScan.updateMany({where,data:{visualCursor:batch.at(-1)!.id,failures:0}});
    await finish({status:"queued",nextAttemptAt:new Date(),failures:0});
  }catch(error){
    console.error("[TRACKING] Análisis nacional pendiente:", job.reportId,error instanceof Error?error.message:"error");
    // Retry without dropping a page or repeating already reviewed matches.
    await finish({status:"queued",failures:job.failures+1,nextAttemptAt:new Date(Date.now()+Math.min(300000,15000*2**Math.min(job.failures,5)))});
  }
}
