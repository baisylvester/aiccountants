import { describe,it,expect,beforeEach } from 'vitest';
import { randomBytes,createCipheriv } from 'node:crypto';
import { encrypt,decrypt,decryptWithStatus,hashPassword,verifyPassword } from '../server/crypto';
import { checkOrigin } from '../server/auth';
import { authorizationUrl,tokenContext } from '../server/integrations/oauth';
beforeEach(()=>{process.env.TOKEN_ENCRYPTION_KEY=randomBytes(32).toString('base64');process.env.APP_URL='http://localhost:8100';});
describe('credential and request boundaries',()=>{
  it('uses authenticated encryption and rejects tampered tokens',()=>{
    const context=tokenContext('org-a','quickbooks','123');
    const encrypted=encrypt({access_token:'test-only-secret'},context);expect(encrypted).not.toContain('test-only-secret');expect(decrypt(encrypted,context)).toEqual({access_token:'test-only-secret'});
    const parts=encrypted.split('.');parts[4]=Buffer.from('tampered').toString('base64url');expect(()=>decrypt(parts.join('.'),context)).toThrow();
  });
  it('binds a token ciphertext to its organization, provider and company',()=>{
    const encrypted=encrypt({access_token:'test-only-secret'},tokenContext('org-a','quickbooks','123'));
    for(const other of [tokenContext('org-b','quickbooks','123'),tokenContext('org-a','google','123'),tokenContext('org-a','quickbooks','456')])expect(()=>decrypt(encrypted,other)).toThrow();
    expect(()=>encrypt({},'')).toThrow('context');
  });
  it('rotates keys: previous keys decrypt and are reported stale, removed keys fail',()=>{
    const context=tokenContext('org-a','slack','');const old=process.env.TOKEN_ENCRYPTION_KEY!;
    const oldCiphertext=encrypt({access_token:'rotating'},context);
    process.env.TOKEN_ENCRYPTION_KEY=randomBytes(32).toString('base64');process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS=old;
    try{
      expect(decryptWithStatus(oldCiphertext,context)).toEqual({value:{access_token:'rotating'},stale:true});
      const fresh=encrypt({access_token:'rotating'},context);expect(fresh.split('.')[1]).not.toBe(oldCiphertext.split('.')[1]);
      expect(decryptWithStatus(fresh,context).stale).toBe(false);
      process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS='';expect(()=>decrypt(oldCiphertext,context)).toThrow('no longer configured');
    }finally{delete process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS;}
  });
  it('reads the legacy unbound format only to migrate it',()=>{
    const key=Buffer.from(process.env.TOKEN_ENCRYPTION_KEY!,'base64');const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',key,iv);
    const ciphertext=Buffer.concat([cipher.update(JSON.stringify({access_token:'legacy'}),'utf8'),cipher.final()]);
    const legacy=[iv,cipher.getAuthTag(),ciphertext].map(v=>v.toString('base64url')).join('.');
    expect(decryptWithStatus(legacy,tokenContext('org-a','google',''))).toEqual({value:{access_token:'legacy'},stale:true});
  });
  it('salts passwords and compares the supplied password',()=>{
    const stored=hashPassword('a-test-password-123');expect(stored).not.toBe(hashPassword('a-test-password-123'));expect(verifyPassword('a-test-password-123',stored)).toBe(true);expect(verifyPassword('wrong-password',stored)).toBe(false);
  });
  it('rejects cross-origin and origin-less mutations',()=>{
    expect(()=>checkOrigin(new Request('http://localhost:8100/api/runs',{headers:{origin:'https://attacker.invalid'}}))).toThrow();
    expect(()=>checkOrigin(new Request('http://localhost:8100/api/runs'))).toThrow();
    expect(()=>checkOrigin(new Request('http://localhost:8100/api/runs',{headers:{origin:'http://localhost:8100'}}))).not.toThrow();
  });
  it('uses a fixed registered callback and does not expose client secrets',()=>{
    process.env.QBO_CLIENT_ID='test-client';process.env.QBO_CLIENT_SECRET='test-secret';
    const url=new URL(authorizationUrl('quickbooks','test-state'));
    expect(url.origin).toBe('https://appcenter.intuit.com');expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:8100/api/connections/quickbooks/callback');expect(url.searchParams.get('state')).toBe('test-state');expect(url.toString()).not.toContain('test-secret');
  });
});
