import { randomUUID } from 'node:crypto';
import { transaction, type Database } from '../db';
import { AppError } from '../config';
import { decryptWithStatus, encrypt, randomToken, sha256 } from '../crypto';
import type { User } from '../auth';
import { definitions, providerConfig, readOAuthApp, type Provider, type OAuthApp } from './oauth-apps';
export { providers, providerConfig, type Provider } from './oauth-apps';
export interface Tokens { access_token: string; refresh_token?: string; expires_at?: number; scope?: string; }
/** The record a token ciphertext is bound to (AES-GCM associated data). */
export const tokenContext = (org: string, provider: string, accountKey: string) => JSON.stringify(['connection', org, provider, accountKey]);
export function authorizationUrl(provider: Provider, state: string, credentials?: OAuthApp) {
  const d = providerConfig(provider); if (!credentials && d.missing.length) throw new AppError(`Configure ${d.missing.join(' and ')} first.`, 422);
  const url = new URL(d.authorize);
  url.search = new URLSearchParams({ client_id: credentials?.clientId ?? process.env[d.id]!, redirect_uri: d.redirectUri, response_type: 'code', scope: d.scope, state }).toString();
  if (provider === 'google') { url.searchParams.set('access_type', 'offline'); url.searchParams.set('prompt', 'consent'); }
  return url.toString();
}
export async function beginOAuth(user: User, provider: Provider) {
  return transaction(async database => {
    await database.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [user.org_id]);
    const state = randomToken(); const url = authorizationUrl(provider, state, await readOAuthApp(user.org_id, provider, database));
    await database.query('DELETE FROM oauth_states WHERE expires_at<now()');
    await database.query('INSERT INTO oauth_states(state_hash,user_id,org_id,provider,expires_at) VALUES($1,$2,$3,$4,now()+interval \'10 minutes\')', [sha256(state), user.id, user.org_id, provider]);
    return url;
  });
}
export async function consumeState(database: Database, state: string, provider: Provider, user: User) {
  const result = await database.query<{org_id: string}>(`DELETE FROM oauth_states WHERE state_hash=$1 AND provider=$2 AND user_id=$3 AND org_id=$4 AND expires_at>now() RETURNING org_id`, [sha256(state), provider, user.id, user.org_id]);
  if (!result.rows.length) throw new AppError('This connection request expired or was already used. Start again.', 403);
  return result.rows[0].org_id;
}
async function tokenRequest(provider: Provider, values: Record<string, string>, credentials: OAuthApp): Promise<Tokens & { team?: {id?: string; name?: string} }> {
  const d = providerConfig(provider); const form = new URLSearchParams(values); const headers: Record<string,string> = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  if (provider === 'quickbooks') headers.Authorization = `Basic ${Buffer.from(`${credentials.clientId}:${credentials.clientSecret}`).toString('base64')}`;
  else { form.set('client_id', credentials.clientId); form.set('client_secret', credentials.clientSecret); }
  const response = await fetch(d.token, { method: 'POST', headers, body: form, signal: AbortSignal.timeout(20000) });
  const result = await response.json();
  if (!response.ok || result.ok === false || !result.access_token) throw new AppError(`${d.label} authorization failed. Reconnect the service.`, 422);
  return { access_token: result.access_token, refresh_token: result.refresh_token, expires_at: result.expires_in ? Date.now() + Number(result.expires_in) * 1000 : undefined, scope: result.scope, team: result.team };
}
export async function finishOAuth(user: User, provider: Provider, code: string, state: string, realmId?: string) {
  const result = await transaction(async database => {
    // Serialize app changes with authorization so tokens stay paired with their app.
    await database.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [user.org_id]);
    const org = await consumeState(database, state, provider, user);
    if (provider === 'quickbooks' && (!realmId || !/^\d+$/.test(realmId))) return { error: new AppError('QuickBooks did not supply a valid company identifier.') };
    let tokens;
    try {
      tokens = await tokenRequest(provider, { grant_type: 'authorization_code', code, redirect_uri: providerConfig(provider).redirectUri }, await readOAuthApp(org, provider, database));
    } catch (error) {
      // Commit state consumption even when the provider rejects the credentials.
      return { error };
    }
    const key = provider === 'quickbooks' ? realmId! : '';
    const label = provider === 'slack' ? (tokens.team?.name || 'Slack workspace') : provider === 'quickbooks' ? `Company ${key}` : 'Google Drive';
    await database.query(`INSERT INTO connections(id,org_id,provider,account_key,label,token_ciphertext) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(org_id,provider,account_key) DO UPDATE SET label=excluded.label,token_ciphertext=excluded.token_ciphertext,updated_at=now()`, [randomUUID(), org, provider, key, label, encrypt(tokens, tokenContext(org, provider, key))]);
    return { error: null };
  });
  if (result.error) throw result.error;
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
      const refreshed = await tokenRequest(provider, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token }, await readOAuthApp(org, provider, c));
      tokens = { ...refreshed, refresh_token: refreshed.refresh_token || tokens.refresh_token };
      await c.query('UPDATE connections SET token_ciphertext=$1,updated_at=now() WHERE id=$2', [encrypt(tokens, context), row.id]);
    } else if (opened.stale) {
      // Moves a legacy or previous-key ciphertext to the current key and record-bound format.
      await c.query('UPDATE connections SET token_ciphertext=$1 WHERE id=$2', [encrypt(tokens, context), row.id]);
    }
    return tokens.access_token;
  });
}
