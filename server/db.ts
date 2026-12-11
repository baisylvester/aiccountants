import pg from 'pg';
export interface Database {
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[]; rowCount?: number | null }>;
}
const globals = globalThis as unknown as { aiccPool?: pg.Pool };
export function pool(): pg.Pool {
  return globals.aiccPool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 8, connectionTimeoutMillis: 5000, statement_timeout: 30000 });
}
export const db: Database = { async query<T>(sql: string, values?: unknown[]) { return await pool().query(sql, values) as unknown as { rows: T[]; rowCount: number | null }; } };
export async function transaction<T>(work: (connection: Database) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try { await c.query('BEGIN'); const result = await work(c as Database); await c.query('COMMIT'); return result; }
  catch (error) { await c.query('ROLLBACK'); throw error; }
  finally { c.release(); }
}
