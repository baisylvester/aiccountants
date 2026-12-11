import writeExcelFile, { type Sheet, type FileContent, type Row } from 'write-excel-file/node';
import type { ReviewReport } from './agents';
function safeText(value: string) { return /^[=+\-@]/.test(value) ? `'${value}` : value; }
export async function workbook(report: ReviewReport): Promise<Buffer> {
  const notes:Row[] = [ [report.title], ['Company',report.company], ['Mode',report.mode], ['Period',report.period], ['Comparison',report.comparison], ['Summary',report.summary], ...report.findings.map(x=>['Finding',x]), ...report.warnings.map(x=>['Limitation',x]), ...report.sources.map(x=>['Source',`${x.name}: ${x.start} to ${x.end}; fetched ${x.fetchedAt}`]) ].map(row=>row.map(value=>({value:safeText(value),type:String})));
  const sheets:Sheet<FileContent>[]=[{sheet:'Review',data:notes,columns:[{width:24},{width:100}]}];
  const amount=(value:number)=>({value,type:Number,format:'#,##0.00;[Red](#,##0.00)'});
  for (const table of report.tables) {
    const data:Row[]=[['Account',`Current (${report.currency})`,`Prior (${report.currency})`,'Change','Change %','Flag'].map(value=>({value,type:String,fontWeight:'bold',backgroundColor:'#183D3D',color:'#FFFFFF'}))];
    for(const row of table.rows)data.push([{value:safeText(row.account),type:String},amount(row.current),amount(row.prior),amount(row.change),row.percent===null?null:{value:row.percent/100,type:Number,format:'0.00%'},{value:row.flag,type:String}]);
    sheets.push({sheet:table.title.slice(0,31),data,columns:[{width:44},{width:20},{width:20},{width:20},{width:16},{width:14}],stickyRowsCount:1});
  }
  sheets.push({sheet:'Historical trend',data:[['Month',`Revenue (${report.currency})`,`Net income (${report.currency})`],...report.trend.map(x=>[x.period,x.revenue,x.netIncome])],columns:[{width:24},{width:24},{width:24}]});
  for(const grid of report.grids||[]){sheets.push({sheet:grid.title.slice(0,31),data:[grid.columns.map(safeText),...grid.rows.map(row=>row.map(value=>typeof value==='string'?{value:safeText(value),type:String}:value))],columns:grid.columns.map((_,index)=>({width:index===0?35:26})),stickyRowsCount:1});}
  if(report.sections?.length)sheets.push({sheet:'Workflow checks',data:[['Section','Check','Status','Evidence / next action'],...report.sections.flatMap(section=>section.items.map(item=>[section.title,item.label,item.status,item.detail].map(safeText)))],columns:[{width:28},{width:38},{width:18},{width:100}]});
  return await writeExcelFile(sheets).toBuffer();
}
