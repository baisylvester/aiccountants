import { describe,it,expect,vi,afterEach } from 'vitest';
vi.mock('../server/integrations/oauth',()=>({accessToken:vi.fn(async()=> 'test-only-access-token')}));
import { fetchReport,verifyCompany } from '../server/integrations/quickbooks';
import type { Entity } from '../server/agents';
const entity:Entity={id:'test',org_id:'test',name:'Test company',ledger_name:'Test company',realm_id:'123',currency:'USD',archive_folder:'',variance_threshold:5};
const report=()=>({Header:{Currency:'USD',ReportName:'ProfitAndLoss',StartPeriod:'2026-11-01',EndPeriod:'2026-11-30',ReportBasis:'Accrual'},Columns:{Column:[{ColType:'Account'},{ColType:'Money'}]},Rows:{Row:[{ColData:[{id:'1',value:'Revenue'},{value:'100.00'}]}]}});
afterEach(()=>{vi.unstubAllGlobals();delete process.env.QBO_ENVIRONMENT;});
describe('QuickBooks source boundaries',()=>{
  it('exposes GET-only report access to the selected environment',async()=>{
    const fetcher=vi.fn(async()=>new Response(JSON.stringify(report()),{status:200}));vi.stubGlobal('fetch',fetcher);process.env.QBO_ENVIRONMENT='sandbox';
    await fetchReport(entity,'ProfitAndLoss','2026-11-01','2026-11-30');
    const [url,options]=fetcher.mock.calls[0] as unknown as [URL,RequestInit];expect(url.hostname).toBe('sandbox-quickbooks.api.intuit.com');expect(options.method||'GET').toBe('GET');expect(url.searchParams.get('accounting_method')).toBe('Accrual');
  });
  it('refuses a report returned for the wrong period',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({...report(),Header:{...report().Header,EndPeriod:'2026-10-31'}}))));
    await expect(fetchReport(entity,'ProfitAndLoss','2026-11-01','2026-11-30')).rejects.toThrow('unexpected report dates');
  });
  it('refuses currency mismatches and malformed source metadata',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({...report(),Header:{...report().Header,Currency:'EUR'}}))));
    await expect(fetchReport(entity,'ProfitAndLoss','2026-11-01','2026-11-30')).rejects.toThrow('currency');
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({...report(),Header:{Currency:'USD'}}))));
    await expect(fetchReport(entity,'ProfitAndLoss','2026-11-01','2026-11-30')).rejects.toThrow('unexpected report dates');
  });
  it('verifies the actual company name before reading financial reports',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({CompanyInfo:{CompanyName:'Wrong company'}}))));
    await expect(verifyCompany(entity)).rejects.toThrow('does not match');
  });
});
