import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database } from './db';
import type { User } from './auth';
import type { Run, Entity } from './agents';
import { agentIds,type AgentId } from './agents';
import { validateWorkflowInput } from './team';
import { AppError } from './config';
export const runInput = z.object({ agentId: z.enum(agentIds), entityId: z.uuid(), month: z.number().int().min(1).max(12), year: z.number().int().min(2000).max(2100), compare: z.enum(['prior-month','prior-year']), requestKey: z.uuid(),parentRunId:z.uuid().optional(),notes:z.string().trim().max(4000).optional(),debitAccount:z.string().trim().max(200).optional(),creditAccount:z.string().trim().max(200).optional(),entryAmount:z.string().trim().max(30).optional(),entryReason:z.string().trim().max(4000).optional(),contractText:z.string().trim().max(16000).optional(),customerName:z.string().trim().max(200).optional(),invoiceDescription:z.string().trim().max(1000).optional(),invoiceAmount:z.string().trim().max(30).optional() });
export async function newRun(database: Database, user: User, input: z.infer<typeof runInput>, mode: 'demo'|'live'): Promise<Run> {
  const {agentId,entityId,requestKey,...params}=input;
  validateWorkflowInput(agentId,params);
  const previous = (await database.query<Run>('SELECT * FROM runs WHERE org_id=$1 AND request_key=$2',[user.org_id,input.requestKey])).rows[0];
  if(previous) {
    const oldParams=previous.params as unknown as Record<string,unknown>;const nextParams=params as unknown as Record<string,unknown>;
    if(previous.entity_id!==entityId||previous.agent_id!==agentId||[...new Set([...Object.keys(oldParams),...Object.keys(nextParams)])].some(key=>oldParams[key]!==nextParams[key]))throw new AppError('This request key was already used for different parameters.',409);
    return previous;
  }
  const entity = (await database.query<Entity>('SELECT * FROM entities WHERE id=$1 AND org_id=$2',[input.entityId,user.org_id])).rows[0];
  if(!entity)throw new AppError('Choose an entity in your organization.',404);
  const count=(await database.query<{count:string}>("SELECT count(*) FROM runs WHERE org_id=$1 AND status IN ('queued','running','retrying')",[user.org_id])).rows[0];
  if(Number(count.count)>=10)throw new AppError('There are already 10 active runs. Wait or cancel a run.',429);
  let parentId:string|null=null;
  if(input.parentRunId){
    if(agentId!=='audrey')throw new AppError('A parent report is only used for Audrey source verification.');
    const parent=await findRun(database,user.org_id,input.parentRunId);
    if(parent.status!=='completed'||parent.agent_id==='audrey'||parent.entity_id!==entityId||parent.params.month!==params.month||parent.params.year!==params.year||parent.params.compare!==params.compare||parent.mode!==mode)throw new AppError('Select a completed report for this entity, period and execution mode.',409);
    parentId=parent.id;
    const existing=(await database.query<Run>("SELECT * FROM runs WHERE parent_run_id=$1 AND org_id=$2 AND agent_id='audrey'",[parent.id,user.org_id])).rows[0];if(existing)return existing;
  }
  if(mode==='live') {
    if(!process.env.ANTHROPIC_API_KEY)throw new AppError('Configure ANTHROPIC_API_KEY on the worker and web service before a live run.',422);
    if(!entity.realm_id)throw new AppError('Map this entity to its QuickBooks company first.',422);
    if(!(await database.query('SELECT id FROM connections WHERE org_id=$1 AND provider=$2 AND account_key=$3',[user.org_id,'quickbooks',entity.realm_id])).rows.length)throw new AppError('Connect the QuickBooks company in Connections first.',422);
    if(agentId==='annie'&&!(await database.query("SELECT id FROM runs WHERE org_id=$1 AND entity_id=$2 AND agent_id='mabel' AND status='completed' AND mode='live' AND params->>'month'=$3 AND params->>'year'=$4 LIMIT 1",[user.org_id,entity.id,String(params.month),String(params.year)])).rows.length)throw new AppError('Run Mabel for this entity and period before preparing a live Annie proposal.',422);
  }
  return (await database.query<Run>(`INSERT INTO runs(id,org_id,user_id,entity_id,agent_id,status,mode,params,request_key,parent_run_id) VALUES($1,$2,$3,$4,$5,'queued',$6,$7,$8,$9) RETURNING *`,[randomUUID(),user.org_id,user.id,entity.id,agentId,mode,JSON.stringify(params),requestKey,parentId])).rows[0];
}
export async function findRun(database: Database, org: string, id: string) {
  const run=(await database.query<Run>('SELECT * FROM runs WHERE id=$1 AND org_id=$2',[id,org])).rows[0];
  if(!run)throw new AppError('Run not found.',404);return run;
}
export async function cancelRun(database: Database,org:string,id:string) {
  const result=await database.query<Run>(`UPDATE runs SET cancel_requested=true,status=CASE WHEN status IN ('queued','retrying') THEN 'cancelled' ELSE status END,finished_at=CASE WHEN status IN ('queued','retrying') THEN now() ELSE finished_at END WHERE id=$1 AND org_id=$2 AND status IN ('queued','running','retrying') RETURNING *`,[id,org]);
  if(!result.rows[0])throw new AppError('Run is absent or has already finished.',409);return result.rows[0];
}
export async function scheduleAudit(database:Database,run:Run) {
  return database.query(`INSERT INTO runs(id,org_id,user_id,entity_id,agent_id,status,mode,params,request_key,parent_run_id) VALUES($1,$2,$3,$4,'audrey','queued',$5,$6,$7,$8) ON CONFLICT(parent_run_id,agent_id) DO NOTHING RETURNING id`,[randomUUID(),run.org_id,run.user_id,run.entity_id,run.mode,JSON.stringify(run.params),randomUUID(),run.id]);
}
