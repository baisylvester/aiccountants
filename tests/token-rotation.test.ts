import { describe,it,expect,beforeAll,afterAll,beforeEach,afterEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile,readdir } from 'node:fs/promises';
import { randomUUID,randomBytes } from 'node:crypto';
import type { Database } from '../server/db';
import { encrypt,decryptWithStatus } from '../server/crypto';
import { tokenContext } from '../server/integrations/oauth';
import { reencryptConnections } from '../server/token-rotation';
const pg=new PGlite();
const database:Database={async query<T>(sql:string,values?:unknown[]){const result=await pg.query(sql,values);return{rows:result.rows as T[]};}};
const org=randomUUID();
beforeAll(async()=>{
  for(const name of (await readdir('db')).filter(x=>x.endsWith('.sql')).sort())await pg.exec(await readFile(`db/${name}`,'utf8'));
  await database.query('INSERT INTO organizations(id,name) VALUES($1,$2)',[org,'Rotation test']);
});
afterAll(async()=>{await pg.close();});
beforeEach(async()=>{await pg.exec('DELETE FROM connections');process.env.TOKEN_ENCRYPTION_KEY=randomBytes(32).toString('base64');delete process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS;});
afterEach(()=>{delete process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS;});
async function save(provider:string,accountKey:string,ciphertext:string){const id=randomUUID();await database.query('INSERT INTO connections(id,org_id,provider,account_key,label,token_ciphertext) VALUES($1,$2,$3,$4,$5,$6)',[id,org,provider,accountKey,'Test',ciphertext]);return id;}
const stored=async(id:string)=>(await database.query<{token_ciphertext:string}>('SELECT token_ciphertext FROM connections WHERE id=$1',[id])).rows[0].token_ciphertext;
describe('token key rotation',()=>{
  it('re-encrypts every connection with the new key so the old key can be retired',async()=>{
    const quickbooks=await save('quickbooks','123',encrypt({access_token:'qbo'},tokenContext(org,'quickbooks','123')));
    const slack=await save('slack','',encrypt({access_token:'slack'},tokenContext(org,'slack','')));
    const old=process.env.TOKEN_ENCRYPTION_KEY!;process.env.TOKEN_ENCRYPTION_KEY=randomBytes(32).toString('base64');process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS=old;
    expect(await reencryptConnections(database)).toEqual({total:2,reencrypted:2});
    expect(await reencryptConnections(database)).toEqual({total:2,reencrypted:0});
    delete process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS;
    expect(decryptWithStatus(await stored(quickbooks),tokenContext(org,'quickbooks','123'))).toEqual({value:{access_token:'qbo'},stale:false});
    expect(decryptWithStatus(await stored(slack),tokenContext(org,'slack',''))).toEqual({value:{access_token:'slack'},stale:false});
  });
  it('refuses to report success when a row cannot be decrypted, naming it',async()=>{
    const good=await save('google','',encrypt({access_token:'drive'},tokenContext(org,'google','')));
    // A ciphertext moved from another record fails its binding check.
    const moved=await save('quickbooks','999',await stored(good));
    await expect(reencryptConnections(database)).rejects.toThrow(moved);
  });
});
