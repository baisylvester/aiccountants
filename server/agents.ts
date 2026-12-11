export const agents = [
  { id: 'connie', name: 'Connie', role: 'Controller', skill: 'controller-review', initials: 'CO', color: '#dc866a', available: true, description: 'Compare financial periods, trace variances, and prepare a review with source evidence.' },
  { id: 'cleo', name: 'Cleo', role: 'Accounting Manager', skill: 'mec', initials: 'CL', color: '#a0b98c', available: true, description: 'Track the close checklist and coordinate the accounting team.' },
  { id: 'vera', name: 'Vera', role: 'Accounting Supervisor', skill: 'financial-reviewer', initials: 'VE', color: '#b3a6d9', available: true, description: 'Review balances, investigate movements, and explain segment performance.' },
  { id: 'annie', name: 'Annie', role: 'Accountant', skill: 'accountant', initials: 'AN', color: '#c3b16f', available: true, description: 'Draft balanced journal-entry proposals for human approval.' },
  { id: 'billie', name: 'Billie', role: 'Billing Specialist', skill: 'billing', initials: 'BI', color: '#d4a1b6', available: true, description: 'Prepare contract-based invoice drafts and list the checks needed before approval.' },
  { id: 'mabel', name: 'Mabel', role: 'Financial Planning', skill: 'mbr-generator', initials: 'MA', color: '#8cb8ce', available: true, description: 'Prepare a monthly business review and explain the operating story.' },
  { id: 'chuck', name: 'Chuck', role: 'Churn Analyst', skill: 'churnreport', initials: 'CH', color: '#c49acb', available: true, description: 'Reconcile customer revenue changes and cancellation evidence.' },
  { id: 'finn', name: 'Finn', role: 'Financial Reporting', skill: 'finpack', initials: 'FI', color: '#7cb8a4', available: true, description: 'Assemble the financial package, receivables, and payables.' },
  { id: 'audrey', name: 'Audrey', role: 'Auditor', skill: 'auditor', initials: 'AU', color: '#8da1d6', available: true, description: 'Independently re-fetch a completed review and flag differences.' },
  { id: 'cassie', name: 'Cassie', role: 'CFO', skill: 'cfo-ai-agent', initials: 'CA', color: '#d3b97e', available: true, description: 'Bring the team’s findings together into a financial overview.' },
] as const;
export const agentIds = ['connie','cleo','vera','annie','billie','mabel','chuck','finn','audrey','cassie'] as const;
export type AgentId = typeof agentIds[number];
export const workflowNames:Record<AgentId,string>={connie:'Controller review',cleo:'Month-end close checklist',vera:'Financial supervision review',annie:'Journal-entry proposal',billie:'Contract invoice proposal',mabel:'Monthly business review',chuck:'Customer revenue and churn signals',finn:'Financial reporting package',audrey:'Source integrity review',cassie:'CFO overview'};
export const getAgent = (id: string) => agents.find(a => a.id === id);
export interface Entity { id: string; org_id: string; name: string; ledger_name: string; realm_id: string; currency: string; archive_folder: string; variance_threshold: number | string; }
export interface RunParams {
  month: number; year: number; compare: 'prior-year' | 'prior-month';
  notes?: string; sourceRunId?: string; parentRunId?: string;
  debitAccount?: string; creditAccount?: string; entryAmount?: string; entryReason?: string;
  contractText?: string; customerName?: string; invoiceDescription?: string; invoiceAmount?: string;
}
export interface Run { id: string; org_id: string; user_id: string; entity_id: string; agent_id: string; status: string; mode: 'demo' | 'live'; params: RunParams; parent_run_id: string | null; report: ReviewReport | null; error: string | null; cancel_requested: boolean; created_at: string; started_at: string | null; finished_at: string | null; }
export interface ReviewRow { key: string; account: string; current: number; prior: number; change: number; percent: number | null; flag: 'OK' | 'Watch' | 'Major'; total: boolean; }
export interface ReviewTable { title: string; rows: ReviewRow[]; }
export interface ReportGrid { title: string; columns: string[]; rows: (string | number | null)[][]; }
export interface ReportSection { title: string; items: { label: string; status: 'verified' | 'review' | 'note'; detail: string }[]; }
export interface ReviewReport { agentId?: AgentId; grids?: ReportGrid[]; sections?: ReportSection[]; title: string; company: string; currency: string; period: string; comparison: string; mode: 'demo' | 'live'; summary: string; findings: string[]; warnings: string[]; tables: ReviewTable[]; trend: { period: string; revenue: number | null; netIncome: number | null }[]; sources: { name: string; start: string; end: string; fetchedAt: string }[]; generatedAt: string; audit?: { matched: boolean; differences: string[] }; archiveUrl?: string; }
