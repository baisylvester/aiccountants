import { db,pool } from '../server/db';
import { runnerMode,workerHeartbeatName } from '../server/config';
try {
  const result=await db.query("SELECT name FROM service_heartbeats WHERE name=$1 AND mode=$2 AND seen_at>now()-interval '15 seconds'",[workerHeartbeatName(),runnerMode()]);
  if(!result.rows.length)process.exitCode=1;
}catch{process.exitCode=1;}finally{await pool().end();}
