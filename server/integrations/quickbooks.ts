import { accessToken } from './oauth';
import { AppError } from '../config';
import type { Entity } from '../agents';
export interface QboCell { value?: string; id?: string; }
export interface QboRow { ColData?: QboCell[]; Header?: { ColData?: QboCell[] }; Summary?: { ColData?: QboCell[] }; Rows?: { Row?: QboRow[] }; group?: string; type?: string; }
export interface QboReport { Header?: { Currency?: string; ReportName?: string; StartPeriod?: string; EndPeriod?: string; ReportBasis?: string; Option?: { Name: string; Value: string }[] }; Columns?: { Column?: { ColType?: string; ColTitle?: string }[] }; Rows?: { Row?: QboRow[] }; }
export async function qboGet(entity: Entity, path: string, params: Record<string,string> = {}, signal?: AbortSignal) {
  const token = await accessToken(entity.org_id, 'quickbooks', entity.realm_id);
  const host = process.env.QBO_ENVIRONMENT === 'production' ? 'quickbooks.api.intuit.com' : 'sandbox-quickbooks.api.intuit.com';
  const url = new URL(`https://${host}/v3/company/${encodeURIComponent(entity.realm_id)}/${path}`); url.search = new URLSearchParams(params).toString();
  // This adapter deliberately exposes GET only. No accounting mutations exist.
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000) });
  if (!response.ok) throw new AppError(`QuickBooks ${response.status}: unable to read ${path.split('/')[0]}. Check the connection and company mapping.`, 422);
  return response.json();
}
export async function verifyCompany(entity: Entity, signal?: AbortSignal) {
  const result = await qboGet(entity, `companyinfo/${encodeURIComponent(entity.realm_id)}`, {}, signal);
  const name = result.CompanyInfo?.CompanyName as string | undefined;
  if (!name || name.trim().toLowerCase() !== entity.ledger_name.trim().toLowerCase()) throw new AppError('The connected QuickBooks company does not match this entity’s ledger name. Correct the mapping before running.', 422);
  return name;
}
export async function fetchReport(entity: Entity, name: 'ProfitAndLoss' | 'BalanceSheet' | 'CustomerSales', start: string, end: string, signal?: AbortSignal): Promise<QboReport> {
  const report = await qboGet(entity, `reports/${name}`, { start_date: start, end_date: end, accounting_method: 'Accrual', summarize_column_by: 'Total' }, signal) as QboReport;
  if (report.Header?.Option?.some(x => x.Name === 'NoReportData' && x.Value === 'true') || !report.Rows?.Row?.length) throw new AppError(`QuickBooks returned no ${name} data for ${start} through ${end}. Choose a period with data.`, 422);
  const currency = report.Header?.Currency;
  if (!currency || currency !== entity.currency) throw new AppError(`Report currency ${currency || 'unknown'} does not match entity currency ${entity.currency}.`, 422);
  if(report.Header?.ReportName!==name||report.Header.EndPeriod!==end||(name!=='BalanceSheet'&&report.Header.StartPeriod!==start)||report.Header.ReportBasis!=='Accrual')throw new AppError('QuickBooks returned unexpected report dates, report type, or accounting basis. The review stopped to avoid comparing the wrong periods.',422);
  return report;
}
