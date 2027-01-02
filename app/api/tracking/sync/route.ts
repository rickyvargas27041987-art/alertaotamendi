import { NextResponse } from "next/server";
import { processTrackingQueue } from "@/lib/trackingMatcher";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function POST(request:Request){
  const secret=process.env.CRON_SECRET?.trim();
  if(!secret||request.headers.get("authorization")!=="Bearer "+secret)return NextResponse.json({success:false},{status:401});
  try{await processTrackingQueue();return NextResponse.json({success:true});}
  catch{return NextResponse.json({success:false},{status:503});}
}
export const GET=POST;
