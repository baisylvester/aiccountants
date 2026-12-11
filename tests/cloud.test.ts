import { describe,it,expect } from 'vitest';
import { mkdtemp,readFile,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { randomBytes,createCipheriv } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { parseConfig,serializeConfig,generateConfig,validateConfig,domainValid,sealBackup,openBackup,probe,generateBackupKeyPair,backupVersion,rotateTokenKey } from '../cloud/config.mjs';
import { guardAuthRequest } from '../server/auth-rate';
import { appVersion,workerHeartbeatName } from '../server/config';
const fresh=()=>generateConfig({domain:'accounts.acme-demo.org',email:'ops@acme-demo.org',release:appVersion});

describe('cloud launch boundaries',()=>{
  it('creates independent secrets and round-trips the private configuration',()=>{
    const a=fresh(),b=fresh();expect(validateConfig(a)).toEqual([]);expect(parseConfig(serializeConfig(a))).toEqual(a);expect(a.POSTGRES_PASSWORD).not.toBe(a.APP_DB_PASSWORD);expect(a.TOKEN_ENCRYPTION_KEY).not.toBe(b.TOKEN_ENCRYPTION_KEY);
  });
  it('rejects public HTTP placeholders, malformed domains, and live mode without credentials',()=>{
    for(const domain of ['localhost','127.0.0.1','https://accounts.acme-demo.org','example.com','foo.invalid','foo:8100','a..org'])expect(domainValid(domain)).toBe(false);
    expect(validateConfig({...fresh(),RUNNER_MODE:'live'}).join(' ')).toContain('ANTHROPIC_API_KEY');
    expect(validateConfig({...fresh(),APP_DB_PASSWORD:'password'}).join(' ')).toContain('APP_DB_PASSWORD');
    expect(()=>parseConfig('DOMAIN=ok.org\nDOMAIN=other.org')).toThrow('Duplicate');
    expect(()=>parseConfig('DOMAIN=$(command)')).toThrow('Unsupported');
  });
  it('supports a Cloudflare Tunnel edge without a certificate email and requires its token to launch',()=>{
    const tunnel=generateConfig({domain:'accounts.acme-demo.org',edge:'cloudflare-tunnel',release:appVersion});
    expect(tunnel.EDGE).toBe('cloudflare-tunnel');expect(tunnel.ACME_EMAIL).toBe('');expect(validateConfig(tunnel,{requireLiveCredentials:false})).toEqual([]);
    expect(validateConfig(tunnel).join(' ')).toContain('set-secret CLOUDFLARE_TUNNEL_TOKEN');
    const token=Buffer.from(JSON.stringify({a:'0'.repeat(32),t:'00000000-0000-4000-8000-000000000000',s:randomBytes(32).toString('base64')})).toString('base64');
    expect(validateConfig({...tunnel,CLOUDFLARE_TUNNEL_TOKEN:token})).toEqual([]);
    expect(validateConfig({...tunnel,CLOUDFLARE_TUNNEL_TOKEN:'not-a-token'}).join(' ')).toContain('not a Cloudflare tunnel token');
    expect(validateConfig({...fresh(),ACME_EMAIL:''}).join(' ')).toContain('ACME_EMAIL');
    expect(validateConfig({...fresh(),EDGE:'nginx'}).join(' ')).toContain('EDGE');
    const {EDGE:_e,...legacy}=fresh();expect(validateConfig(legacy)).toEqual([]);
  });
  it('seals backups to a public key and refuses a wrong key or modified file',async()=>{
    const dir=await mkdtemp(path.join(tmpdir(),'aicc-backup-'));const pair=generateBackupKeyPair();const key={privateKeyPem:pair.privateKeyPem};const data=Buffer.from('private synthetic database and configuration');
    try{
      const config=fresh();expect(config.BACKUP_PUBLIC_KEY).toMatch(/^[A-Za-z0-9_-]{43}$/);expect(Object.values(config).join('\n')).not.toContain('PRIVATE KEY');
      const sealed=path.join(dir,'backup.aiccbackup');await sealBackup(Readable.from(data),sealed,pair.publicKey);
      expect((await readFile(sealed)).includes(data)).toBe(false);expect(await backupVersion(sealed)).toBe(2);
      const opened=path.join(dir,'opened.tar');await openBackup(sealed,opened,key);expect(await readFile(opened)).toEqual(data);
      await expect(openBackup(sealed,opened,key)).rejects.toMatchObject({code:'EEXIST'});expect(await readFile(opened)).toEqual(data);
      await expect(openBackup(sealed,path.join(dir,'nokey.tar'),{})).rejects.toThrow('private key');
      const wrong=path.join(dir,'wrong.tar');await expect(openBackup(sealed,wrong,{privateKeyPem:generateBackupKeyPair().privateKeyPem})).rejects.toThrow('authentication failed');await expect(readFile(wrong)).rejects.toThrow();
      for(const offset of [-1,10,45]){
        const bytes=await readFile(sealed);bytes[offset<0?bytes.length+offset:offset]^=1;const modified=path.join(dir,`modified${offset}.aiccbackup`);await writeFile(modified,bytes);
        await expect(openBackup(modified,path.join(dir,`modified${offset}.tar`),key)).rejects.toThrow();
      }
    }finally{await rm(dir,{recursive:true,force:true});}
  });
  it('still opens legacy symmetric backups with their original key',async()=>{
    const dir=await mkdtemp(path.join(tmpdir(),'aicc-backup-'));const legacyKey=randomBytes(32);const data=Buffer.from('legacy synthetic backup');
    try{
      const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',legacyKey,iv);const body=Buffer.concat([cipher.update(data),cipher.final()]);
      const sealed=path.join(dir,'legacy.aiccbackup');await writeFile(sealed,Buffer.concat([Buffer.from('AICCBK01'),iv,cipher.getAuthTag(),body]));
      expect(await backupVersion(sealed)).toBe(1);
      await expect(openBackup(sealed,path.join(dir,'none.tar'),{})).rejects.toThrow('AICC_BACKUP_KEY');
      const opened=path.join(dir,'opened.tar');await openBackup(sealed,opened,{legacyKey:legacyKey.toString('base64url')});expect(await readFile(opened)).toEqual(data);
    }finally{await rm(dir,{recursive:true,force:true});}
  });
  it('rotates the token key and requires migration of a VM-stored backup key',()=>{
    const config=fresh();const rotated=rotateTokenKey(config);
    expect(rotated.TOKEN_ENCRYPTION_KEY).not.toBe(config.TOKEN_ENCRYPTION_KEY);expect(rotated.TOKEN_ENCRYPTION_PREVIOUS_KEYS).toBe(config.TOKEN_ENCRYPTION_KEY);expect(validateConfig(rotated)).toEqual([]);
    expect(rotateTokenKey(rotated).TOKEN_ENCRYPTION_PREVIOUS_KEYS.split(',')).toHaveLength(2);
    expect(validateConfig({...config,TOKEN_ENCRYPTION_PREVIOUS_KEYS:config.TOKEN_ENCRYPTION_KEY}).join(' ')).toContain('PREVIOUS');
    expect(validateConfig({...config,TOKEN_ENCRYPTION_PREVIOUS_KEYS:'short'}).join(' ')).toContain('PREVIOUS');
    const {BACKUP_PUBLIC_KEY:_,...legacy}=config;expect(validateConfig({...legacy,BACKUP_ENCRYPTION_KEY:randomBytes(32).toString('base64url')}).join(' ')).toContain('migrate-backup-key');
  });
  it('refuses a healthy HTTP endpoint serving the wrong release or mode',async()=>{
    const config=fresh();const fetcher:typeof fetch=async(input)=>{const url=String(input);return new Response(url.endsWith('/healthz')?'ok':JSON.stringify(url.endsWith('/api/ready')?{ready:true,version:'0.0.0'}:{version:appVersion,mode:'demo'}));};
    await expect(probe(config,fetcher)).rejects.toThrow('release');
    const matching:typeof fetch=async(input)=>{const url=String(input);return new Response(url.endsWith('/healthz')?'ok':JSON.stringify(url.endsWith('/api/ready')?{ready:true,version:appVersion}:{version:appVersion,mode:'demo'}));};
    await expect(probe(config,matching)).resolves.toBe('https://accounts.acme-demo.org');
    expect(workerHeartbeatName()).toBe(`worker:${appVersion}`);
    expect(JSON.parse(await readFile('package.json','utf8')).version).toBe(appVersion);
  });
  it('limits authentication by a proxy-supplied address without storing the address',async()=>{
    const pg=new PGlite();await pg.exec('CREATE TABLE login_attempts(key text PRIMARY KEY,attempts integer NOT NULL,reset_at timestamptz NOT NULL)');
    const database={async query<T>(sql:string,values?:unknown[]){const result=await pg.query(sql,values);return{rows:result.rows as T[]};}};
    const request=new Request('https://accounts.acme-demo.org/api/auth',{headers:{'x-aicc-client-ip':'192.0.2.15'}});
    try{
      for(let i=0;i<10;i++)await guardAuthRequest(database,request,'register',true);
      await expect(guardAuthRequest(database,request,'register',true)).rejects.toMatchObject({status:429});
      expect(JSON.stringify((await pg.query('SELECT key FROM login_attempts')).rows)).not.toContain('192.0.2.15');
      await pg.exec("UPDATE login_attempts SET reset_at=now()-interval '1 minute'");await expect(guardAuthRequest(database,request,'register',true)).resolves.toBeUndefined();
      await expect(guardAuthRequest(database,new Request(request.url),'login',true)).rejects.toMatchObject({status:503});
      await expect(guardAuthRequest(database,new Request(request.url),'logout',true)).resolves.toBeUndefined();
    }finally{await pg.close();}
  });
  it('migrates as a separate role and grants data access without runtime DDL privileges',async()=>{
    const pg=new PGlite();
    try{
      const script=await readFile('cloud/postgres-init.sh','utf8');
      const sql=script.split("<<'SQL'\n")[1].split('\nSQL')[0].replaceAll(":'migration_password'","'disposable-migration-password'").replaceAll(":'app_password'","'disposable-runtime-password'").replaceAll('DATABASE aiccountants','DATABASE postgres');
      await pg.exec(sql);await pg.exec('SET ROLE aicc_migrator');
      for(const file of ['db/001-initial.sql','db/002-operational-indexes.sql'])await pg.exec(await readFile(file,'utf8'));
      await pg.exec('SET ROLE aicc_app');
      await pg.query('INSERT INTO organizations(id,name) VALUES($1,$2)',[crypto.randomUUID(),'Cloud role test']);
      expect((await pg.query('SELECT name FROM organizations')).rows).toHaveLength(1);
      expect((await pg.query("SELECT nextval('run_events_id_seq') AS id")).rows).toHaveLength(1);
      await expect(pg.exec('CREATE TABLE public.unauthorized(id int)')).rejects.toThrow('permission denied');
      await pg.exec('RESET ROLE');
    }finally{await pg.close();}
  });
});
