import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { mkdir } from 'node:fs/promises';
import { z } from 'zod';
import { db,pool } from '../server/db';
import { enqueue,queue,redis,queueName,queuePrefix } from '../server/queue';
import { runnerMode,AppError,workerHeartbeatName } from '../server/config';
import { processRun } from './process-run';
await mkdir(process.env.AGENT_HOME||'.agent-home',{recursive:true});
const controllers=new Map<string,AbortController>();
const connection=new Redis(process.env.REDIS_URL||'redis://localhost:6388',{maxRetriesPerRequest:null});
const worker=new Worker(queueName,async job=>{
  const id=z.uuid().parse(job.data.runId);const controller=new AbortController();controllers.set(id,controller);
  const timeout=setTimeout(()=>controller.abort(new Error('Run exceeded its time limit.')),Number(process.env.AGENT_TIMEOUT_MS||900000));
  const cancelCheck=setInterval(()=>{void db.query<{cancel_requested:boolean}>('SELECT cancel_requested FROM runs WHERE id=$1',[id]).then(r=>{if(r.rows[0]?.cancel_requested)controller.abort(new Error('Cancelled'));}).catch(()=>controller.abort(new Error('Lost database connection.')));},1000);
  try{
    const persisted=(await db.query<{mode:string;status:string}>('SELECT mode,status FROM runs WHERE id=$1',[id])).rows[0];
    if(persisted&&['queued','retrying','running'].includes(persisted.status)&&persisted.mode!==runnerMode())throw new AppError('The execution mode changed after this run was queued. Create a new run in the current mode.');
    await processRun(id,controller);
  }
  catch(error){
    const cancelled=(await db.query<{cancel_requested:boolean}>('SELECT cancel_requested FROM runs WHERE id=$1',[id])).rows[0]?.cancel_requested;
    const message=cancelled?'Cancellation confirmed.':controller.signal.aborted?'Execution stopped because its time limit or service connection was lost.':error instanceof AppError?error.message:'Review execution failed. Check service connections and worker diagnostics.';
    const final=cancelled||error instanceof AppError||job.attemptsMade+1>=Number(job.opts.attempts||1);
    await db.query(`UPDATE runs SET status=$2,error=$3,finished_at=CASE WHEN $4 THEN now() ELSE NULL END WHERE id=$1 AND status<>'completed'`,[id,cancelled?'cancelled':final?'failed':'retrying',message,final]);
    await db.query('INSERT INTO run_events(run_id,message) VALUES($1,$2)',[id,message]);
    if(!final)throw new Error(message);
  }finally{clearTimeout(timeout);clearInterval(cancelCheck);controllers.delete(id);}
},{connection,prefix:queuePrefix(),concurrency:2,maxStalledCount:2});
worker.on('error',error=>console.error('Worker service error:',error.name));
async function dispatch(){
  const mode=runnerMode();
  await db.query(`INSERT INTO service_heartbeats(name,mode,seen_at) VALUES($1,$2,now()) ON CONFLICT(name) DO UPDATE SET mode=excluded.mode,seen_at=now()`,[workerHeartbeatName(),mode]);
  const pending=await db.query<{id:string}>("SELECT id FROM runs WHERE status IN ('queued','retrying') AND cancel_requested=false ORDER BY created_at LIMIT 100");
  for(const run of pending.rows)await enqueue(run.id);
}
await dispatch();
let dispatching=false;
const timer=setInterval(()=>{if(dispatching)return;dispatching=true;void dispatch().catch(error=>console.error('Dispatcher unavailable:',error.name)).finally(()=>{dispatching=false;});},3000);
console.log(`AIccountants worker ready (${runnerMode()} mode).`);
let closing=false;
async function shutdown(){if(closing)return;closing=true;clearInterval(timer);controllers.forEach(c=>c.abort(new Error('Worker shutting down.')));await worker.close();await queue().close();await connection.quit();await redis().quit();await pool().end();}
process.on('SIGTERM',()=>{void shutdown();});process.on('SIGINT',()=>{void shutdown();});
