import { describe,it,expect } from 'vitest';
import { readSheet } from 'read-excel-file/node';
import { periodDates,comparisonDates,cents,compareReports,reportRows,demoReview,auditReports } from '../server/review';
import { workbook } from '../server/workbook';
import type { Entity } from '../server/agents';
const entity:Entity={id:'x',org_id:'y',name:'Synthetic company',ledger_name:'Synthetic company',realm_id:'',currency:'USD',archive_folder:'',variance_threshold:5};
describe('financial source processing',()=>{
  it('compares January with December and respects leap years',()=>{
    expect(comparisonDates({month:1,year:2026,compare:'prior-month'})).toEqual({start:'2025-12-01',end:'2025-12-31'});
    expect(periodDates(2,2024).end).toBe('2024-02-29');
    expect(comparisonDates({month:2,year:2024,compare:'prior-year'}).end).toBe('2023-02-28');
  });
  it('calculates in exact cents and refuses malformed or unsafe amounts',()=>{
    expect(cents('0.10')+cents('0.20')).toBe(30);expect(cents('-42.09')).toBe(-4209);
    for(const bad of ['NaN','12garbage','1,2','1.234','9007199254740992'])expect(()=>cents(bad)).toThrow();
    const report=(value:string)=>({Rows:{Row:[{ColData:[{value:'Cash',id:'1'},{value}]}]}});
    expect(compareReports(report('0.30'),report('0.10'),5)[0]).toMatchObject({current:0.3,prior:0.1,change:0.2,percent:200,flag:'Major'});
    expect(compareReports(report('10.00'),report('0.00'),5)[0]).toMatchObject({percent:null,flag:'Major'});
  });
  it('keeps financial subtotals separate and refuses duplicate account identities',()=>{
    const report={Rows:{Row:[{group:'Income',Rows:{Row:[{ColData:[{value:'Services',id:'1'},{value:'100.00'}]}]},Summary:{ColData:[{value:'Total Income'},{value:'100.00'}]}}]}};
    const rows=reportRows(report);expect(rows).toHaveLength(2);expect(rows.map(r=>r.total)).toEqual([false,true]);
    expect(()=>reportRows({Rows:{Row:[...report.Rows.Row,...report.Rows.Row]}})).toThrow('Duplicate');
  });
  it('uses customer subtotals without counting their detail twice',()=>{
    const report={Rows:{Row:[{Header:{ColData:[{value:'Acme',id:'17'}]},Rows:{Row:[{ColData:[{value:'Acme',id:'17'},{value:'100.00'}]}]},Summary:{ColData:[{value:'Total for Acme',id:'17'},{value:'100.00'}]}}]}};
    expect(reportRows(report,true)).toHaveLength(1);expect(reportRows(report,true)[0].amount).toBe(10000);
  });
  it('does not treat a customer grand total or a category label as a customer',()=>{
    const report={Rows:{Row:[{group:'Customers',Rows:{Row:[{ColData:[{value:'Acme',id:'17'},{value:'100.00'}]},{ColData:[{value:'Service category'},{value:'100.00'}]}]},Summary:{ColData:[{value:'TOTAL'},{value:'100.00'}]}}]}};
    expect(reportRows(report,true)).toEqual([{key:'customer:17',account:'Acme',amount:10000,total:false}]);
  });
  it('flags source changes without modifying the original report',()=>{
    const original=demoReview(entity,{month:11,year:2026,compare:'prior-year'});const fresh=structuredClone(original);
    fresh.tables[0].rows[0].current+=1;const audit=auditReports(original,fresh);
    expect(audit.audit?.matched).toBe(false);expect(audit.audit?.differences).toHaveLength(1);
    expect(original.tables[0].rows[0].current).toBe(112000);
  });
  it('detects changed historical data and changed company mappings',()=>{
    const original=demoReview(entity,{month:11,year:2026,compare:'prior-year'});const fresh=structuredClone(original);fresh.trend[0].revenue=1;fresh.company='Different company';
    const audit=auditReports(original,fresh);expect(audit.audit?.matched).toBe(false);expect(audit.audit?.differences).toHaveLength(2);
  });
  it('exports a real workbook and protects text from spreadsheet formulas',async()=>{
    const report=demoReview(entity,{month:11,year:2026,compare:'prior-year'});report.tables[0].rows[0].account='=HYPERLINK("https://example.invalid")';
    const bytes=await workbook(report);expect(bytes.subarray(0,2).toString()).toBe('PK');
    const rows=await readSheet(bytes,'Income statement');
    expect(rows[1][0]).toBe('\'=HYPERLINK("https://example.invalid")');
    expect(rows[1][1]).toBe(112000);
  });
});
