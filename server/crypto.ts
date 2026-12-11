import { randomBytes, scryptSync, timingSafeEqual, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import { requiredEnv } from './config';
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');
export function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
export function verifyPassword(password: string, stored: string) {
  const [salt, expected] = stored.split(':');
  if (!salt || !expected) return false;
  const actual = scryptSync(password, salt, 64); const wanted = Buffer.from(expected, 'hex');
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

// Token keyring. TOKEN_ENCRYPTION_KEY encrypts; TOKEN_ENCRYPTION_PREVIOUS_KEYS (comma-separated)
// only decrypt, so a key can be rotated without breaking saved connections.
// A key's ID is a short fingerprint of the key itself, so no extra configuration is needed.
interface TokenKey { id: string; key: Buffer; }
const version = 'v2';
function parseKey(encoded: string, name: string): TokenKey {
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32) throw new Error(`${name} must contain 32-byte keys encoded as base64`);
  return { id: createHash('sha256').update('aicc-token-key-id').update(key).digest('hex').slice(0, 12), key };
}
export function tokenKeyring() {
  const current = parseKey(requiredEnv('TOKEN_ENCRYPTION_KEY'), 'TOKEN_ENCRYPTION_KEY');
  const previous = (process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS || '').split(',').map(v => v.trim()).filter(Boolean)
    .map(v => parseKey(v, 'TOKEN_ENCRYPTION_PREVIOUS_KEYS')).filter(k => k.id !== current.id);
  return { current, all: [current, ...previous] };
}
// Binds a ciphertext to the record it belongs to: a value copied into another row fails authentication.
const associatedData = (keyId: string, context: string) => Buffer.from(`aicc-token:${version}:${keyId}:${context}`, 'utf8');
export function encrypt(value: unknown, context: string) {
  if (!context) throw new Error('An encryption context is required.');
  const { current } = tokenKeyring();
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', current.key, iv);
  cipher.setAAD(associatedData(current.id, context));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return [version, current.id, ...[iv, cipher.getAuthTag(), ciphertext].map(v => v.toString('base64url'))].join('.');
}
function open(key: Buffer, iv: Buffer, tag: Buffer, ciphertext: Buffer, aad?: Buffer) {
  const cipher = createDecipheriv('aes-256-gcm', key, iv); if (aad) cipher.setAAD(aad); cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(ciphertext), cipher.final()]).toString('utf8');
}
/** Decrypts a token value. `stale` means it should be re-encrypted with the current key and format. */
export function decryptWithStatus<T>(value: string, context: string): { value: T; stale: boolean } {
  const { current, all } = tokenKeyring(); const parts = value.split('.');
  if (parts[0] === version && parts.length === 5) {
    const key = all.find(k => k.id === parts[1]);
    if (!key) throw new Error('This token was encrypted with a key that is no longer configured.');
    const [iv, tag, ciphertext] = parts.slice(2).map(v => Buffer.from(v, 'base64url'));
    return { value: JSON.parse(open(key.key, iv, tag, ciphertext, associatedData(key.id, context))) as T, stale: key.id !== current.id };
  }
  if (parts.length === 3) {
    // Legacy format: no key ID and no record binding. Accepted only to migrate it.
    const [iv, tag, ciphertext] = parts.map(v => Buffer.from(v, 'base64url'));
    for (const key of all) {
      try { return { value: JSON.parse(open(key.key, iv, tag, ciphertext)) as T, stale: true }; } catch { /* try the next key */ }
    }
  }
  throw new Error('The stored token could not be authenticated.');
}
export function decrypt<T>(value: string, context: string): T { return decryptWithStatus<T>(value, context).value; }
