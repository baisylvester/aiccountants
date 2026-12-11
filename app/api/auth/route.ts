import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkOrigin,issueSession,login,logout,setupOwner,registerAccount } from '@/server/auth';
import { body,failure } from '@/server/http';
import { db } from '@/server/db';
import { guardAuthRequest } from '@/server/auth-rate';
const credentials=z.object({email:z.email().max(254),password:z.string().min(12).max(256)});
export async function POST(request:Request){try{
  checkOrigin(request);const data=await body(request);
  const action=z.enum(['login','logout','setup','register']).parse(data.action);
  await guardAuthRequest(db,request,action);
  if(data.action==='logout'){await logout();return NextResponse.json({ok:true});}
  const input=credentials.parse(data);
  const registration=action==='setup'||action==='register'?{...input,...z.object({token:z.string().min(20).max(256),company:z.string().trim().min(2).max(100)}).parse(data)}:null;
  const user=registration?(action==='setup'?await setupOwner(registration):await registerAccount(registration)):await login(input.email,input.password);
  await issueSession(user);return NextResponse.json({ok:true});
}catch(error){return failure(error);}}
