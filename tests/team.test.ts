import { describe,it,expect } from 'vitest';
import { agents,agentIds,type Entity,type RunParams } from '../server/agents';
import { prepareTeamReport,validateWorkflowInput } from '../server/team';
import { demoReview,auditReports } from '../server/review';
import { agingGrid } from '../server/team-sources';
import { runInput } from '../server/runs';
const entity:Entity={id:'x',org_id:'y',name:'Demo',ledger_name:'Demo',realm_id:'',currency:'USD',archive_folder:'',variance_threshold:5};
const params:RunParams={month:11,year:2026,compare:'prior-year',debitAccount:'Demo expense',creditAccount:'Demo liability',entryAmount:'1000.01',entryReason:'User-provided synthetic accrual evidence.',customerName:'Demo customer',invoiceDescription:'Demo service',invoiceAmount:'1200.50',contractText:'Synthetic example contract: monthly service fee USD 1,200.50. Not a real signed contract.'};
describe('full AI accounting team',()=>{
  it('enables all ten members with distinct work products',()=>{
    expect(agents).toHaveLength(10);expect(agents.every(agent=>agent.available)).toBe(true);
    const base=demoReview(entity,params);const reports=agentIds.map(id=>prepareTeamReport(id,base,params));
    expect(new Set(reports.map(report=>report.title)).size).toBe(10);
    for(const report of reports){expect(report.agentId).toBeTruthy();expect(report.sections!.length).toBeGreaterThan(1);expect(report.summary).toContain('synthetic');expect(report.mode).toBe('demo');}
    expect(base.grids).toBeUndefined();
  });
  it('balances Annie proposals in exact cents and keeps them drafts',()=>{
    const report=prepareTeamReport('annie',demoReview(entity,params),params);const rows=report.grids![0].rows;
    expect(rows[0][1]).toBe(1000.01);expect(rows[1][2]).toBe(1000.01);expect(rows[2][1]).toBe(rows[2][2]);
    expect(report.sections!.flatMap(s=>s.items).find(item=>item.label==='Human posting')?.status).toBe('review');
    expect(()=>validateWorkflowInput('annie',{...params,creditAccount:params.debitAccount})).toThrow('different');
    expect(()=>validateWorkflowInput('annie',{...params,entryAmount:'-1'})).toThrow('positive');
  });
  it('requires contract context for Billie and never claims an invoice was sent',()=>{
    expect(()=>validateWorkflowInput('billie',{...params,contractText:''})).toThrow('contract text');
    const report=prepareTeamReport('billie',demoReview(entity,params),params);
    expect(report.grids![0].rows[0]).toEqual(['Demo customer','Demo service',1200.5,'DRAFT — human approval required']);
    expect(report.sections!.flatMap(s=>s.items).find(item=>item.label==='Sending')?.detail).toContain('No customer, invoice');
  });
  it('detects changed role-specific schedules in source verification',()=>{
    const original=prepareTeamReport('billie',demoReview(entity,params),params);const fresh=structuredClone(original);fresh.grids![0].rows[0][2]=999;
    expect(auditReports(original,fresh).audit?.matched).toBe(false);
  });
  it('matches schedules after database JSON object-key reordering',()=>{
    const original=prepareTeamReport('billie',demoReview(entity,params),params);
    const stored=structuredClone(original);stored.grids=stored.grids!.map(grid=>({rows:grid.rows,title:grid.title,columns:grid.columns}));
    expect(auditReports(stored,original).audit?.matched).toBe(true);
  });
  it('parses dated aging columns without double-counting or hiding totals',()=>{
    const grid=agingGrid({Columns:{Column:[{ColType:'Customer',ColTitle:'Customer'},{ColType:'Money',ColTitle:'Current'},{ColType:'Money',ColTitle:'Total'}]},Rows:{Row:[{ColData:[{value:'Demo customer'},{value:'10.01'},{value:'10.01'}]},{group:'GrandTotal',Summary:{ColData:[{value:'TOTAL'},{value:'10.01'},{value:'10.01'}]}}]}},'Receivables aging');
    expect(grid.rows).toEqual([['Demo customer',10.01,10.01],['TOTAL',10.01,10.01]]);
  });
  it('rejects unknown team members at the API schema boundary',()=>{
    expect(()=>runInput.parse({agentId:'unknown',entityId:crypto.randomUUID(),requestKey:crypto.randomUUID(),...params})).toThrow();
  });
});
