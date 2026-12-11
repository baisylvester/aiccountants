import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkOrigin,requireUser } from '@/server/auth';
import { transaction } from '@/server/db';
import { findRun,scheduleAudit } from '@/server/runs';
import { AppError } from '@/server/config';
import { failure } from '@/server/http';
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){try{
  checkOrigin(request);const user=await requireUser();const id=z.uuid().parse((await params).id);
  const child=await transaction(async c=>{
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[user.org_id]);
    const run=await findRun(c,user.org_id,id);if(run.status!=='completed'||run.agent_id==='audrey')throw new AppError('Select a completed team report for source verification.',409);
    await scheduleAudit(c,run);return(await c.query<{id:string}>('SELECT id FROM runs WHERE parent_run_id=$1 AND org_id=$2',[id,user.org_id])).rows[0];
  });return NextResponse.json(child,{status:201});
}catch(error){return failure(error);}}
