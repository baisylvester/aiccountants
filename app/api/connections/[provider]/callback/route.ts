import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/server/auth';
import { finishOAuth,providers } from '@/server/integrations/oauth';
import { appUrl } from '@/server/config';
export async function GET(request:Request,{params}:{params:Promise<{provider:string}>}){
  const returnUrl=new URL('/settings/connections',appUrl());
  try{
    const user=await requireUser();const provider=z.enum(providers).parse((await params).provider);const search=new URL(request.url).searchParams;
    if(search.has('error'))throw new Error('Authorization was not completed.');
    const code=z.string().min(1).max(4096).parse(search.get('code'));const state=z.string().min(20).max(256).parse(search.get('state'));
    await finishOAuth(user,provider,code,state,search.get('realmId')||undefined);returnUrl.searchParams.set('connected',provider);
  }catch{returnUrl.searchParams.set('connection_error','Authorization could not be completed. Please sign in and start the connection again.');}
  return NextResponse.redirect(returnUrl);
}
