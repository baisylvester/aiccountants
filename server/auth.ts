import { cookies } from 'next/headers';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { db, transaction, type Database } from './db';
import { AppError, appUrl, requiredEnv,runnerMode } from './config';
import { hashPassword, randomToken, sha256, verifyPassword } from './crypto';
export interface User { id: string; org_id: string; email: string; }
export const cookieName = process.env.SESSION_COOKIE_NAME || 'aicc_session';
export async function getUser(): Promise<User | null> {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  return (await db.query<User>('SELECT u.id,u.org_id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()', [sha256(token)])).rows[0] ?? null;
}
export async function requireUser() { const user = await getUser(); if (!user) throw new AppError('Please sign in.', 401); return user; }
export function checkOrigin(request: Request) {
  if (request.headers.get('origin') !== appUrl().origin) throw new AppError('Request origin is not allowed.', 403);
}
export async function createOwner(database: Database, input: { email: string; password: string; company: string; token: string }, firstOwnerOnly=true) {
  const expected = Buffer.from(requiredEnv('APP_SETUP_TOKEN')); const actual = Buffer.from(input.token);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new AppError('The setup token is incorrect.', 403);
  // Serializes first-owner creation across concurrent requests and app instances.
  await database.query('SELECT pg_advisory_xact_lock(481527)');
  if (firstOwnerOnly && (await database.query('SELECT id FROM users LIMIT 1')).rows.length) throw new AppError('Setup has already been completed. Use Create account for a separate workspace.', 409);
  const email=input.email.trim().toLowerCase();
  if((await database.query('SELECT id FROM users WHERE email=$1',[email])).rows.length)throw new AppError('An account with this email already exists. Sign in to that account.',409);
  const org = randomUUID(); const id = randomUUID();
  await database.query('INSERT INTO organizations(id,name) VALUES($1,$2)', [org, input.company]);
  await database.query('INSERT INTO users(id,org_id,email,password_hash) VALUES($1,$2,$3,$4)', [id, org, email, hashPassword(input.password)]);
  if(runnerMode()==='demo')await database.query("INSERT INTO entities(id,org_id,name,ledger_name) VALUES($1,$2,'Demo entity','Demo ledger')",[randomUUID(),org]);
  return { id, org_id: org, email };
}
export async function setupOwner(input: { email: string; password: string; company: string; token: string }) { return transaction(c => createOwner(c, input)); }
export async function registerAccount(input: { email: string; password: string; company: string; token: string }) { return transaction(c => createOwner(c, input, false)); }
export async function login(email: string, password: string) {
  const key = sha256(email.toLowerCase());
  const attempts = await db.query<{attempts: number}>(`INSERT INTO login_attempts(key,attempts,reset_at) VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN login_attempts.reset_at<now() THEN 1 ELSE login_attempts.attempts+1 END, reset_at=CASE WHEN login_attempts.reset_at<now() THEN now()+interval '15 minutes' ELSE login_attempts.reset_at END RETURNING attempts`, [key]);
  if (attempts.rows[0].attempts > 10) throw new AppError('Too many attempts. Try again in 15 minutes.', 429);
  const row = (await db.query<User & {password_hash: string}>('SELECT id,org_id,email,password_hash FROM users WHERE email=$1', [email.toLowerCase()])).rows[0];
  // Always run scrypt, including when the account is absent.
  const valid = verifyPassword(password, row?.password_hash ?? `00000000000000000000000000000000:${'00'.repeat(64)}`);
  if (!row || !valid) throw new AppError('Email or password is incorrect.', 401);
  await db.query('DELETE FROM login_attempts WHERE key=$1', [key]); return row;
}
export async function issueSession(user: User) {
  await db.query('DELETE FROM sessions WHERE expires_at<now()');
  const token = randomToken();
  await db.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'7 days\')', [sha256(token), user.id]);
  (await cookies()).set(cookieName, token, { httpOnly: true, sameSite: 'lax', secure: appUrl().protocol === 'https:', path: '/', maxAge: 604800 });
}
export async function logout() {
  const jar = await cookies(); const token = jar.get(cookieName)?.value;
  if (token) await db.query('DELETE FROM sessions WHERE token_hash=$1', [sha256(token)]);
  jar.delete(cookieName);
}
