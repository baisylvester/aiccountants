import { NextResponse } from 'next/server';
import { getUser } from '@/server/auth';
import { db } from '@/server/db';
import { runnerMode,appVersion,workerHeartbeatName } from '@/server/config';
import { providers,providerConfig } from '@/server/integrations/oauth';
import { failure } from '@/server/http';
export const dynamic='force-dynamic';
export async function GET(){try{
  const setupRequired=!(await db.query('SELECT id FROM users LIMIT 1')).rows.length;
  const user=await getUser();if(!user)return NextResponse.json({version:appVersion,setupRequired,user:null,mode:runnerMode()},{headers:{'Cache-Control':'no-store'}});
  const [entities,runs,connections,organization,heartbeat]=await Promise.all([
    db.query('SELECT * FROM entities WHERE org_id=$1 ORDER BY name',[user.org_id]),
    db.query("SELECT id,entity_id,agent_id,status,mode,params,error,cancel_requested,created_at,report->>'summary' AS summary FROM runs WHERE org_id=$1 ORDER BY created_at DESC LIMIT 30",[user.org_id]),
    db.query('SELECT id,provider,account_key,label,updated_at FROM connections WHERE org_id=$1 ORDER BY provider',[user.org_id]),
    db.query('SELECT name,auto_audit,notify_slack,slack_channel FROM organizations WHERE id=$1',[user.org_id]),
    db.query<{mode:string}>("SELECT mode FROM service_heartbeats WHERE name=$1 AND seen_at>now()-interval '15 seconds'",[workerHeartbeatName()]),
  ]);
  return NextResponse.json({version:appVersion,user:{email:user.email},mode:runnerMode(),entities:entities.rows,runs:runs.rows,connections:connections.rows,organization:organization.rows[0],workerReady:heartbeat.rows[0]?.mode===runnerMode(),providers:providers.map(provider=>({provider,...providerConfig(provider),ready:providerConfig(provider).missing.length===0})),modelConfigured:!!process.env.ANTHROPIC_API_KEY},{headers:{'Cache-Control':'no-store'}});
}catch(error){return failure(error);}}
