import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkOrigin,requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { body,failure } from '@/server/http';
import { providers } from '@/server/integrations/oauth';
export async function DELETE(request:Request,{params}:{params:Promise<{provider:string}>}){try{
  checkOrigin(request);const user=await requireUser();const provider=z.enum(providers).parse((await params).provider);const input=z.object({id:z.uuid()}).parse(await body(request));
  await db.query('DELETE FROM connections WHERE id=$1 AND org_id=$2 AND provider=$3',[input.id,user.org_id,provider]);return NextResponse.json({ok:true});
}catch(error){return failure(error);}}
