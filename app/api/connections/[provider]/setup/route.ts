import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkOrigin, requireUser } from '@/server/auth';
import { transaction } from '@/server/db';
import { body, failure } from '@/server/http';
import { oauthAppSchema, providers, saveOAuthApp } from '@/server/integrations/oauth-apps';

export async function POST(request: Request, { params }: { params: Promise<{provider: string}> }) {
  try {
    checkOrigin(request);
    const user = await requireUser();
    const provider = z.enum(providers).parse((await params).provider);
    const input = oauthAppSchema.parse(await body(request));
    await transaction(database => saveOAuthApp(database, user.org_id, provider, input));
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return failure(error); }
}
