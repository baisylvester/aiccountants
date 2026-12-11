import { NextResponse } from 'next/server';
import { checkOrigin,requireUser } from '@/server/auth';
import { transaction } from '@/server/db';
import { runnerMode,AppError,workerHeartbeatName } from '@/server/config';
import { newRun,runInput } from '@/server/runs';
import { enqueue } from '@/server/queue';
import { body,failure } from '@/server/http';
export async function POST(request:Request){try{
  checkOrigin(request);const user=await requireUser();const input=runInput.parse(await body(request));
  const run=await transaction(async c=>{
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[user.org_id]);
    if(!(await c.query("SELECT name FROM service_heartbeats WHERE name=$1 AND mode=$2 AND seen_at>now()-interval '15 seconds'",[workerHeartbeatName(),runnerMode()])).rows.length)throw new AppError('The worker is offline or running a different release/mode. Start the matching worker first.',503);
    return newRun(c,user,input,runnerMode());
  });
  // The worker's database dispatcher recovers queued rows if Redis is briefly down.
  try{await enqueue(run.id);}catch{console.warn('Run saved; queue dispatcher will retry delivery.');}
  return NextResponse.json({id:run.id,status:run.status},{status:201});
}catch(error){return failure(error);}}
