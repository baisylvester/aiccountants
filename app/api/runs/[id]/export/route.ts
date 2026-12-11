import { z } from 'zod';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { findRun } from '@/server/runs';
import { workbook } from '@/server/workbook';
import { AppError } from '@/server/config';
import { failure } from '@/server/http';
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){try{
  const user=await requireUser();const id=z.uuid().parse((await params).id);const run=await findRun(db,user.org_id,id);
  if(!run.report||run.status!=='completed')throw new AppError('The workbook is not ready.',409);
  return new Response(new Uint8Array(await workbook(run.report)),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="aiccountants-${run.agent_id}-${run.id}.xlsx"`,'Cache-Control':'private, no-store'}});
}catch(error){return failure(error);}}
