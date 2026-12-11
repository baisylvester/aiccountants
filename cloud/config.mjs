import { readFile,writeFile,chmod,open,stat,unlink } from 'node:fs/promises';
import { createReadStream,createWriteStream } from 'node:fs';
import { randomBytes,createCipheriv,createDecipheriv } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { resolve,dirname } from 'node:path';
import { isIP } from 'node:net';

const cloud=dirname(fileURLToPath(import.meta.url));
const configPath=resolve(cloud,'cloud.env');
const packagePath=resolve(cloud,'../package.json');
const magic=Buffer.from('AICCBK01');
const secretKeys=['POSTGRES_PASSWORD','APP_DB_PASSWORD','MIGRATION_DB_PASSWORD','REDIS_PASSWORD','APP_SETUP_TOKEN','BACKUP_ENCRYPTION_KEY'];
export function parseConfig(text){
  const result={};
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim();if(!line||line.startsWith('#'))continue;
    const match=/^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if(!match)throw new Error('cloud.env must use one KEY=value per line.');
    if(Object.hasOwn(result,match[1]))throw new Error(`Duplicate configuration key: ${match[1]}`);
    // The restricted format avoids dotenv interpolation and shell quoting ambiguity.
    if(/[\s$#'"\\`]/.test(match[2]))throw new Error(`Unsupported whitespace or quoting in ${match[1]}. Use literal values without quotes.`);
    result[match[1]]=match[2];
  }
  return result;
}
export function serializeConfig(config){return '# Private cloud configuration. Do not commit, share, or regenerate for an existing database.\n'+Object.entries(config).map(([k,v])=>`${k}=${v}`).join('\n')+'\n';}
export function domainValid(domain){
  return typeof domain==='string'&&domain.length<=253&&!isIP(domain)&&domain.includes('.')&&domain.split('.').every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))&&!/(?:^|\.)(?:localhost|local|test|invalid|example)$/.test(domain)&&!/^(?:.*\.)?example\.(?:com|net|org)$/.test(domain)&&/\.[a-z]{2,63}$/.test(domain);
}
export function generateConfig({domain,email,mode='demo',release}){
  /** @type {Record<string,string>} */
  const config={DOMAIN:domain?.toLowerCase(),ACME_EMAIL:email,AICC_RELEASE:release,WEB_IMAGE_REF:'',WORKER_IMAGE_REF:'',RUNNER_MODE:mode};
  for(const key of secretKeys)config[key]=randomBytes(32).toString('base64url');
  config.TOKEN_ENCRYPTION_KEY=randomBytes(32).toString('base64');
  Object.assign(config,{ANTHROPIC_API_KEY:'',ANTHROPIC_MODEL:'',AGENT_MAX_BUDGET_USD:'2',AGENT_TIMEOUT_MS:'900000',QBO_ENVIRONMENT:'sandbox',QBO_CLIENT_ID:'',QBO_CLIENT_SECRET:'',GOOGLE_CLIENT_ID:'',GOOGLE_CLIENT_SECRET:'',SLACK_CLIENT_ID:'',SLACK_CLIENT_SECRET:''});
  const errors=validateConfig(config,{requireLiveCredentials:false});if(errors.length)throw new Error(errors.join('\n'));return config;
}
export function validateConfig(config,{requireLiveCredentials=true}={}){
  const errors=[];
  if(!domainValid(config.DOMAIN))errors.push('DOMAIN must be a real public DNS hostname, without a scheme or port.');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.ACME_EMAIL||''))errors.push('ACME_EMAIL must be a certificate contact email.');
  if(!/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/.test(config.AICC_RELEASE||''))errors.push('AICC_RELEASE must be a specific release version.');
  if(!['demo','live'].includes(config.RUNNER_MODE))errors.push('RUNNER_MODE must be demo or live.');
  for(const key of secretKeys)if(!/^[a-zA-Z0-9_-]{40,}$/.test(config[key]||''))errors.push(`${key} must be generated securely; run init for a fresh installation.`);
  if(new Set(secretKeys.map(k=>config[k])).size!==secretKeys.length)errors.push('Generated service passwords and keys must be different.');
  const key=config.TOKEN_ENCRYPTION_KEY||'';
  if(!/^[A-Za-z0-9+/]{43}=$/.test(key)||Buffer.from(key,'base64').length!==32)errors.push('TOKEN_ENCRYPTION_KEY must encode exactly 32 random bytes.');
  if(!['sandbox','production'].includes(config.QBO_ENVIRONMENT))errors.push('QBO_ENVIRONMENT must be sandbox or production.');
  for(const k of ['WEB_IMAGE_REF','WORKER_IMAGE_REF'])if(config[k]&&!/^[a-zA-Z0-9][a-zA-Z0-9_./:@-]+$/.test(config[k]))errors.push(`${k} is not a valid image reference.`);
  if(Number(config.AGENT_MAX_BUDGET_USD)<=0||Number(config.AGENT_MAX_BUDGET_USD)>100||!Number.isFinite(Number(config.AGENT_MAX_BUDGET_USD)))errors.push('AGENT_MAX_BUDGET_USD must be greater than zero and at most 100.');
  if(!/^\d+$/.test(config.AGENT_TIMEOUT_MS||'')||Number(config.AGENT_TIMEOUT_MS)<10000||Number(config.AGENT_TIMEOUT_MS)>3600000)errors.push('AGENT_TIMEOUT_MS must be between 10000 and 3600000.');
  if(requireLiveCredentials&&config.RUNNER_MODE==='live')for(const k of ['ANTHROPIC_API_KEY','QBO_CLIENT_ID','QBO_CLIENT_SECRET'])if(!config[k])errors.push(`${k} is required for a live financial review deployment.`);
  return errors;
}
export function backupKey(config){const encoded=process.env.AICC_BACKUP_KEY||config.BACKUP_ENCRYPTION_KEY;const key=Buffer.from(encoded||'','base64url');if(key.length!==32)throw new Error('A valid backup key is required.');return key;}
export async function sealBackup(input,target,key){
  const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',key,iv);
  const file=await open(target,'wx',0o600);
  try{
    await file.write(Buffer.concat([magic,iv,Buffer.alloc(16)]));
  }finally{await file.close();}
  try{
    await pipeline(input,cipher,createWriteStream(target,{flags:'r+',start:36}));
    const header=await open(target,'r+');
    try{await header.write(cipher.getAuthTag(),0,16,20);await header.sync();}finally{await header.close();}
  }catch(error){await unlink(target).catch(()=>{});throw error;}
}
export async function openBackup(source,target,key){
  const size=(await stat(source)).size;if(size<36)throw new Error('Backup file is truncated.');
  const file=await open(source,'r');const header=Buffer.alloc(36);try{await file.read(header,0,36,0);}finally{await file.close();}
  if(!header.subarray(0,8).equals(magic))throw new Error('Unrecognized backup format.');
  const decipher=createDecipheriv('aes-256-gcm',key,header.subarray(8,20));decipher.setAuthTag(header.subarray(20));
  // Claim the output before cleanup is armed, so EEXIST cannot delete someone else's file.
  const output=await open(target,'wx',0o600);await output.close();
  try{await pipeline(createReadStream(source,{start:36}),decipher,createWriteStream(target,{flags:'r+'}));}
  catch{await unlink(target).catch(()=>{});throw new Error('Backup authentication failed. The key is incorrect or the file was modified.');}
}
export async function probe(config,fetcher=fetch){
  const origin=`https://${config.DOMAIN}`;const get=async path=>{
    const r=await fetcher(origin+path,{signal:AbortSignal.timeout(10000),redirect:'error'});if(!r.ok)throw new Error(`${path} returned HTTP ${r.status}`);return r;
  };
  if((await (await get('/healthz')).text()).trim()!=='ok')throw new Error('Unexpected health response.');
  const ready=await (await get('/api/ready')).json();if(!ready.ready||ready.version!==config.AICC_RELEASE)throw new Error('Web/worker readiness or release does not match this deployment.');
  const bootstrap=await (await get('/api/bootstrap')).json();if(bootstrap.version!==config.AICC_RELEASE||bootstrap.mode!==config.RUNNER_MODE)throw new Error('The served release or execution mode is incorrect.');
  for(const path of ['/','/signup','/login'])await get(path);
  return origin;
}
async function load(){return parseConfig(await readFile(configPath,'utf8'));}
async function main(){
  const [command,...args]=process.argv.slice(2);
  if(command==='init'){
    const options={};for(let i=0;i<args.length;i+=2){if(!['--domain','--email','--mode'].includes(args[i])||!args[i+1])throw new Error('Use init --domain DOMAIN --email EMAIL [--mode demo|live].');options[args[i].slice(2)]=args[i+1];}
    const release=JSON.parse(await readFile(packagePath,'utf8')).version;
    const config=generateConfig({...options,release});await writeFile(configPath,serializeConfig(config),{flag:'wx',mode:0o600});
    console.log(`Created cloud/cloud.env for https://${config.DOMAIN} (${config.RUNNER_MODE}). Secrets were not printed. Store BACKUP_ENCRYPTION_KEY separately before deployment.`);return;
  }
  const config=await load();
  if(command==='value'){
    if(!['DOMAIN','AICC_RELEASE','APP_SETUP_TOKEN'].includes(args[0]))throw new Error('This value is not exposed by the command.');console.log(config[args[0]]);return;
  }
  if(command==='release'){
    const release=JSON.parse(await readFile(packagePath,'utf8')).version;config.AICC_RELEASE=release;
    if(args[0]==='--local'){config.WEB_IMAGE_REF='';config.WORKER_IMAGE_REF='';}
    await writeFile(configPath,serializeConfig(config),{mode:0o600});console.log(`Selected source release ${release}.`);return;
  }
  if(command==='seal'){await sealBackup(process.stdin,resolve(cloud,args[0]),backupKey(config));return;}
  if(command==='open'){await openBackup(resolve(cloud,args[0]),resolve(cloud,args[1]),backupKey(config));return;}
  const errors=validateConfig(config);if(errors.length)throw new Error(errors.join('\n'));
  await chmod(configPath,0o600);
  if(command==='check'){console.log(`Configuration valid: https://${config.DOMAIN}; release ${config.AICC_RELEASE}; mode ${config.RUNNER_MODE}.`);return;}
  if(command==='probe'){
    let reason='';for(let i=0;i<36;i++){try{console.log(`Passed: HTTPS, matching web/worker release, readiness, sign-in and signup at ${await probe(config)}.`);return;}catch(error){reason=error.message;await new Promise(r=>setTimeout(r,5000));}}
    throw new Error(`Public verification failed: ${reason}. Check DNS, ports 80/443, certificate issuance and service logs.`);
  }
  throw new Error('Unknown cloud configuration command.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.code==='EEXIST'?'Configuration or output already exists; refusing to overwrite it.':error.message);process.exitCode=1;});
