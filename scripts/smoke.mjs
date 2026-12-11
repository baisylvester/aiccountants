import assert from 'node:assert/strict';
import { randomUUID,randomBytes } from 'node:crypto';
if(process.env.AICC_E2E_DISPOSABLE!=='1'||process.env.RUNNER_MODE!=='demo')throw new Error('This test creates a test owner. Use a fresh disposable demo stack with AICC_E2E_DISPOSABLE=1.');
const origin=process.env.APP_URL||'http://localhost:8100';let cookie='';
const cookieName=process.env.SESSION_COOKIE_NAME||'aicc_session';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function request(path,method='GET',value,headers={}){
  const response=await fetch(`${origin}${path}`,{method,headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...(method==='GET'?{}:{Origin:origin}),...headers},body:value===undefined?undefined:JSON.stringify(value)});
  const session=response.headers.getSetCookie().find(x=>x.startsWith(cookieName+'='));if(session)cookie=session.split(';')[0];
  return{response,body:await response.json()};
}
for(let attempt=0;attempt<90;attempt++){try{if((await fetch(`${origin}/api/ready`)).ok)break;}catch{}if(attempt===89)throw new Error('Stack never became ready.');await pause(1000);}
assert.equal((await fetch(`${origin}/healthz`)).status,200);
assert.equal((await fetch(`${origin}/signup`)).status,200);
assert.equal((await fetch(`${origin}/login`)).status,200);
const initial=await request('/api/bootstrap');assert.equal(initial.body.setupRequired,true,'Refusing to modify a stack which already has an owner.');
assert.equal((await request('/api/runs','POST',{})).response.status,401);
assert.equal((await request('/api/auth','POST',{}, {Origin:'https://attacker.invalid'})).response.status,403);
const password=process.env.AICC_E2E_PASSWORD||randomBytes(24).toString('base64url');const email='ci-owner@example.invalid';
assert.equal((await request('/api/auth','POST',{action:'setup',email,password,company:'Disposable demo workspace',token:process.env.APP_SETUP_TOKEN})).response.status,200);
const entity=await request('/api/entities','POST',{name:'Synthetic company',ledger_name:'Synthetic company',realm_id:'',currency:'USD',archive_folder:'',variance_threshold:5});assert.equal(entity.response.status,200);
assert.equal((await request('/api/settings','POST',{auto_audit:true,notify_slack:false,slack_channel:''})).response.status,200);
const input={agentId:'connie',entityId:entity.body.entity.id,month:11,year:2026,compare:'prior-year',requestKey:randomUUID()};
const created=await request('/api/runs','POST',input);assert.equal(created.response.status,201,JSON.stringify(created.body));
assert.equal((await request('/api/runs','POST',input)).body.id,created.body.id);
async function completed(id){for(let n=0;n<60;n++){const result=await request(`/api/runs/${id}`);assert.equal(result.response.status,200);if(result.body.run.status==='completed')return result.body;if(['failed','cancelled'].includes(result.body.run.status))throw new Error(`Unexpected status: ${result.body.run.status}`);await pause(1000);}throw new Error('Run did not complete.');}
const report=await completed(created.body.id);assert.equal(report.run.report.mode,'demo');assert.equal(report.run.report.tables[0].rows[0].current,112000);assert.ok(report.events.length>=2);
const verification=await request(`/api/runs/${created.body.id}/verify`,'POST',{});assert.equal(verification.response.status,201);assert.equal((await completed(verification.body.id)).run.report.audit.matched,true);
const exportResponse=await fetch(`${origin}/api/runs/${created.body.id}/export`,{headers:{Cookie:cookie}});assert.equal(exportResponse.status,200);assert.equal(Buffer.from(await exportResponse.arrayBuffer()).subarray(0,2).toString(),'PK');
const ids=['cleo','vera','annie','billie','mabel','chuck','finn','audrey','cassie'];
for(const agentId of ids){
  const extras=agentId==='annie'?{debitAccount:'Demo expense',creditAccount:'Demo accrual',entryAmount:'1000.01',entryReason:'Synthetic test proposal with user-supplied evidence.'}:agentId==='billie'?{customerName:'Demo customer',invoiceDescription:'Demo service',invoiceAmount:'1200.50',contractText:'Synthetic agreement for a demo service at USD 1,200.50 per month. This is not a real signed contract.'}:{};
  const started=await request('/api/runs','POST',{...input,agentId,requestKey:randomUUID(),...extras});assert.equal(started.response.status,201,JSON.stringify(started.body));
  const result=await completed(started.body.id);assert.equal(result.run.report.agentId,agentId);assert.ok(result.run.report.sections.length>1);
  if(['annie','billie','finn'].includes(agentId)){assert.ok(result.run.report.grids.length>0);const output=await fetch(`${origin}/api/runs/${started.body.id}/export`,{headers:{Cookie:cookie}});assert.equal(output.status,200);assert.equal(Buffer.from(await output.arrayBuffer()).subarray(0,2).toString(),'PK');}
  if(agentId==='billie'){const checked=await request(`/api/runs/${started.body.id}/verify`,'POST',{});assert.equal(checked.response.status,201);assert.equal((await completed(checked.body.id)).run.report.audit.matched,true);}
}
const originalCookie=cookie;
assert.equal((await request('/api/auth','POST',{action:'register',email:'second-owner@example.invalid',password,company:'Second private workspace',token:'incorrect-setup-token-12345'})).response.status,403);
assert.equal((await request('/api/auth','POST',{action:'register',email:'second-owner@example.invalid',password,company:'Second private workspace',token:process.env.APP_SETUP_TOKEN})).response.status,200);
const second=await request('/api/bootstrap');assert.equal(second.body.user.email,'second-owner@example.invalid');assert.equal(second.body.runs.length,0);assert.ok(second.body.entities.every(item=>item.id!==entity.body.entity.id));
assert.equal((await request(`/api/runs/${created.body.id}`)).response.status,404);
assert.equal((await request('/api/auth','POST',{action:'register',email:'second-owner@example.invalid',password,company:'Duplicate workspace',token:process.env.APP_SETUP_TOKEN})).response.status,409);
cookie=originalCookie;assert.equal((await request('/api/bootstrap')).body.user.email,email);
assert.equal((await request('/api/auth','POST',{action:'logout'})).response.status,200);assert.equal((await request(`/api/runs/${created.body.id}`)).response.status,401);
assert.equal((await request('/api/auth','POST',{action:'login',email,password})).response.status,200);
assert.equal((await request('/api/bootstrap')).body.user.email,email);
console.log('Passed: persistent signup after first owner, duplicate/token guards, private workspaces, all 10 team workflows, durable queue, source verification, role-specific Excel exports, and sign-in/sign-out.');
