// Disposable end-to-end harness against local Docker PostgreSQL and Redis.
// Uses a new database and queue prefix; never writes to the owner's workspace.
import pg from 'pg';
import { Redis } from 'ioredis';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
process.loadEnvFile('.env');
const adminUrl=new URL(process.env.DATABASE_URL!);
if(!['localhost','127.0.0.1'].includes(adminUrl.hostname))throw new Error('This disposable test harness only accepts a local database.');
const suffix=randomBytes(8).toString('hex');const databaseName=`aicc_test_${suffix}`;const prefix=`aicc_test_${suffix}`;
const url=new URL(adminUrl);url.pathname=`/${databaseName}`;
const admin=new pg.Client({connectionString:adminUrl.toString()});await admin.connect();await admin.query(`CREATE DATABASE "${databaseName}"`);
const env={...process.env,DATABASE_URL:url.toString(),QUEUE_PREFIX:prefix,SESSION_COOKIE_NAME:prefix+'_session',APP_URL:'http://localhost:8101',RUNNER_MODE:'demo',TOKEN_ENCRYPTION_KEY:randomBytes(32).toString('base64'),APP_SETUP_TOKEN:randomBytes(32).toString('base64url'),NEXT_TELEMETRY_DISABLED:'1',AICC_E2E_DISPOSABLE:'1',AICC_E2E_PASSWORD:'Preview-only-password-2026'};
const children:ReturnType<typeof spawn>[]=[];
function launch(args:string[]){const child=spawn(process.execPath,args,{env,stdio:'inherit'});children.push(child);return child;}
async function command(args:string[]){const child=launch(args);await new Promise<void>((resolve,reject)=>{child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error(`Test subprocess failed (${code}).`)));});}
let closing=false;
async function close(exitCode=0){
  if(closing)return;closing=true;
  for(const child of children)if(child.exitCode===null)child.kill();
  if(!/^aicc_test_[a-f0-9]{16}$/.test(databaseName))throw new Error('Unexpected test database name.');
  const redis=new Redis(process.env.REDIS_URL||'redis://localhost:6388');
  let cursor='0';do{const result=await redis.scan(cursor,'MATCH',`${prefix}:*`,'COUNT',100);cursor=result[0];if(result[1].length)await redis.unlink(...result[1]);}while(cursor!=='0');
  await redis.quit();await admin.query(`DROP DATABASE "${databaseName}" WITH (FORCE)`);await admin.end();
  console.log('Disposable test database and queue removed.');process.exit(exitCode);
}
process.on('SIGINT',()=>{void close();});process.on('SIGTERM',()=>{void close();});
try{
  await command(['--import','tsx','scripts/migrate.ts']);
  launch(['--import','tsx','worker/index.ts']);
  launch(['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','8101']);
  await command(['scripts/smoke.mjs']);
  if(process.argv.includes('--once'))await close();
  console.log('Disposable browser test ready at http://localhost:8101/.');
  console.log('Fixture login: ci-owner@example.invalid / Preview-only-password-2026.');
}catch(error){console.error(error instanceof Error?error.message:'Test stack failed');await close(1);}
