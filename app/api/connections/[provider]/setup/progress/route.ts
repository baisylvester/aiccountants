import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkOrigin, requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { body, failure } from '@/server/http';
import { providers, saveSetupCheck, setupCheckSchema } from '@/server/integrations/oauth-apps';

export async function POST(request: Request, {params}: {params: Promise<{provider: string}>}) {
  try {
    checkOrigin(request);
    const user = await requireUser();
    const provider = z.enum(providers).parse((await params).provider);
    await saveSetupCheck(db, user.org_id, provider, setupCheckSchema.parse(await body(request)));
    return NextResponse.json({ok: true}, {headers: {'Cache-Control': 'no-store'}});
  } catch (error) { return failure(error); }
}
