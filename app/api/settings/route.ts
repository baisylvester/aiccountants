import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkOrigin,requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { body,failure } from '@/server/http';
export async function POST(request:Request){try{
  checkOrigin(request);const user=await requireUser();const input=z.object({auto_audit:z.boolean(),notify_slack:z.boolean(),slack_channel:z.string().regex(/^[A-Z0-9]*$/).max(30)}).refine(x=>!x.notify_slack||x.slack_channel.length>0,{message:'Choose a Slack channel ID before enabling notifications.'}).parse(await body(request));
  await db.query('UPDATE organizations SET auto_audit=$2,notify_slack=$3,slack_channel=$4 WHERE id=$1',[user.org_id,input.auto_audit,input.notify_slack,input.slack_channel]);return NextResponse.json({ok:true});
}catch(error){return failure(error);}}
