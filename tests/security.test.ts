import { describe,it,expect,beforeEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { encrypt,decrypt,hashPassword,verifyPassword } from '../server/crypto';
import { checkOrigin } from '../server/auth';
import { authorizationUrl } from '../server/integrations/oauth';
beforeEach(()=>{process.env.TOKEN_ENCRYPTION_KEY=randomBytes(32).toString('base64');process.env.APP_URL='http://localhost:8100';});
describe('credential and request boundaries',()=>{
  it('uses authenticated encryption and rejects tampered tokens',()=>{
    const encrypted=encrypt({access_token:'test-only-secret'});expect(encrypted).not.toContain('test-only-secret');expect(decrypt(encrypted)).toEqual({access_token:'test-only-secret'});
    const parts=encrypted.split('.');parts[2]=Buffer.from('tampered').toString('base64url');expect(()=>decrypt(parts.join('.'))).toThrow();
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
