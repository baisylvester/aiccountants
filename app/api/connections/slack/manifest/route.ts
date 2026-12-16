import { NextResponse } from 'next/server';
import { requireUser } from '@/server/auth';
import { appUrl } from '@/server/config';
import { failure } from '@/server/http';
import { slackAppManifest } from '@/components/integration-setup';

export async function GET() {
  try {
    await requireUser();
    return NextResponse.json(slackAppManifest(`${appUrl().origin}/api/connections/slack/callback`), {
      headers: { 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="aiccountants-slack-manifest.json"' },
    });
  } catch (error) { return failure(error); }
}
