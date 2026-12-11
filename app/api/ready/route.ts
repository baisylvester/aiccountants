import { NextResponse } from 'next/server';
import { db } from '@/server/db';
import { redis } from '@/server/queue';
import { runnerMode,appVersion,workerHeartbeatName } from '@/server/config';
export const dynamic='force-dynamic';
export async function GET(){try{
  await db.query('SELECT id FROM organizations LIMIT 1');await redis().ping();
  const worker=(await db.query<{mode:string}>("SELECT mode FROM service_heartbeats WHERE name=$1 AND seen_at>now()-interval '15 seconds'",[workerHeartbeatName()])).rows[0];
  const ready=worker?.mode===runnerMode();return NextResponse.json({ready,version:appVersion,database:true,queue:true,worker:ready},{status:ready?200:503,headers:{'Cache-Control':'no-store'}});
}catch{return NextResponse.json({ready:false,error:'Database or queue unavailable.'},{status:503});}}
