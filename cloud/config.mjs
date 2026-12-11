import { readFile,writeFile,chmod,open,stat,unlink,access } from 'node:fs/promises';
import { createReadStream,createWriteStream } from 'node:fs';
import { randomBytes,createCipheriv,createDecipheriv,generateKeyPairSync,createPublicKey,createPrivateKey,diffieHellman,hkdfSync } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { resolve,dirname } from 'node:path';
import { isIP } from 'node:net';

const cloud=dirname(fileURLToPath(import.meta.url));
const configPath=resolve(cloud,'cloud.env');
const packagePath=resolve(cloud,'../package.json');
// Private files that init writes for the operator to move off the VM. They are never read by deploys.
const privateKeyPath=resolve(cloud,'backup-private-key.pem');
const legacyKeyPath=resolve(cloud,'backup-legacy-key.txt');
const legacyMagic=Buffer.from('AICCBK01');
const magic=Buffer.from('AICCBK02');
const secretKeys=['POSTGRES_PASSWORD','APP_DB_PASSWORD','MIGRATION_DB_PASSWORD','REDIS_PASSWORD','APP_SETUP_TOKEN'];
export const edges=['caddy','cloudflare-tunnel'];
// Values an operator may enter with set-secret (typed at a hidden prompt, never as an argument).
export const settableSecrets=['CLOUDFLARE_TUNNEL_TOKEN','ANTHROPIC_API_KEY','QBO_CLIENT_SECRET','GOOGLE_CLIENT_SECRET','SLACK_CLIENT_SECRET'];
const edgeOf=config=>config.EDGE||'caddy';
const tunnelTokenValid=token=>{
  // A remotely managed tunnel token is base64 JSON holding the account tag, tunnel id and secret.
  try{const v=JSON.parse(Buffer.from(token,'base64').toString('utf8'));return /^[0-9a-f]{32}$/i.test(v.a)&&/^[0-9a-f-]{36}$/i.test(v.t)&&typeof v.s==='string'&&v.s.length>=32;}catch{return false;}
};
const tokenKeyValid=key=>/^[A-Za-z0-9+/]{43}=$/.test(key)&&Buffer.from(key,'base64').length===32;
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
/** Backups are sealed to an X25519 public key. The VM keeps only the public half. */
export function generateBackupKeyPair(){
  const {publicKey,privateKey}=generateKeyPairSync('x25519');
  return {publicKey:publicKey.export({format:'jwk'}).x,privateKeyPem:privateKey.export({format:'pem',type:'pkcs8'})};
}
export function generateConfig({domain,email='',mode='demo',edge='caddy',release,backupPublicKey=generateBackupKeyPair().publicKey}){
  /** @type {Record<string,string>} */
  const config={DOMAIN:domain?.toLowerCase(),EDGE:edge,ACME_EMAIL:email,CLOUDFLARE_TUNNEL_TOKEN:'',AICC_RELEASE:release,WEB_IMAGE_REF:'',WORKER_IMAGE_REF:'',RUNNER_MODE:mode};
  for(const key of secretKeys)config[key]=randomBytes(32).toString('base64url');
  config.TOKEN_ENCRYPTION_KEY=randomBytes(32).toString('base64');
  config.TOKEN_ENCRYPTION_PREVIOUS_KEYS='';
  config.BACKUP_PUBLIC_KEY=backupPublicKey;
  Object.assign(config,{ANTHROPIC_API_KEY:'',ANTHROPIC_MODEL:'',AGENT_MAX_BUDGET_USD:'2',AGENT_TIMEOUT_MS:'900000',QBO_ENVIRONMENT:'sandbox',QBO_CLIENT_ID:'',QBO_CLIENT_SECRET:'',GOOGLE_CLIENT_ID:'',GOOGLE_CLIENT_SECRET:'',SLACK_CLIENT_ID:'',SLACK_CLIENT_SECRET:''});
  const errors=validateConfig(config,{requireLiveCredentials:false});if(errors.length)throw new Error(errors.join('\n'));return config;
}
export function validateConfig(config,{requireLiveCredentials=true}={}){
  const errors=[];
  if(!domainValid(config.DOMAIN))errors.push('DOMAIN must be a real public DNS hostname, without a scheme or port.');
  const edge=edgeOf(config);
  if(!edges.includes(edge))errors.push('EDGE must be caddy or cloudflare-tunnel.');
  if((edge==='caddy'||config.ACME_EMAIL)&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.ACME_EMAIL||''))errors.push('ACME_EMAIL must be a certificate contact email.');
  if(edge==='cloudflare-tunnel'&&config.CLOUDFLARE_TUNNEL_TOKEN&&!tunnelTokenValid(config.CLOUDFLARE_TUNNEL_TOKEN))errors.push('CLOUDFLARE_TUNNEL_TOKEN is not a Cloudflare tunnel token. Copy it again from the tunnel\'s install command.');
  if(requireLiveCredentials&&edge==='cloudflare-tunnel'&&!config.CLOUDFLARE_TUNNEL_TOKEN)errors.push('CLOUDFLARE_TUNNEL_TOKEN is missing. Run: bash cloud/launch.sh set-secret CLOUDFLARE_TUNNEL_TOKEN');
  if(!/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/.test(config.AICC_RELEASE||''))errors.push('AICC_RELEASE must be a specific release version.');
  if(!['demo','live'].includes(config.RUNNER_MODE))errors.push('RUNNER_MODE must be demo or live.');
  for(const key of secretKeys)if(!/^[a-zA-Z0-9_-]{40,}$/.test(config[key]||''))errors.push(`${key} must be generated securely; run init for a fresh installation.`);
  if(new Set(secretKeys.map(k=>config[k])).size!==secretKeys.length)errors.push('Generated service passwords and keys must be different.');
  const key=config.TOKEN_ENCRYPTION_KEY||'';
  if(!tokenKeyValid(key))errors.push('TOKEN_ENCRYPTION_KEY must encode exactly 32 random bytes.');
  const previous=(config.TOKEN_ENCRYPTION_PREVIOUS_KEYS||'').split(',').filter(Boolean);
  if(previous.some(k=>!tokenKeyValid(k)))errors.push('TOKEN_ENCRYPTION_PREVIOUS_KEYS must be comma-separated keys of exactly 32 bytes.');
  if(previous.includes(key)||new Set(previous).size!==previous.length)errors.push('TOKEN_ENCRYPTION_PREVIOUS_KEYS must not repeat a key or include the current key.');
  if(config.BACKUP_ENCRYPTION_KEY!==undefined)errors.push('This configuration stores its backup key on the VM. Run: bash cloud/launch.sh migrate-backup-key');
  else if(!/^[A-Za-z0-9_-]{43}$/.test(config.BACKUP_PUBLIC_KEY||'')||Buffer.from(config.BACKUP_PUBLIC_KEY,'base64url').length!==32)errors.push('BACKUP_PUBLIC_KEY must be an X25519 public key; run init for a fresh installation.');
  if(!['sandbox','production'].includes(config.QBO_ENVIRONMENT))errors.push('QBO_ENVIRONMENT must be sandbox or production.');
  for(const k of ['WEB_IMAGE_REF','WORKER_IMAGE_REF'])if(config[k]&&!/^[a-zA-Z0-9][a-zA-Z0-9_./:@-]+$/.test(config[k]))errors.push(`${k} is not a valid image reference.`);
  if(Number(config.AGENT_MAX_BUDGET_USD)<=0||Number(config.AGENT_MAX_BUDGET_USD)>100||!Number.isFinite(Number(config.AGENT_MAX_BUDGET_USD)))errors.push('AGENT_MAX_BUDGET_USD must be greater than zero and at most 100.');
  if(!/^\d+$/.test(config.AGENT_TIMEOUT_MS||'')||Number(config.AGENT_TIMEOUT_MS)<10000||Number(config.AGENT_TIMEOUT_MS)>3600000)errors.push('AGENT_TIMEOUT_MS must be between 10000 and 3600000.');
  if(requireLiveCredentials&&config.RUNNER_MODE==='live')for(const k of ['ANTHROPIC_API_KEY','QBO_CLIENT_ID','QBO_CLIENT_SECRET'])if(!config[k])errors.push(`${k} is required for a live financial review deployment.`);
  return errors;
}
// Format AICCBK02: magic(8) | ephemeral X25519 public key(32) | iv(12) | tag(16) | AES-256-GCM ciphertext.
// The file key comes from ECDH(ephemeral, recipient) through HKDF, so sealing needs only the public key.
const headerSize=68;
const x25519Public=x=>createPublicKey({key:{kty:'OKP',crv:'X25519',x},format:'jwk'});
function fileKey(shared,ephemeral,recipient){return Buffer.from(hkdfSync('sha256',shared,Buffer.concat([ephemeral,recipient]),'aicc-backup-v2',32));}
export async function sealBackup(input,target,publicKey){
  const recipient=Buffer.from(publicKey||'','base64url');if(recipient.length!==32)throw new Error('A valid BACKUP_PUBLIC_KEY is required.');
  const pair=generateKeyPairSync('x25519');const ephemeral=Buffer.from(pair.publicKey.export({format:'jwk'}).x,'base64url');
  const key=fileKey(diffieHellman({privateKey:pair.privateKey,publicKey:x25519Public(publicKey)}),ephemeral,recipient);
  const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.concat([magic,ephemeral,iv]));
  const file=await open(target,'wx',0o600);
  try{
    await file.write(Buffer.concat([magic,ephemeral,iv,Buffer.alloc(16)]));
  }finally{await file.close();}
  try{
    await pipeline(input,cipher,createWriteStream(target,{flags:'r+',start:headerSize}));
    const header=await open(target,'r+');
    try{await header.write(cipher.getAuthTag(),0,16,52);await header.sync();}finally{await header.close();}
  }catch(error){await unlink(target).catch(()=>{});throw error;}
}
/** Returns the backup format version of a file: 1 (legacy symmetric key) or 2 (private key). */
export async function backupVersion(source){
  const file=await open(source,'r');const head=Buffer.alloc(8);try{await file.read(head,0,8,0);}finally{await file.close();}
  if(head.equals(magic))return 2;if(head.equals(legacyMagic))return 1;throw new Error('Unrecognized backup format.');
}
/** Opens a backup with the private key PEM (format 2) or, for legacy backups, the old 32-byte key. */
export async function openBackup(source,target,{privateKeyPem,legacyKey}={}){
  const version=await backupVersion(source);const size=(await stat(source)).size;
  const length=version===2?headerSize:36;if(size<length)throw new Error('Backup file is truncated.');
  const file=await open(source,'r');const header=Buffer.alloc(length);try{await file.read(header,0,length,0);}finally{await file.close();}
  let decipher;
  if(version===2){
    if(!privateKeyPem)throw new Error('This backup needs the backup private key on standard input.');
    let privateKey;try{privateKey=createPrivateKey(privateKeyPem);}catch{throw new Error('The backup private key is not a valid PEM key.');}
    if(privateKey.asymmetricKeyType!=='x25519')throw new Error('The backup private key must be an X25519 key.');
    const ephemeral=header.subarray(8,40);const recipient=Buffer.from(createPublicKey(privateKey).export({format:'jwk'}).x,'base64url');
    const key=fileKey(diffieHellman({privateKey,publicKey:x25519Public(ephemeral.toString('base64url'))}),ephemeral,recipient);
    decipher=createDecipheriv('aes-256-gcm',key,header.subarray(40,52));decipher.setAAD(header.subarray(0,52));decipher.setAuthTag(header.subarray(52,68));
  }else{
    const key=Buffer.from(legacyKey||'','base64url');if(key.length!==32)throw new Error('This is a legacy backup. Set AICC_BACKUP_KEY to its original BACKUP_ENCRYPTION_KEY.');
    decipher=createDecipheriv('aes-256-gcm',key,header.subarray(8,20));decipher.setAuthTag(header.subarray(20,36));
  }
  // Claim the output before cleanup is armed, so EEXIST cannot delete someone else's file.
  const output=await open(target,'wx',0o600);await output.close();
  try{await pipeline(createReadStream(source,{start:length}),decipher,createWriteStream(target,{flags:'r+'}));}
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
/** Moves the current token key to the decrypt-only list and generates a new current key. */
export function rotateTokenKey(config){
  const previous=(config.TOKEN_ENCRYPTION_PREVIOUS_KEYS||'').split(',').filter(Boolean);
  return {...config,TOKEN_ENCRYPTION_KEY:randomBytes(32).toString('base64'),TOKEN_ENCRYPTION_PREVIOUS_KEYS:[config.TOKEN_ENCRYPTION_KEY,...previous].join(',')};
}
const exists=path=>access(path).then(()=>true,()=>false);
const moveOffVm='Copy each key file to your password manager or another machine now, then delete it from this VM (shred -u).';
async function readStdin(){if(process.stdin.isTTY)return '';const chunks=[];for await(const chunk of process.stdin)chunks.push(chunk);return Buffer.concat(chunks).toString('utf8');}
async function load(){return parseConfig(await readFile(configPath,'utf8'));}
async function main(){
  const [command,...args]=process.argv.slice(2);
  if(command==='init'){
    const options={};for(let i=0;i<args.length;i+=2){if(!['--domain','--email','--mode','--edge'].includes(args[i])||!args[i+1])throw new Error('Use init --domain DOMAIN (--email EMAIL | --edge cloudflare-tunnel) [--mode demo|live].');options[args[i].slice(2)]=args[i+1];}
    const release=JSON.parse(await readFile(packagePath,'utf8')).version;
    if(await exists(privateKeyPath))throw new Error('cloud/backup-private-key.pem already exists; refusing to overwrite it.');
    const pair=generateBackupKeyPair();
    const config=generateConfig({...options,release,backupPublicKey:pair.publicKey});await writeFile(configPath,serializeConfig(config),{flag:'wx',mode:0o600});
    await writeFile(privateKeyPath,pair.privateKeyPem,{flag:'wx',mode:0o600});
    console.log(`Created cloud/cloud.env for https://${config.DOMAIN} (${config.RUNNER_MODE}, ${config.EDGE}). Secrets were not printed.`);
    if(config.EDGE==='cloudflare-tunnel')console.log('Next: bash cloud/launch.sh set-secret CLOUDFLARE_TUNNEL_TOKEN');
    console.log(`Created cloud/backup-private-key.pem: the only key that can open backups. ${moveOffVm}`);return;
  }
  const config=await load();
  if(command==='set-secret'){
    const name=args[0];if(!settableSecrets.includes(name))throw new Error(`set-secret accepts: ${settableSecrets.join(', ')}.`);
    const value=(await readStdin()).trim();if(!value)throw new Error('No value was entered; nothing changed.');
    if(/[\s$#'"\\`]/.test(value))throw new Error('The value contains whitespace or quoting characters; nothing changed.');
    if(name==='CLOUDFLARE_TUNNEL_TOKEN'&&!tunnelTokenValid(value))throw new Error('That is not a Cloudflare tunnel token; nothing changed.');
    await writeFile(configPath,serializeConfig({...config,[name]:value}),{mode:0o600});console.log(`Saved ${name} in cloud/cloud.env. The value was not printed.`);return;
  }
  if(command==='value'){
    if(!['DOMAIN','EDGE','AICC_RELEASE','APP_SETUP_TOKEN'].includes(args[0]))throw new Error('This value is not exposed by the command.');console.log(config[args[0]]);return;
  }
  if(command==='release'){
    const release=JSON.parse(await readFile(packagePath,'utf8')).version;config.AICC_RELEASE=release;
    if(args[0]==='--local'){config.WEB_IMAGE_REF='';config.WORKER_IMAGE_REF='';}
    await writeFile(configPath,serializeConfig(config),{mode:0o600});console.log(`Selected source release ${release}.`);return;
  }
  if(command==='open'){
    // The private key arrives on standard input, so it is never written into the project folder.
    const source=resolve(cloud,args[0]);const version=await backupVersion(source);
    await openBackup(source,resolve(cloud,args[1]),version===2?{privateKeyPem:await readStdin()}:{legacyKey:process.env.AICC_BACKUP_KEY});return;
  }
  if(command==='migrate-backup-key'){
    if(config.BACKUP_ENCRYPTION_KEY===undefined)throw new Error('This configuration already uses a backup public key.');
    if(await exists(privateKeyPath)||await exists(legacyKeyPath))throw new Error('A backup key file already exists in cloud/; move it off the VM first.');
    const pair=generateBackupKeyPair();
    await writeFile(legacyKeyPath,`${config.BACKUP_ENCRYPTION_KEY}\n`,{flag:'wx',mode:0o600});
    await writeFile(privateKeyPath,pair.privateKeyPem,{flag:'wx',mode:0o600});
    const {BACKUP_ENCRYPTION_KEY:_legacy,...rest}=config;
    await writeFile(configPath,serializeConfig({...rest,BACKUP_PUBLIC_KEY:pair.publicKey}),{mode:0o600});
    console.log('New backups are sealed to a public key; cloud.env no longer holds a backup secret.');
    console.log(`Created cloud/backup-private-key.pem (opens new backups) and cloud/backup-legacy-key.txt (opens older backups). ${moveOffVm}`);return;
  }
  const errors=validateConfig(config);if(errors.length)throw new Error(errors.join('\n'));
  await chmod(configPath,0o600);
  if(command==='seal'){await sealBackup(process.stdin,resolve(cloud,args[0]),config.BACKUP_PUBLIC_KEY);return;}
  if(command==='rotate-token-key'){
    const next=rotateTokenKey(config);const nextErrors=validateConfig(next);if(nextErrors.length)throw new Error(nextErrors.join('\n'));
    await writeFile(configPath,serializeConfig(next),{mode:0o600});console.log('Generated a new token key; the previous key is kept for decryption only.');return;
  }
  if(command==='retire-token-keys'){
    await writeFile(configPath,serializeConfig({...config,TOKEN_ENCRYPTION_PREVIOUS_KEYS:''}),{mode:0o600});console.log('Removed previous token keys from cloud.env. Older backups still contain them.');return;
  }
  if(command==='check'){
    for(const file of [privateKeyPath,legacyKeyPath])if(await exists(file))console.error(`Warning: cloud/${file.split(/[\\/]/).pop()} is still on this VM. ${moveOffVm}`);
    console.log(`Configuration valid: https://${config.DOMAIN} via ${edgeOf(config)}; release ${config.AICC_RELEASE}; mode ${config.RUNNER_MODE}.`);return;
  }
  if(command==='probe'){
    let reason='';for(let i=0;i<36;i++){try{console.log(`Passed: HTTPS, matching web/worker release, readiness, sign-in and signup at ${await probe(config)}.`);return;}catch(error){reason=error.message;await new Promise(r=>setTimeout(r,5000));}}
    throw new Error(`Public verification failed: ${reason}. ${edgeOf(config)==='cloudflare-tunnel'?'Check the tunnel\'s public hostname (service http://proxy:80), cloudflared logs and service logs.':'Check DNS, ports 80/443, certificate issuance and service logs.'}`);
  }
  throw new Error('Unknown cloud configuration command.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.code==='EEXIST'?'Configuration or output already exists; refusing to overwrite it.':error.message);process.exitCode=1;});
