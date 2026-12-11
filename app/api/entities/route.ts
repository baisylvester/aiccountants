import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { checkOrigin,requireUser } from '@/server/auth';
import { transaction } from '@/server/db';
import { AppError } from '@/server/config';
import { body,failure } from '@/server/http';
const schema=z.object({id:z.uuid().optional(),name:z.string().trim().min(2).max(100),ledger_name:z.string().trim().min(2).max(200),realm_id:z.string().regex(/^\d*$/).max(30),currency:z.string().regex(/^[A-Z]{3}$/),archive_folder:z.string().regex(/^[a-zA-Z0-9_-]*$/).max(200),variance_threshold:z.number().min(0).max(100)});
export async function POST(request:Request){try{
  checkOrigin(request);const user=await requireUser();const input=schema.parse(await body(request));
  const entity=await transaction(async c=>{
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[user.org_id]);
    if(input.id){
      if((await c.query("SELECT id FROM runs WHERE entity_id=$1 AND org_id=$2 AND status IN ('queued','running','retrying')",[input.id,user.org_id])).rows.length)throw new AppError('Wait for this entity’s active runs to finish before editing its mapping.',409);
      const result=await c.query('UPDATE entities SET name=$3,ledger_name=$4,realm_id=$5,currency=$6,archive_folder=$7,variance_threshold=$8 WHERE id=$1 AND org_id=$2 RETURNING *',[input.id,user.org_id,input.name,input.ledger_name,input.realm_id,input.currency,input.archive_folder,input.variance_threshold]);
      if(!result.rows.length)throw new AppError('Entity not found.',404);return result.rows[0];
    }
    return(await c.query('INSERT INTO entities(id,org_id,name,ledger_name,realm_id,currency,archive_folder,variance_threshold) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[randomUUID(),user.org_id,input.name,input.ledger_name,input.realm_id,input.currency,input.archive_folder,input.variance_threshold])).rows[0];
  });return NextResponse.json({entity});
}catch(error){return failure(error);}}
