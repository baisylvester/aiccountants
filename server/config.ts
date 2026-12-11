export const appUrl = () => new URL(process.env.APP_URL || 'http://localhost:8100');
export const appVersion='0.4.0';
export const workerHeartbeatName=()=>`worker:${appVersion}`;
export const runnerMode = (): 'demo' | 'live' => process.env.RUNNER_MODE === 'demo' ? 'demo' : 'live';
export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing server configuration: ${name}`);
  return value;
}
export class AppError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
