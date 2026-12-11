import { randomUUID } from 'node:crypto';
import { db, transaction, type Database } from '../db';
import { appUrl, AppError } from '../config';
import { decryptWithStatus, encrypt, randomToken, sha256 } from '../crypto';
import type { User } from '../auth';
export const providers = ['quickbooks', 'google', 'slack'] as const;
export type Provider = typeof providers[number];
export interface Tokens { access_token: string; refresh_token?: string; expires_at?: number; scope?: string; }
const definitions = {
  quickbooks: { label: 'QuickBooks Online', id: 'QBO_CLIENT_ID', secret: 'QBO_CLIENT_SECRET', authorize: 'https://appcenter.intuit.com/connect/oauth2', token: 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', scope: 'com.intuit.quickbooks.accounting' },
  google: { label: 'Google Drive', id: 'GOOGLE_CLIENT_ID', secret: 'GOOGLE_CLIENT_SECRET', authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file' },
  slack: { label: 'Slack', id: 'SLACK_CLIENT_ID', secret: 'SLACK_CLIENT_SECRET', authorize: 'https://slack.com/oauth/v2/authorize', token: 'https://slack.com/api/oauth.v2.access', scope: 'chat:write' },
};
/** The record a token ciphertext is bound to (AES-GCM associated data). */
export const tokenContext = (org: string, provider: string, accountKey: string) => JSON.stringify(['connection', org, provider, accountKey]);
export function providerConfig(provider: Provider) {
  const d = definitions[provider];
  return { ...d, missing: [d.id, d.secret].filter(n => !process.env[n]), redirectUri: `${appUrl().origin}/api/connections/${provider}/callback` };
}
export function authorizationUrl(provider: Provider, state: string) {
  const d = providerConfig(provider); if (d.missing.length) throw new AppError(`Configure ${d.missing.join(' and ')} first.`, 422);
  const url = new URL(d.authorize);
  url.search = new URLSearchParams({ client_id: process.env[d.id]!, redirect_uri: d.redirectUri, response_type: 'code', scope: d.scope, state }).toString();
  if (provider === 'google') { url.searchParams.set('access_type', 'offline'); url.searchParams.set('prompt', 'consent'); }
  return url.toString();
}
export async function beginOAuth(user: User, provider: Provider) {
  const state = randomToken(); const url = authorizationUrl(provider, state);
  await db.query('DELETE FROM oauth_states WHERE expires_at<now()');
  await db.query('INSERT INTO oauth_states(state_hash,user_id,org_id,provider,expires_at) VALUES($1,$2,$3,$4,now()+interval \'10 minutes\')', [sha256(state), user.id, user.org_id, provider]);
  return url;
}
export async function consumeState(database: Database, state: string, provider: Provider, user: User) {
  const result = await database.query<{org_id: string}>(`DELETE FROM oauth_states WHERE state_hash=$1 AND provider=$2 AND user_id=$3 AND org_id=$4 AND expires_at>now() RETURNING org_id`, [sha256(state), provider, user.id, user.org_id]);
  if (!result.rows.length) throw new AppError('This connection request expired or was already used. Start again.', 403);
  return result.rows[0].org_id;
}
async function tokenRequest(provider: Provider, values: Record<string, string>): Promise<Tokens & { team?: {id?: string; name?: string} }> {
  const d = providerConfig(provider); const form = new URLSearchParams(values); const headers: Record<string,string> = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  if (provider === 'quickbooks') headers.Authorization = `Basic ${Buffer.from(`${process.env[d.id]}:${process.env[d.secret]}`).toString('base64')}`;
  else { form.set('client_id', process.env[d.id]!); form.set('client_secret', process.env[d.secret]!); }
  const response = await fetch(d.token, { method: 'POST', headers, body: form, signal: AbortSignal.timeout(20000) });
  const result = await response.json();
  if (!response.ok || result.ok === false || !result.access_token) throw new AppError(`${d.label} authorization failed. Reconnect the service.`, 422);
  return { access_token: result.access_token, refresh_token: result.refresh_token, expires_at: result.expires_in ? Date.now() + Number(result.expires_in) * 1000 : undefined, scope: result.scope, team: result.team };
}
export async function finishOAuth(user: User, provider: Provider, code: string, state: string, realmId?: string) {
  const org = await consumeState(db, state, provider, user);
  if (provider === 'quickbooks' && (!realmId || !/^\d+$/.test(realmId))) throw new AppError('QuickBooks did not supply a valid company identifier.');
  const tokens = await tokenRequest(provider, { grant_type: 'authorization_code', code, redirect_uri: providerConfig(provider).redirectUri });
  const key = provider === 'quickbooks' ? realmId! : '';
  const label = provider === 'slack' ? (tokens.team?.name || 'Slack workspace') : provider === 'quickbooks' ? `Company ${key}` : 'Google Drive';
  await db.query(`INSERT INTO connections(id,org_id,provider,account_key,label,token_ciphertext) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(org_id,provider,account_key) DO UPDATE SET label=excluded.label,token_ciphertext=excluded.token_ciphertext,updated_at=now()`, [randomUUID(), org, provider, key, label, encrypt(tokens, tokenContext(org, provider, key))]);
}
export async function accessToken(org: string, provider: Provider, accountKey = '') {
  return transaction(async c => {
    const row = (await c.query<{id: string; token_ciphertext: string}>('SELECT id,token_ciphertext FROM connections WHERE org_id=$1 AND provider=$2 AND account_key=$3 FOR UPDATE', [org, provider, accountKey])).rows[0];
    if (!row) throw new AppError(`Connect ${definitions[provider].label}${accountKey ? ` for company ${accountKey}` : ''} in Connections.`, 422);
    const context = tokenContext(org, provider, accountKey);
    const opened = decryptWithStatus<Tokens>(row.token_ciphertext, context);
    let tokens = opened.value;
    if (tokens.expires_at && tokens.expires_at < Date.now() + 60000) {
      if (!tokens.refresh_token) throw new AppError(`Reconnect ${definitions[provider].label}; its authorization expired.`, 422);
      const refreshed = await tokenRequest(provider, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token });
      tokens = { ...refreshed, refresh_token: refreshed.refresh_token || tokens.refresh_token };
      await c.query('UPDATE connections SET token_ciphertext=$1,updated_at=now() WHERE id=$2', [encrypt(tokens, context), row.id]);
    } else if (opened.stale) {
      // Moves a legacy or previous-key ciphertext to the current key and record-bound format.
      await c.query('UPDATE connections SET token_ciphertext=$1 WHERE id=$2', [encrypt(tokens, context), row.id]);
    }
    return tokens.access_token;
  });
}
