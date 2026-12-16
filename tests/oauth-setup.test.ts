import { beforeAll, afterAll, beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID, randomBytes } from 'node:crypto';
import type { Database } from '../server/db';
import { transaction } from '../server/db';
import { definitions, providers, providerStatuses, readOAuthApp, saveOAuthApp, saveSetupCheck, appCredentialContext } from '../server/integrations/oauth-apps';
import { beginOAuth, finishOAuth, accessToken } from '../server/integrations/oauth';
import { decryptWithStatus, sha256 } from '../server/crypto';
import { reencryptConnections } from '../server/token-rotation';

const ref = vi.hoisted(() => ({ database: undefined as Database | undefined }));
vi.mock('../server/db', () => ({
  db: { query: (sql: string, values?: unknown[]) => ref.database!.query(sql, values) },
  transaction: async <T>(work: (db: Database) => Promise<T>) => {
    await ref.database!.query('BEGIN');
    try { const result = await work(ref.database!); await ref.database!.query('COMMIT'); return result; }
    catch (error) { await ref.database!.query('ROLLBACK'); throw error; }
  },
}));
const pg = new PGlite();
const database: Database = { async query<T>(sql: string, values?: unknown[]) { const result = await pg.query(sql, values); return { rows: result.rows as T[] }; } };
ref.database = database;
const user = { id: randomUUID(), org_id: randomUUID(), email: 'owner@example.invalid' };
const other = { id: randomUUID(), org_id: randomUUID(), email: 'other@example.invalid' };
const credentials = { clientId: 'test-workspace-client', clientSecret: 'test-workspace-secret' };
beforeAll(async () => { for (const name of (await readdir('db')).filter(n => n.endsWith('.sql')).sort()) await pg.exec(await readFile(`db/${name}`, 'utf8')); });
afterAll(async () => { await pg.close(); });
beforeEach(async () => {
  await pg.exec('TRUNCATE organizations CASCADE');
  for (const u of [user, other]) {
    await database.query('INSERT INTO organizations(id,name) VALUES($1,$2)', [u.org_id, 'Test workspace']);
    await database.query('INSERT INTO users(id,org_id,email,password_hash) VALUES($1,$2,$3,$4)', [u.id, u.org_id, u.email, 'test-only']);
  }
  vi.stubEnv('APP_URL', 'https://app.example.invalid');
  vi.stubEnv('TOKEN_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
  vi.stubEnv('TOKEN_ENCRYPTION_PREVIOUS_KEYS', '');
  for (const d of Object.values(definitions)) { vi.stubEnv(d.id, ''); vi.stubEnv(d.secret, ''); }
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const save = (org = user.org_id, provider: typeof providers[number] = 'google') => transaction(db => saveOAuthApp(db, org, provider, credentials));

describe('workspace OAuth app setup', () => {
  it('persists setup confirmations without granting connection readiness or crossing workspaces', async () => {
    await saveSetupCheck(database, user.org_id, 'google', {step:'registration', completed:true});
    await saveSetupCheck(database, user.org_id, 'google', {step:'redirect', completed:true});
    const mine = (await providerStatuses(user.org_id, database)).find(provider => provider.provider === 'google')!;
    expect(mine).toMatchObject({ready:false, setupChecks:{registration:true, redirect:true, permissions:false}});
    const theirs = (await providerStatuses(other.org_id, database)).find(provider => provider.provider === 'google')!;
    expect(theirs.setupChecks).toEqual({registration:false, redirect:false, permissions:false});
    expect((await providerStatuses(user.org_id, database)).find(provider => provider.provider === 'slack')!.setupChecks.registration).toBe(false);
    await saveSetupCheck(database, user.org_id, 'google', {step:'registration', completed:false});
    expect((await providerStatuses(user.org_id, database)).find(provider => provider.provider === 'google')!.setupChecks).toEqual({registration:false, redirect:true, permissions:false});
    await expect(readOAuthApp(user.org_id, 'google', database)).rejects.toThrow('Set up');
  });
  it('rejects unknown checklist keys before interpolating a SQL column', async () => {
    await expect(saveSetupCheck(database, user.org_id, 'google', {step:'registration=true; DROP TABLE users' as 'registration', completed:true})).rejects.toThrow();
    expect((await database.query('SELECT id FROM users')).rows).toHaveLength(2);
  });
  it('encrypts credentials, isolates workspaces and exposes only setup status', async () => {
    await save();
    const row = (await database.query<{credentials_ciphertext: string}>('SELECT credentials_ciphertext FROM oauth_apps')).rows[0];
    expect(row.credentials_ciphertext).not.toContain(credentials.clientId);
    expect(row.credentials_ciphertext).not.toContain(credentials.clientSecret);
    expect(await readOAuthApp(user.org_id, 'google', database)).toEqual(credentials);
    await expect(readOAuthApp(other.org_id, 'google', database)).rejects.toThrow('Set up');
    const statuses = await providerStatuses(user.org_id, database);
    expect(statuses.find(p => p.provider === 'google')).toMatchObject({ ready: true, source: 'workspace', missing: [] });
    expect(JSON.stringify(statuses)).not.toContain(credentials.clientId);
    expect(JSON.stringify(statuses)).not.toContain(credentials.clientSecret);
    expect((await providerStatuses(other.org_id, database)).every(p => !p.ready)).toBe(true);
    expect(() => decryptWithStatus(row.credentials_ciphertext, appCredentialContext(other.org_id, 'google'))).toThrow();
    expect(() => decryptWithStatus(row.credentials_ciphertext, appCredentialContext(user.org_id, 'slack'))).toThrow();
  });
  it('keeps server credentials as a fallback and overrides them only in the owning workspace', async () => {
    vi.stubEnv('GOOGLE_CLIENT_ID', 'server-id'); vi.stubEnv('GOOGLE_CLIENT_SECRET', 'server-secret');
    expect((await providerStatuses(user.org_id, database)).find(p => p.provider === 'google')?.source).toBe('server');
    await save();
    expect(await readOAuthApp(user.org_id, 'google', database)).toEqual(credentials);
    expect(await readOAuthApp(other.org_id, 'google', database)).toEqual({ clientId: 'server-id', clientSecret: 'server-secret' });
  });
  it('rejects blank or malformed credentials without saving an app', async () => {
    for (const input of [{ clientId: ' ', clientSecret: 'test' }, { clientId: 'test', clientSecret: '' }, { clientId: 'two words', clientSecret: 'test' }])
      await expect(transaction(db => saveOAuthApp(db, user.org_id, 'google', input))).rejects.toThrow();
    expect((await database.query('SELECT * FROM oauth_apps')).rows).toHaveLength(0);
  });
  it('invalidates outstanding authorizations when app credentials change', async () => {
    await save();
    const url = new URL(await beginOAuth(user, 'google'));
    const state = url.searchParams.get('state')!;
    expect((await database.query('SELECT state_hash FROM oauth_states WHERE state_hash=$1', [sha256(state)])).rows).toHaveLength(1);
    await save();
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    await expect(finishOAuth(user, 'google', 'test-code', state)).rejects.toThrow('expired');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each(providers)('uses saved %s credentials for authorization, callback and refresh', async provider => {
    await save(user.org_id, provider);
    const url = new URL(await beginOAuth(user, provider));
    expect(url.searchParams.get('client_id')).toBe(credentials.clientId);
    expect(url.searchParams.get('redirect_uri')).toBe(`https://app.example.invalid/api/connections/${provider}/callback`);
    expect(url.searchParams.get('scope')).toBe(definitions[provider].scope);
    expect(url.toString()).not.toContain(credentials.clientSecret);
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ access_token: 'test-expired-token', refresh_token: 'test-refresh', expires_in: -1, team: { name: 'Test Slack' } }))
      .mockResolvedValueOnce(Response.json({ access_token: 'test-fresh-token', expires_in: 3600 }));
    vi.stubGlobal('fetch', fetchMock);
    await finishOAuth(user, provider, 'test-code', url.searchParams.get('state')!, provider === 'quickbooks' ? '123' : undefined);
    expect(await accessToken(user.org_id, provider, provider === 'quickbooks' ? '123' : '')).toBe('test-fresh-token');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [endpoint, options] of fetchMock.mock.calls) {
      expect(endpoint).toBe(definitions[provider].token);
      if (provider === 'quickbooks') expect(options.headers.Authorization).toBe(`Basic ${Buffer.from(`${credentials.clientId}:${credentials.clientSecret}`).toString('base64')}`);
      else { expect(options.body.get('client_id')).toBe(credentials.clientId); expect(options.body.get('client_secret')).toBe(credentials.clientSecret); }
    }
    await expect(save(user.org_id, provider)).rejects.toThrow('Disconnect');
    await expect(accessToken(other.org_id, provider, provider === 'quickbooks' ? '123' : '')).rejects.toThrow('Connect');
  });
  it('consumes state when a provider rejects credentials, without saving a connection', async () => {
    await save();
    const url = new URL(await beginOAuth(user, 'google'));
    const state = url.searchParams.get('state')!;
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ error: 'invalid_client' }, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(finishOAuth(user, 'google', 'test-code', state)).rejects.toThrow('authorization failed');
    await expect(finishOAuth(user, 'google', 'test-code', state)).rejects.toThrow('expired');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect((await database.query('SELECT id FROM connections')).rows).toHaveLength(0);
  });
  it('includes app credentials in key rotation so the old key can be retired', async () => {
    await save();
    const old = process.env.TOKEN_ENCRYPTION_KEY!;
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', randomBytes(32).toString('base64')); vi.stubEnv('TOKEN_ENCRYPTION_PREVIOUS_KEYS', old);
    expect(await transaction(reencryptConnections)).toEqual({ total: 1, reencrypted: 1 });
    vi.stubEnv('TOKEN_ENCRYPTION_PREVIOUS_KEYS', '');
    expect(await readOAuthApp(user.org_id, 'google', database)).toEqual(credentials);
    expect(await transaction(reencryptConnections)).toEqual({ total: 1, reencrypted: 0 });
  });
});
