import type { Entity, ReviewReport, ReviewRow, ReviewTable, RunParams } from './agents';
import type { QboCell, QboReport, QboRow } from './integrations/quickbooks';
import { fetchReport, verifyCompany } from './integrations/quickbooks';
export function periodDates(month: number, year: number) {
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const end = `${year}-${String(month).padStart(2, '0')}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}`;
  return { start, end };
}
export function comparisonDates(params: RunParams) {
  const month = params.compare === 'prior-year' ? params.month : params.month === 1 ? 12 : params.month - 1;
  const year = params.compare === 'prior-year' || params.month === 1 ? params.year - 1 : params.year;
  return periodDates(month, year);
}
export function cents(value: string): number {
  const text = value.trim();
  if (text === '') return 0;
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) throw new Error(`Unrecognized financial amount. The report was stopped rather than approximated.`);
  const negative = text.startsWith('-'); const [whole, fraction = ''] = text.replace('-', '').split('.');
  const amount = Number(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0')));
  if (!Number.isSafeInteger(amount)) throw new Error('Financial amount exceeds the supported exact-cent range.');
  return negative ? -amount : amount;
}
interface SourceRow { key: string; account: string; amount: number; total: boolean; }
export function reportRows(report: QboReport, customers = false): SourceRow[] {
  const result: SourceRow[] = [];
  // Reject multi-column reports: picking an arbitrary total can double count values.
  const columns = report.Columns?.Column;
  if (columns && (columns.length !== 2 || columns[1].ColType !== 'Money')) throw new Error('Expected a single-total report with one label and one money column.');
  if(customers){
    const found=new Map<string,{row:SourceRow;subtotal:boolean}>();
    function customerRows(rows:QboRow[]){for(const row of rows){
      const identity=row.Header?.ColData?.[0]?.id||row.Summary?.ColData?.[0]?.id||row.ColData?.[0]?.id;
      const cells=row.Summary?.ColData||row.ColData;
      if(identity&&cells){
        if(cells.length!==2||cells[1].value===undefined)throw new Error('A customer report row is incomplete.');
        const next={key:`customer:${identity}`,account:row.Header?.ColData?.[0]?.value||(cells[0].value||'').replace(/^Total (?:for )?/i,''),amount:cents(cells[1].value),total:false};
        const subtotal=!!row.Summary;const previous=found.get(identity);
        if(previous&&previous.subtotal===subtotal&&previous.row.amount!==next.amount)throw new Error('Ambiguous duplicate customer amounts.');
        if(!previous||subtotal)found.set(identity,{row:next,subtotal});
      }else if(row.Rows?.Row)customerRows(row.Rows.Row);
      // A section/grand total without a customer ID is never a customer.
    }}
    customerRows(report.Rows?.Row||[]);
    if(!found.size)throw new Error('No identifiable customer rows in the customer report.');
    return[...found.values()].map(x=>x.row);
  }
  function add(cells: QboCell[] | undefined, parent: string[], total: boolean, group?: string) {
    if (!cells?.length) return;
    if (cells.length !== 2 || cells[1].value === undefined) throw new Error('A financial row is incomplete.');
    const account = cells[0].value || group || 'Unnamed account';
    const identity = cells[0].id || (total && group ? group : account.replace(/^Total (?:for )?/i, ''));
    result.push({ key: [...parent, `${total ? 'total' : 'account'}:${identity}`].join('/'), account, amount: cents(cells[1].value), total });
  }
  function walk(rows: QboRow[], parent: string[]) {
    for (const row of rows) {
      const label = row.group || row.Header?.ColData?.[0]?.value || '';
      if (row.ColData) add(row.ColData, parent, false);
      if (row.Rows?.Row) walk(row.Rows.Row, label ? [...parent, label] : parent);
      if (row.Summary?.ColData) add(row.Summary.ColData, parent, true, label);
    }
  }
  walk(report.Rows?.Row || [], []);
  if (new Set(result.map(r => r.key)).size !== result.length) throw new Error('Duplicate account identities in the report. Review stopped to avoid ambiguous totals.');
  return result;
}
export function compareReports(current: QboReport, prior: QboReport, threshold: number, customers = false): ReviewRow[] {
  const now = new Map(reportRows(current, customers).map(r => [r.key, r])); const before = new Map(reportRows(prior, customers).map(r => [r.key, r]));
  return [...new Set([...now.keys(), ...before.keys()])].map(key => {
    const c = now.get(key); const p = before.get(key); const cv = c?.amount ?? 0; const pv = p?.amount ?? 0; const delta = cv - pv;
    if (!Number.isSafeInteger(delta)) throw new Error('Financial variance exceeds the supported exact-cent range.');
    const percent = pv === 0 ? null : Math.round(delta / Math.abs(pv) * 10000) / 100;
    const flag = (pv === 0 && cv !== 0) || (percent !== null && Math.abs(percent) > 50) ? 'Major' : percent !== null && Math.abs(percent) > threshold ? 'Watch' : 'OK';
    return { key, account: c?.account || p!.account, current: cv / 100, prior: pv / 100, change: delta / 100, percent, flag, total: c?.total ?? p!.total };
  });
}
function groupAmount(report: QboReport, group: string): number | null {
  let amount: number | null = null;
  function walk(rows: QboRow[]) { for (const row of rows) { if (row.group === group && row.Summary?.ColData?.[1]?.value !== undefined) amount = cents(row.Summary.ColData[1].value!) / 100; if (row.Rows?.Row) walk(row.Rows.Row); } }
  walk(report.Rows?.Row || []); return amount;
}
export async function buildLiveReview(entity: Entity, params: RunParams, signal: AbortSignal, progress: (message: string) => Promise<void>): Promise<ReviewReport> {
  await progress('Verifying the connected QuickBooks company.');
  const company = await verifyCompany(entity, signal); const current = periodDates(params.month, params.year); const prior = comparisonDates(params);
  const sources: ReviewReport['sources'] = [];
  async function read(name: 'ProfitAndLoss' | 'BalanceSheet' | 'CustomerSales', dates: {start: string; end: string}) {
    signal.throwIfAborted();
    const report = await fetchReport(entity, name, dates.start, dates.end, signal);
    sources.push({ name, ...dates, fetchedAt: new Date().toISOString() }); return report;
  }
  await progress('Reading current and comparison financial reports.');
  const tables: ReviewTable[] = [];
  const [pl, oldPl, bs, oldBs, customers, oldCustomers] = await Promise.all([
    read('ProfitAndLoss', current), read('ProfitAndLoss', prior), read('BalanceSheet', current), read('BalanceSheet', prior), read('CustomerSales', current), read('CustomerSales', prior),
  ]);
  tables.push({ title: 'Income statement', rows: compareReports(pl, oldPl, Number(entity.variance_threshold)) });
  tables.push({ title: 'Balance sheet flux', rows: compareReports(bs, oldBs, Number(entity.variance_threshold)) });
  tables.push({ title: 'Customer revenue movement', rows: compareReports(customers, oldCustomers, Number(entity.variance_threshold), true) });
  const trend: ReviewReport['trend'] = [];
  for (let month = 1; month <= params.month; month++) {
    await progress(`Reading historical trend: ${params.year}-${String(month).padStart(2, '0')}.`);
    const monthly = month === params.month ? pl : await read('ProfitAndLoss', periodDates(month, params.year));
    trend.push({ period: `${params.year}-${String(month).padStart(2, '0')}`, revenue: groupAmount(monthly, 'Income'), netIncome: groupAmount(monthly, 'NetIncome') });
  }
  return { title: 'Controller review', company, currency: entity.currency, period: `${current.start} — ${current.end}`, comparison: `${prior.start} — ${prior.end}`, mode: 'live', summary: '', findings: [], warnings: [
    `QuickBooks environment: ${process.env.QBO_ENVIRONMENT==='production'?'production':'sandbox'}. Reports use the accrual accounting basis.`,
    'Explanations use account names and period movements. Transaction memos, cancellation emails, and vendor research are not included in this pilot.',
    'Accrual proposals require a separate freshness check and human review. This report does not post or approve journal entries.',
    'Customer movements are ledger-based signals, not confirmed cancellations. Segment and pipeline reconciliation are not included.',
  ], tables, trend, sources, generatedAt: new Date().toISOString() };
}
export function demoReview(entity: Entity, params: RunParams): ReviewReport {
  const make = (revenue: string, payroll: string): QboReport => ({ Rows: { Row: [ { ColData: [{value: 'Services revenue', id: '1'}, {value: revenue}] }, { ColData: [{value: 'Payroll', id: '2'}, {value: payroll}] } ] } });
  const dates = periodDates(params.month, params.year); const prior = comparisonDates(params);
  return { title: 'Controller review · synthetic demonstration', company: entity.name, currency: entity.currency, period: `${dates.start} — ${dates.end}`, comparison: `${prior.start} — ${prior.end}`, mode: 'demo', summary: 'Synthetic revenue increased by 12%, while synthetic payroll increased by 5%. This demonstrates the workflow and is not a review of your books.', findings: ['Services revenue increased by 12,000 in synthetic data.', 'Payroll increased by 2,000 in synthetic data.', 'No external services were contacted and no accounting records were changed.'], warnings: ['DEMO DATA: these amounts are synthetic and must not be used for accounting decisions.'], tables: [ {title: 'Income statement', rows: compareReports(make('112000.00', '42000.00'), make('100000.00','40000.00'), Number(entity.variance_threshold))}, {title: 'Balance sheet flux', rows: [{key:'cash',account:'Cash (synthetic)',current:64000,prior:52000,change:12000,percent:23.08,flag:'Watch',total:false}]}, {title: 'Customer revenue movement', rows: [{key:'customer',account:'Demonstration customer',current:12000,prior:0,change:12000,percent:null,flag:'Major',total:false}]} ], trend: [{period:`${params.year}-${String(params.month).padStart(2,'0')}`,revenue:112000,netIncome:70000}], sources: [{name:'Synthetic fixture',...dates,fetchedAt:new Date().toISOString()}], generatedAt: new Date().toISOString() };
}
export function auditReports(original: ReviewReport, fresh: ReviewReport): ReviewReport {
  const differences: string[] = [];
  if(original.company!==fresh.company||original.currency!==fresh.currency||original.period!==fresh.period||original.comparison!==fresh.comparison||original.mode!==fresh.mode)differences.push('The source company, currency, periods, or execution mode changed. Review the entity mapping.');
  for (const table of original.tables) {
    const latest = fresh.tables.find(t => t.title === table.title);
    const before = new Map(table.rows.map(r => [r.key,r])); const after = new Map((latest?.rows || []).map(r => [r.key,r]));
    for (const key of new Set([...before.keys(),...after.keys()])) {
      const a=before.get(key); const b=after.get(key);
      if (!a || !b || a.current !== b.current || a.prior !== b.prior) differences.push(`${table.title}: ${a?.account || b?.account} differs from the original source snapshot.`);
    }
  }
  for (const table of fresh.tables) if (!original.tables.some(t => t.title === table.title)) differences.push(`New source table: ${table.title}.`);
  const oldTrend=new Map(original.trend.map(t=>[t.period,t]));const newTrend=new Map(fresh.trend.map(t=>[t.period,t]));
  for(const period of new Set([...oldTrend.keys(),...newTrend.keys()])){const a=oldTrend.get(period),b=newTrend.get(period);if(!a||!b||a.revenue!==b.revenue||a.netIncome!==b.netIncome)differences.push(`Historical trend ${period} differs from the original source snapshot.`);}
  // PostgreSQL jsonb reorders object keys; compare schedule values in a fixed shape.
  const schedules=(report:ReviewReport)=>(report.grids||[]).map(grid=>[grid.title,grid.columns,grid.rows]);
  if(JSON.stringify(schedules(original))!==JSON.stringify(schedules(fresh)))differences.push('A role-specific schedule or draft differs from the original report snapshot.');
  return { ...fresh, title: 'Independent source verification', summary: differences.length ? `${differences.length} source differences need human review. The original report has not been changed.` : 'The freshly retrieved source amounts match the original review snapshot.', findings: differences.length ? differences : ['Current and prior amounts match in every compared table.'], warnings: [...fresh.warnings, 'This verifies source consistency only. It is not a comprehensive IAS/IFRS audit or an assurance opinion.'], audit: {matched: differences.length === 0, differences} };
}
