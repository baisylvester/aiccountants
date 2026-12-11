import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
const globals=globalThis as unknown as {aiccRedis?:Redis;aiccQueue?:Queue};
export function redis() {
  if(!globals.aiccRedis){globals.aiccRedis=new Redis(process.env.REDIS_URL||'redis://localhost:6388',{maxRetriesPerRequest:1,lazyConnect:true,connectTimeout:3000,retryStrategy:attempt=>Math.min(attempt*500,5000)});globals.aiccRedis.on('error',()=>console.warn('Redis connection temporarily unavailable.'));}
  return globals.aiccRedis;
}
export const queueName='aiccountants-runs';
export const queuePrefix=()=>process.env.QUEUE_PREFIX||'bull';
export function queue(){return globals.aiccQueue??=new Queue(queueName,{connection:redis(),prefix:queuePrefix()});}
export async function enqueue(id:string){await queue().add('run',{runId:id},{jobId:id,attempts:3,backoff:{type:'exponential',delay:5000},removeOnComplete:{count:1000},removeOnFail:{count:1000}});}
