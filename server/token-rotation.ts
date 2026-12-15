import type { Database } from './db';
import { decryptWithStatus, encrypt } from './crypto';
import { tokenContext } from './integrations/oauth';
import { appCredentialContext } from './integrations/oauth-apps';

/**
 * Re-encrypts every saved connection and OAuth app with the current TOKEN_ENCRYPTION_KEY and the
 * record-bound format. Run inside one transaction: if any row cannot be decrypted,
 * nothing is changed and the affected connection IDs are reported.
 */
export async function reencryptConnections(database: Database) {
  const rows = (await database.query<{ id: string; org_id: string; provider: string; account_key: string; token_ciphertext: string }>(
    'SELECT id,org_id,provider,account_key,token_ciphertext FROM connections ORDER BY id FOR UPDATE')).rows;
  const unreadable: string[] = []; let reencrypted = 0;
  for (const row of rows) {
    const context = tokenContext(row.org_id, row.provider, row.account_key);
    let opened;
    try { opened = decryptWithStatus<unknown>(row.token_ciphertext, context); } catch { unreadable.push(row.id); continue; }
    if (!opened.stale) continue;
    await database.query('UPDATE connections SET token_ciphertext=$1 WHERE id=$2', [encrypt(opened.value, context), row.id]);
    reencrypted++;
  }
  const apps = (await database.query<{org_id: string; provider: string; credentials_ciphertext: string}>(
    'SELECT org_id,provider,credentials_ciphertext FROM oauth_apps ORDER BY org_id,provider FOR UPDATE')).rows;
  for (const app of apps) {
    const context = appCredentialContext(app.org_id, app.provider);
    let opened;
    try { opened = decryptWithStatus<unknown>(app.credentials_ciphertext, context); } catch { unreadable.push(`app:${app.org_id}:${app.provider}`); continue; }
    if (!opened.stale) continue;
    await database.query('UPDATE oauth_apps SET credentials_ciphertext=$1 WHERE org_id=$2 AND provider=$3', [encrypt(opened.value, context), app.org_id, app.provider]);
    reencrypted++;
  }
  if (unreadable.length) throw new Error(`No keys were changed. ${unreadable.length} connection/app record(s) cannot be decrypted with the configured keys: ${unreadable.join(', ')}. Restore the missing key in TOKEN_ENCRYPTION_PREVIOUS_KEYS before retiring any keys.`);
  return { total: rows.length + apps.length, reencrypted };
}
