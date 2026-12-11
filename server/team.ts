import { AppError } from './config';
import { cents } from './review';
import { getAgent,workflowNames,type AgentId,type ReviewReport,type RunParams,type ReportGrid,type ReportSection } from './agents';
export function validateWorkflowInput(agentId:AgentId,params:RunParams){
  if(agentId==='annie'){
    if(!params.debitAccount?.trim()||!params.creditAccount?.trim()||!params.entryReason?.trim())throw new AppError('Annie needs debit and credit accounts and an evidence-based reason for the proposal.');
    if(params.debitAccount.trim().toLowerCase()===params.creditAccount.trim().toLowerCase())throw new AppError('Choose different debit and credit accounts.');
    if(!params.entryAmount||!/^\d+(\.\d{1,2})?$/.test(params.entryAmount)||cents(params.entryAmount)<=0)throw new AppError('Enter a positive journal-entry amount with at most two decimal places.');
  }
  if(agentId==='billie'){
    if(!params.customerName?.trim()||!params.invoiceDescription?.trim()||(params.contractText?.trim().length||0)<30)throw new AppError('Billie needs a customer, service description, and the relevant contract text (at least 30 characters).');
    if(!params.invoiceAmount||!/^\d+(\.\d{1,2})?$/.test(params.invoiceAmount)||cents(params.invoiceAmount)<=0)throw new AppError('Enter a positive proposed invoice amount with at most two decimal places.');
  }
}
function section(title:string,items:ReportSection['items']):ReportSection{return{title,items};}
export function prepareTeamReport(agentId:AgentId,source:ReviewReport,params:RunParams,aging:ReportGrid[]=[]):ReviewReport{
  validateWorkflowInput(agentId,params);
  const report=structuredClone(source);report.agentId=agentId;report.title=workflowNames[agentId]+(source.mode==='demo'?' · synthetic demonstration':'');report.grids=[...aging];report.sections=[];
  const income=report.tables.find(t=>t.title==='Income statement');const balance=report.tables.find(t=>t.title==='Balance sheet flux');const customers=report.tables.find(t=>t.title==='Customer revenue movement');
  const flagged=(income?.rows||[]).filter(r=>r.flag!=='OK'&&!r.total);const last=report.trend.at(-1);
  const evidenceNote='Amounts come from the supplied report snapshots. Explanations are not transaction-memo evidence.';
  const actions=flagged.slice(0,20).map(r=>({label:r.account,status:'review' as const,detail:`Movement ${r.change.toFixed(2)} ${report.currency}${r.percent===null?' (no prior base)':` (${r.percent.toFixed(2)}%)`}. Investigate the cause before adjusting the ledger.`}));
  const context=section('Source controls',[{label:'Company, period and currency',status:'verified',detail:source.mode==='demo'?'Synthetic fixture, explicitly marked as demonstration data.':'QuickBooks company identity, dates, currency, and supported report structure were checked before analysis.'},{label:'Accounting actions',status:'note',detail:'This workflow creates a local report or draft only. No journal entry is posted and no invoice is created or sent.'}]);
  report.sections.push(context);
  switch(agentId){
    case 'connie': report.sections.push(section('Controller follow-up',actions.length?actions:[{label:'Variance threshold',status:'note',detail:'No non-total income-statement lines exceeded the configured threshold.'}]));break;
    case 'vera':
      report.sections.push(section('Supervisor review queue',[...actions,...(balance?.rows||[]).filter(r=>r.flag!=='OK'&&!r.total).slice(0,20).map(r=>({label:`Balance sheet: ${r.account}`,status:'review' as const,detail:`Movement ${r.change.toFixed(2)} ${report.currency}. Confirm the supporting reconciliation and owner.`}))]));
      report.warnings.push('Abnormal-balance classification, segment margins, and transaction-level explanations need additional account and operational evidence.');break;
    case 'mabel':
      report.grids.push({title:'Management reporting indicators',columns:['Indicator',`Value (${report.currency})`,'Source'],rows:[['Latest monthly revenue',last?.revenue??null,last?.period||'Not reported'],['Latest monthly net income',last?.netIncome??null,last?.period||'Not reported']]});
      report.sections.push(section('Management review agenda',actions.length?actions:[{label:'Operating commentary',status:'review',detail:'Add management context for the period and confirm the financial source pack.'}]));
      report.warnings.push('This MBR is generated from the selected financial snapshots. Budget comparisons, edited templates, and operational KPIs are not supplied.');break;
    case 'cassie':
      report.grids.push({title:'Executive financial indicators',columns:['Indicator','Value','Period'],rows:[['Revenue',last?.revenue??null,last?.period||'Not reported'],['Net income',last?.netIncome??null,last?.period||'Not reported'],['Non-total flagged P&L lines',flagged.length,report.period]]});
      report.sections.push(section('CFO decisions to review',actions.slice(0,8).length?actions.slice(0,8):[{label:'Executive review',status:'review',detail:'Confirm cash forecasts, financing commitments and business context with the controller.'}]));
      report.warnings.push('Cash runway, forecasts, covenants, and budget performance cannot be established from these snapshots alone.');break;
    case 'chuck':{
      const movement=(customers?.rows||[]).filter(r=>!r.total);
      const category=(current:number,prior:number)=>prior>0&&current===0?'Lost revenue signal':prior===0&&current>0?'New revenue':current<prior?'Declined':current>prior?'Grew':'Unchanged';
      report.grids.push({title:'Customer movement classification',columns:['Customer','Category',`Current (${report.currency})`,`Prior (${report.currency})`,`Change (${report.currency})`],rows:movement.map(r=>[r.account,category(r.current,r.prior),r.current,r.prior,r.change])});
      report.sections.push(section('Churn evidence review',movement.filter(r=>r.current<r.prior).map(r=>({label:r.account,status:'review' as const,detail:'Revenue declined. Confirm cancellation, one-off fees, timing, and account ownership before calling this customer churn.'}))));
      report.warnings.push('These are ledger revenue signals, not confirmed cancellations. No Gmail/CRM evidence or bonus policy was supplied; no bonus payout is calculated.');break;
    }
    case 'finn':
      report.sections.push(section('Financial package checklist',[{label:'P&L and balance sheet',status:'verified',detail:'Current and comparison snapshots are included.'},{label:'Receivables and payables aging',status:aging.length===2?'verified':'review',detail:aging.length===2?'Both dated aging schedules are included.':'Dated aging schedules are not present in this source pack.'},{label:'Final tie-outs and sign-off',status:'review',detail:'Confirm report totals, reconciliations and any post-extraction changes before distribution.'}]));break;
    case 'cleo':
      report.sections.push(section('Close checklist',[{label:'Source pack retrieved',status:'verified',detail:'Financial report snapshots were read for the selected period.'},{label:'Bank and balance-sheet reconciliations',status:'review',detail:'A human owner must provide reconciliation evidence.'},{label:'Accruals, prepayments and cut-off',status:'review',detail:'Confirm transaction freshness and supporting schedules before proposing adjustments.'},{label:'AR/AP aging review',status:aging.length===2?'verified':'review',detail:aging.length===2?'Dated aging schedules were retrieved; collection/payment decisions remain with the team.':'Add receivables and payables schedules to the close evidence.'},{label:'Controller sign-off',status:'review',detail:'This checklist does not close, lock or post to the accounting period.'}]));break;
    case 'annie':{
      const amount=cents(params.entryAmount!)/100;
      report.grids.push({title:'Draft journal entry',columns:['Account',`Debit (${report.currency})`,`Credit (${report.currency})`,'Evidence'],rows:[[params.debitAccount!,amount,0,params.entryReason!],[params.creditAccount!,0,amount,params.entryReason!],['TOTAL',amount,amount,'Balanced in integer cents']]});
      report.sections.push(section('Before posting',[{label:'Debit / credit balance',status:'verified',detail:`Debits and credits both equal ${amount.toFixed(2)} ${report.currency}.`},{label:'Chart of accounts and treatment',status:'review',detail:'Confirm the exact account IDs, recognition policy, period, tax treatment and supporting evidence.'},{label:'Duplicate / freshness check',status:'review',detail:'Confirm that this adjustment has not already posted since the evidence was prepared.'},{label:'Human posting',status:'review',detail:'This is a user-evidenced draft. A human must approve and post it separately.'}]));
      report.warnings.push('The proposed amount and accounts were supplied by the user, not inferred from a missing ledger entry. They have not been validated against the chart of accounts or fresh transactions.');break;
    }
    case 'billie':{
      const amount=cents(params.invoiceAmount!)/100;
      report.grids.push({title:'Draft contract invoice',columns:['Customer','Service',`Proposed amount (${report.currency})`,'Status'],rows:[[params.customerName!,params.invoiceDescription!,amount,'DRAFT — human approval required']]});
      report.sections.push(section('Billing approval gates',[{label:'Contract text supplied',status:'verified',detail:'The user supplied the text used to prepare this draft.'},{label:'Signature, prices and dates',status:'review',detail:'Verify signed parties, price, cadence, effective date, billing dates and payment terms against the original contract.'},{label:'Customer, item and duplicate checks',status:'review',detail:'Confirm the ledger customer, billing contact, existing product/service, tax treatment and prior invoices.'},{label:'Sending',status:'note',detail:'No customer, invoice, recurring template, payment or email is created or sent.'}]));
      report.sections.push(section('Provided contract excerpt',[{label:'Source text',status:'note',detail:params.contractText!.slice(0,4000)}]));
      report.warnings.push('This proposal uses user-supplied customer, description and amount. The signed PDF, tax, recurring schedule and sending gates have not been independently validated.');break;
    }
    case 'audrey':
      report.sections.push(section('Independent source integrity checks',[{label:'Report structure and identities',status:'verified',detail:source.mode==='demo'?'Synthetic source identities are consistent.':'The adapter rejected duplicate identities, malformed amounts and unexpected source metadata.'},{label:'Historical snapshot comparison',status:'review',detail:'No parent report was selected. Select a completed team report to compare its saved amounts against a fresh retrieval.'}]));
      report.warnings.push('This is a source integrity review. It is not a comprehensive IAS/IFRS audit or assurance opinion.');break;
  }
  if(params.notes?.trim())report.sections.push(section('User-supplied context',[{label:'Notes',status:'note',detail:params.notes}]));
  if(source.mode==='demo'){
    report.summary=`${getAgent(agentId)!.name} prepared a synthetic ${workflowNames[agentId].toLowerCase()}. The output demonstrates this role’s workflow and does not describe your actual books.`;
    report.findings=[`${workflowNames[agentId]} is ready to review.`,...(actions.length?[`${actions.length} synthetic income-statement lines exceed the variance threshold.`]:[]),'All amounts and source data are synthetic. No external services or accounting writes were used.'];
  }else{report.summary='';report.findings=[];report.warnings.push(evidenceNote);}
  return report;
}
