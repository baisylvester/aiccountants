import { db, type Database } from '../server/db';
import { getAgent,type AgentId,type Run,type Entity,type ReviewReport } from '../server/agents';
import { AppError,appUrl } from '../server/config';
import { buildLiveReview,demoReview,auditReports } from '../server/review';
import { explain } from './narrative';
import { workbook } from '../server/workbook';
import { archiveWorkbook,notifySlack } from '../server/integrations/outputs';
import { scheduleAudit } from '../server/runs';
import { prepareTeamReport } from '../server/team';
import { teamSources } from '../server/team-sources';
export interface ExecutionDependencies {
  database:Database;
  liveReview:typeof buildLiveReview;
  explain:typeof explain;
  archive:typeof archiveWorkbook;
  notify:typeof notifySlack;
  sources?:typeof teamSources;
}
const defaults:ExecutionDependencies={database:db,liveReview:buildLiveReview,explain,archive:archiveWorkbook,notify:notifySlack};
export async function processRun(runId:string,controller:AbortController,deps:ExecutionDependencies=defaults):Promise<void> {
  const database=deps.database;
  const run=(await database.query<Run>("UPDATE runs SET status='running',started_at=COALESCE(started_at,now()),error=NULL WHERE id=$1 AND status IN ('queued','retrying','running') AND cancel_requested=false RETURNING *",[runId])).rows[0];
  if(!run)return;
  const event=async(message:string)=>{await database.query('INSERT INTO run_events(run_id,message) VALUES($1,$2)',[runId,message]);};
  const entity=(await database.query<Entity>('SELECT * FROM entities WHERE id=$1 AND org_id=$2',[run.entity_id,run.org_id])).rows[0];
  if(!entity)throw new AppError('The entity configuration is no longer available.');
  if(!getAgent(run.agent_id))throw new AppError('This team member is not configured.');
  controller.signal.throwIfAborted();
  await event(run.mode==='demo'?'Starting a synthetic demonstration. No external services will be contacted.':'Starting a live, read-only financial review.');
  let parent:Run|undefined;
  if(run.agent_id==='audrey'&&run.parent_run_id){
    parent=(await database.query<Run>("SELECT * FROM runs WHERE id=$1 AND org_id=$2 AND status='completed'",[run.parent_run_id,run.org_id])).rows[0];
    if(!parent?.report||parent.agent_id==='audrey'||parent.entity_id!==run.entity_id||parent.mode!==run.mode)throw new AppError('The original completed team report is unavailable or its entity/mode no longer matches.');
  }
  const role=(parent?.agent_id||run.agent_id) as AgentId;const params=parent?.params||run.params;
  let report:ReviewReport;
  if(run.mode==='demo') {
    await new Promise((resolve,reject)=>{const timeout=setTimeout(resolve,750);controller.signal.addEventListener('abort',()=>{clearTimeout(timeout);reject(new Error('Cancelled'));},{once:true});});
    report=demoReview(entity,params);
  } else report=await deps.liveReview(entity,params,controller.signal,event);
  const additional=await(deps.sources||teamSources)(role,entity,params,run.mode,controller.signal);
  report.sources.push(...additional.sources);
  report=prepareTeamReport(role,report,params,additional.grids);
  if(role==='annie'&&run.mode==='live'){
    const mbr=(await database.query<Run>("SELECT * FROM runs WHERE org_id=$1 AND entity_id=$2 AND agent_id='mabel' AND status='completed' AND mode='live' AND params->>'month'=$3 AND params->>'year'=$4 ORDER BY finished_at DESC LIMIT 1",[run.org_id,entity.id,String(params.month),String(params.year)])).rows[0];
    if(!mbr?.report)throw new AppError('The required Mabel MBR is unavailable. Run Mabel for this entity and period first.');
    report.sections!.push({title:'Source management review',items:[{label:`Mabel report ${mbr.id}`,status:'note',detail:mbr.report.summary}]});
    report.sources.push({name:`Saved Mabel MBR ${mbr.id}`,start:report.period.split(' — ')[0],end:report.period.split(' — ')[1],fetchedAt:new Date().toISOString()});
  }
  controller.signal.throwIfAborted();
  if(parent?.report) {
    report=auditReports(parent.report,report);report.agentId='audrey';
    await event(report.audit?.matched?'All re-fetched source values match.':'Source differences found; human review is required.');
  } else if(run.mode==='live') {
    await event(`Source data prepared. Asking ${getAgent(run.agent_id)!.name} to explain the ${getAgent(run.agent_id)!.role.toLowerCase()} work product.`);
    report=await deps.explain(report,controller);
  }
  const settings=(await database.query<{auto_audit:boolean;notify_slack:boolean;slack_channel:string}>('SELECT auto_audit,notify_slack,slack_channel FROM organizations WHERE id=$1',[run.org_id])).rows[0];
  // Reserve each external action before dispatch. An ambiguous interrupted upload or
  // message is never automatically re-sent by a retried job.
  const reserve=async(kind:string)=>(await database.query('INSERT INTO run_side_effects(run_id,kind) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING kind',[run.id,kind])).rows.length>0;
  if(run.mode==='live'&&entity.archive_folder) {
    controller.signal.throwIfAborted();
    if(await reserve('drive'))try {
      report.archiveUrl=await deps.archive(run.org_id,entity.archive_folder,`${entity.name.replace(/[^a-zA-Z0-9_-]/g,'_')}_${run.agent_id}_${run.id}.xlsx`,await workbook(report),controller.signal);
      await event('Workbook archived to Google Drive.');
    }catch{report.warnings.push('Drive archival could not be confirmed. Download the local workbook; check Drive before uploading again.');}
    else report.warnings.push('A prior archival attempt may already exist. Check Drive before uploading again.');
  }
  if(run.mode==='live'&&run.agent_id!=='annie'&&settings?.notify_slack&&settings.slack_channel) {
    controller.signal.throwIfAborted();
    if(await reserve('slack'))try{await deps.notify(run.org_id,settings.slack_channel,`${getAgent(run.agent_id)!.name}'s report ready for ${entity.name}: ${appUrl().origin}/runs/${run.id}${report.audit&&!report.audit.matched?' — source differences need review.':''}`,controller.signal);await event('Report link sent to the configured Slack channel.');}
    catch{report.warnings.push('Slack delivery could not be confirmed. Check the channel before sending again.');}
    else report.warnings.push('A prior Slack delivery may already exist. Check the channel before sending again.');
  }
  controller.signal.throwIfAborted();
  const completed=await database.query("UPDATE runs SET status='completed',report=$2,finished_at=now() WHERE id=$1 AND cancel_requested=false RETURNING id",[run.id,JSON.stringify(report)]);
  if(!completed.rows.length)throw new Error('Cancelled');
  await event('Report completed. The source data has not been changed.');
  if(run.agent_id!=='audrey'&&settings?.auto_audit)await scheduleAudit(database,run);
}
