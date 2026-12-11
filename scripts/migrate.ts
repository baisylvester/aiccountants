import { readdir,readFile } from 'node:fs/promises';
import { pool } from '../server/db';
const connection=await pool().connect();
try{
  await connection.query('BEGIN');await connection.query('SELECT pg_advisory_xact_lock(481526)');
  await connection.query('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())');
  for(const name of (await readdir('db')).filter(n=>n.endsWith('.sql')).sort()){
    if(!(await connection.query('SELECT name FROM schema_migrations WHERE name=$1',[name])).rows.length){await connection.query(await readFile(`db/${name}`,'utf8'));await connection.query('INSERT INTO schema_migrations(name) VALUES($1)',[name]);console.log(`Applied ${name}`);}
  }
  await connection.query('COMMIT');
}catch(error){await connection.query('ROLLBACK');throw error;}
finally{connection.release();await pool().end();}
