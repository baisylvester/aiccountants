import { describe, expect, it } from 'vitest';
import { importAppCredentials, registrationUrl, slackAppManifest } from '../components/integration-setup';

const redirect = 'https://app.example.invalid/api/connections/google/callback';
const pair = { client_id: 'test-only-client', client_secret: 'test-only-secret' };
describe('provider registration integration', () => {
  it('opens Slack creation with the correct callback and only the requested bot scope', () => {
    const callback = 'https://app.example.invalid/api/connections/slack/callback';
    const url = new URL(registrationUrl('slack', callback));
    expect(url.origin + url.pathname).toBe('https://api.slack.com/apps');
    expect(url.searchParams.get('new_app')).toBe('1');
    const manifest = JSON.parse(url.searchParams.get('manifest_json')!);
    expect(manifest).toEqual(slackAppManifest(callback));
    expect(manifest.oauth_config).toEqual({ redirect_urls: [callback], scopes: { bot: ['chat:write'] } });
    expect(manifest).not.toHaveProperty('credentials');
    expect(url.toString()).not.toContain(pair.client_secret);
  });
  it('imports a Google Web client only when it lists this deployment’s callback', () => {
    expect(importAppCredentials('google', JSON.stringify({ web: { ...pair, redirect_uris: [redirect] } }), redirect))
      .toEqual({ clientId: pair.client_id, clientSecret: pair.client_secret, redirectListed: true });
    expect(() => importAppCredentials('google', JSON.stringify({ web: { ...pair, redirect_uris: ['https://other.example.invalid/callback'] } }), redirect)).toThrow('does not list the callback');
  });
  it('rejects desktop clients and service account keys', () => {
    for (const input of [{ installed: pair }, { type: 'service_account', ...pair }, pair])
      expect(() => importAppCredentials('google', JSON.stringify(input), redirect)).toThrow();
  });
  it.each(['quickbooks', 'slack'])('imports %s credential pairs and ignores unrelated fields', provider => {
    expect(importAppCredentials(provider, JSON.stringify({ ...pair, ignored: 'not-imported' }), redirect)).toEqual({clientId: pair.client_id, clientSecret: pair.client_secret, redirectListed: false});
    expect(importAppCredentials(provider, JSON.stringify({ credentials: pair }), redirect).clientId).toBe(pair.client_id);
  });
  it('rejects invalid files without including file contents or secrets in errors', () => {
    for (const input of ['[', 'null', '[]', JSON.stringify({ client_id: 'two words', client_secret: pair.client_secret }), JSON.stringify({client_id:'id'}), 'x'.repeat(32769)]) {
      try { importAppCredentials('quickbooks', input, redirect); throw new Error('Expected import rejection'); }
      catch (error) { expect((error as Error).message).not.toContain(pair.client_secret); expect((error as Error).message).not.toBe('Expected import rejection'); }
    }
  });
  it('rejects a manifest passed as a credential file', () => {
    expect(() => importAppCredentials('slack', JSON.stringify(slackAppManifest(redirect)), redirect)).toThrow('valid client_id and client_secret');
  });
});
