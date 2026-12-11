import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkOrigin,requireUser } from '@/server/auth';
import { beginOAuth,providers } from '@/server/integrations/oauth';
import { failure } from '@/server/http';
export async function POST(request:Request,{params}:{params:Promise<{provider:string}>}){try{
  checkOrigin(request);const user=await requireUser();const provider=z.enum(providers).parse((await params).provider);return NextResponse.json({url:await beginOAuth(user,provider)});
}catch(error){return failure(error);}}
