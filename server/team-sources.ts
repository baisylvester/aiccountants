import type { AgentId,Entity,ReportGrid,RunParams,ReviewReport } from './agents';
import { qboGet,type QboReport,type QboRow } from './integrations/quickbooks';
import { AppError } from './config';
import { cents,periodDates } from './review';
export function agingGrid(report:QboReport,title:string):ReportGrid{
  const columns=report.Columns?.Column;
  if(!columns?.length||columns.length>20)throw new AppError('The aging report has an unsupported column structure.',422);
  const rows:ReportGrid['rows']=[];
  function walk(items:QboRow[]){for(const row of items){
    const cells=row.ColData||row.Summary?.ColData;
    if(cells){if(cells.length!==columns!.length)throw new AppError('An aging report row is incomplete.',422);rows.push(cells.map((cell,index)=>columns![index].ColType==='Money'?cents(cell.value||'')/100:cell.value||''));}
    if(row.Rows?.Row)walk(row.Rows.Row);
  }}walk(report.Rows?.Row||[]);
  return{title,columns:columns.map((column,index)=>column.ColTitle||(index===0?'Customer / vendor':`Column ${index+1}`)),rows};
}
export async function teamSources(agent:AgentId,entity:Entity,params:RunParams,mode:'demo'|'live',signal:AbortSignal):Promise<{grids:ReportGrid[];sources:ReviewReport['sources']}>{
  if(!['finn','cleo'].includes(agent))return{grids:[],sources:[]};
  const {end}=periodDates(params.month,params.year);const names=['AgedReceivables','AgedPayables'] as const;const grids:ReportGrid[]=[];const sources:ReviewReport['sources']=[];
  for(const name of names){
    signal.throwIfAborted();
    const title=name==='AgedReceivables'?'Receivables aging':'Payables aging';
    if(mode==='demo')grids.push({title,columns:['Customer / vendor',`Current (${entity.currency})`,`31–60 days (${entity.currency})`,`Total (${entity.currency})`],rows:[[name==='AgedReceivables'?'Demo customer':'Demo supplier',name==='AgedReceivables'?12000:5000,3000,name==='AgedReceivables'?15000:8000]]});
    else{
      const report=await qboGet(entity,`reports/${name}`,{report_date:end,aging_method:'Report_Date'},signal) as QboReport;
      const actualDate=report.Header?.Option?.find(x=>x.Name==='report_date')?.Value||report.Header?.EndPeriod;
      if(report.Header?.ReportName!==name||report.Header.Currency!==entity.currency||actualDate!==end)throw new AppError('An aging report returned an unexpected date, currency or report type.',422);
      grids.push(agingGrid(report,title));
    }
    sources.push({name:mode==='demo'?`Synthetic ${title}`:name,start:end,end,fetchedAt:new Date().toISOString()});
  }return{grids,sources};
}
