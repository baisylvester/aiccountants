import { isIP } from 'node:net';
import { sha256 } from './crypto';
import { AppError } from './config';
import type { Database } from './db';

// Enable only behind the private cloud proxy, which overwrites this header.
export async function guardAuthRequest(database:Database,request:Request,action:string,trustedProxy=process.env.TRUST_PROXY_CLIENT_IP==='1'){
  if(!trustedProxy||action==='logout')return;
  const ip=request.headers.get('x-aicc-client-ip')||'';
  if(!isIP(ip))throw new AppError('Authentication proxy configuration is invalid.',503);
  const group=action==='login'?'login':'registration';const limit=group==='login'?30:10;
  const key=sha256(`auth-ip:${group}:${ip}`);
  const result=await database.query<{attempts:number}>(`INSERT INTO login_attempts(key,attempts,reset_at) VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN login_attempts.reset_at<now() THEN 1 ELSE login_attempts.attempts+1 END,reset_at=CASE WHEN login_attempts.reset_at<now() THEN now()+interval '15 minutes' ELSE login_attempts.reset_at END RETURNING attempts`,[key]);
  if(result.rows[0].attempts>limit)throw new AppError('Too many authentication attempts from this address. Try again in 15 minutes.',429);
}
