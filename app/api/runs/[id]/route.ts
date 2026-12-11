import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkOrigin,requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { findRun,cancelRun } from '@/server/runs';
import { failure } from '@/server/http';
export const dynamic='force-dynamic';
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){try{
  const user=await requireUser();const id=z.uuid().parse((await params).id);const run=await findRun(db,user.org_id,id);
  const events=await db.query('SELECT id,message,created_at FROM run_events WHERE run_id=$1 ORDER BY id',[id]);
  return NextResponse.json({run,events:events.rows},{headers:{'Cache-Control':'no-store'}});
}catch(error){return failure(error);}}
export async function DELETE(request:Request,{params}:{params:Promise<{id:string}>}){try{
  checkOrigin(request);const user=await requireUser();const id=z.uuid().parse((await params).id);return NextResponse.json({run:await cancelRun(db,user.org_id,id)});
}catch(error){return failure(error);}}
