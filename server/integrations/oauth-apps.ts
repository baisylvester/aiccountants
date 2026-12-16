import { z } from 'zod';
import { db, type Database } from '../db';
import { AppError, appUrl } from '../config';
import { decryptWithStatus, encrypt } from '../crypto';

export const providers = ['quickbooks', 'google', 'slack'] as const;
export type Provider = typeof providers[number];
export const definitions = {
  quickbooks: { label: 'QuickBooks Online', id: 'QBO_CLIENT_ID', secret: 'QBO_CLIENT_SECRET', authorize: 'https://appcenter.intuit.com/connect/oauth2', token: 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', scope: 'com.intuit.quickbooks.accounting' },
  google: { label: 'Google Drive', id: 'GOOGLE_CLIENT_ID', secret: 'GOOGLE_CLIENT_SECRET', authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'https://www.googleapis.com/auth/drive.file' },
  slack: { label: 'Slack', id: 'SLACK_CLIENT_ID', secret: 'SLACK_CLIENT_SECRET', authorize: 'https://slack.com/oauth/v2/authorize', token: 'https://slack.com/api/oauth.v2.access', scope: 'chat:write' },
};
export const oauthAppSchema = z.object({
  clientId: z.string().trim().min(1).max(2048).regex(/^\S+$/, 'Client ID must not contain spaces.'),
  clientSecret: z.string().trim().min(1).max(4096).regex(/^\S+$/, 'Client secret must not contain spaces.'),
});
export type OAuthApp = z.infer<typeof oauthAppSchema>;
export const setupCheckSchema = z.object({ step: z.enum(['registration', 'redirect', 'permissions']), completed: z.boolean() });
export const appCredentialContext = (org: string, provider: string) => JSON.stringify(['oauth-app', org, provider]);
export function providerConfig(provider: Provider) {
  const d = definitions[provider];
  return { ...d, missing: [d.id, d.secret].filter(n => !process.env[n]?.trim()), redirectUri: `${appUrl().origin}/api/connections/${provider}/callback` };
}
export async function providerStatuses(org: string, database: Database = db) {
  const [apps, checks] = await Promise.all([
    database.query<{provider: string}>('SELECT provider FROM oauth_apps WHERE org_id=$1', [org]),
    database.query<{provider: string; registration: boolean; redirect: boolean; permissions: boolean}>('SELECT provider,registration,redirect,permissions FROM connection_setup_checks WHERE org_id=$1', [org]),
  ]);
  const saved = new Set(apps.rows.map(row => row.provider));
  return providers.map(provider => {
    const d = providerConfig(provider);
    const source = saved.has(provider) ? 'workspace' : d.missing.length ? 'none' : 'server';
    const check = checks.rows.find(row => row.provider === provider);
    return { provider, label: d.label, redirectUri: d.redirectUri, ready: source !== 'none', source, missing: source === 'none' ? d.missing : [], setupChecks: { registration: check?.registration ?? false, redirect: check?.redirect ?? false, permissions: check?.permissions ?? false } };
  });
}
export async function saveSetupCheck(database: Database, org: string, provider: Provider, input: z.infer<typeof setupCheckSchema>) {
  const {step, completed} = setupCheckSchema.parse(input);
  // Only a validated, fixed column name enters the SQL; values stay parameterized.
  await database.query(`INSERT INTO connection_setup_checks(org_id,provider,${step}) VALUES($1,$2,$3)
    ON CONFLICT(org_id,provider) DO UPDATE SET ${step}=excluded.${step},updated_at=now()`, [org, provider, completed]);
}
export async function readOAuthApp(org: string, provider: Provider, database: Database = db): Promise<OAuthApp> {
  const row = (await database.query<{credentials_ciphertext: string}>('SELECT credentials_ciphertext FROM oauth_apps WHERE org_id=$1 AND provider=$2', [org, provider])).rows[0];
  if (row) return oauthAppSchema.parse(decryptWithStatus<OAuthApp>(row.credentials_ciphertext, appCredentialContext(org, provider)).value);
  const d = providerConfig(provider);
  if (d.missing.length) throw new AppError(`Set up ${d.label} in Connections before connecting.`, 422);
  return { clientId: process.env[d.id]!.trim(), clientSecret: process.env[d.secret]!.trim() };
}
/** Call in a transaction; saved app credentials and tokens must stay paired. */
export async function saveOAuthApp(database: Database, org: string, provider: Provider, input: OAuthApp) {
  const credentials = oauthAppSchema.parse(input);
  await database.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [org]);
  if ((await database.query('SELECT id FROM connections WHERE org_id=$1 AND provider=$2', [org, provider])).rows.length)
    throw new AppError('Disconnect this service before changing its app credentials, then reconnect it.', 409);
  await database.query(`INSERT INTO oauth_apps(org_id,provider,credentials_ciphertext) VALUES($1,$2,$3)
    ON CONFLICT(org_id,provider) DO UPDATE SET credentials_ciphertext=excluded.credentials_ciphertext,updated_at=now()`,
  [org, provider, encrypt(credentials, appCredentialContext(org, provider))]);
  await database.query('DELETE FROM oauth_states WHERE org_id=$1 AND provider=$2', [org, provider]);
}
