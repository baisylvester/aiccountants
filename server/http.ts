import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { AppError } from './config';
export function failure(error: unknown) {
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') }, { status: 400 });
  if (error instanceof AppError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error('Request failed:', error instanceof Error ? error.name : 'unknown');
  return NextResponse.json({ error: 'The request could not be completed. Check the server configuration and service health.' }, { status: 503 });
}
export async function body(request: Request) {
  const text = await request.text();
  if (text.length > 32768) throw new AppError('Request is too large.', 413);
  try { return JSON.parse(text); } catch { throw new AppError('Expected a JSON request.'); }
}
