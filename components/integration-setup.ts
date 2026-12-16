export type SetupProvider = 'quickbooks' | 'google' | 'slack';
export interface SetupChecks { registration: boolean; redirect: boolean; permissions: boolean; }
export const emptySetupChecks: SetupChecks = { registration: false, redirect: false, permissions: false };
export const providerGuides: Record<string, {initials: string; description: string; link: string; instructions: string[]; after: string; scope: string}> = {
  quickbooks: { initials: 'qb', description: 'Bring company details and financial reports into your reviews.', link: 'Register with Intuit',
    instructions: ['Create an app named AIccountants for QuickBooks Online and select the Accounting API.', 'Open Development → Keys & OAuth for a sandbox app. Add the callback address shown below and obtain its Client ID and Client Secret.'],
    scope: 'com.intuit.quickbooks.accounting', after: 'Authorize a QuickBooks sandbox company, then select it in Your entities below. The accounting adapter reads reports and does not post entries.' },
  google: { initials: 'G', description: 'Archive completed reports in Google Drive.', link: 'Register with Google',
    instructions: ['Create or select a Google Cloud project and enable the Google Drive API.', 'Configure Google Auth Platform and its consent screen. If the app is External and in Testing, add your account as a test user.', 'Create a Web application OAuth client, add the callback address shown below, and download its credential JSON file. Use the drive.file scope.'],
    scope: 'https://www.googleapis.com/auth/drive.file', after: 'Sign in to Google to authorize report uploads. Access is limited to app-created or explicitly shared files. Testing authorizations may need reconnecting after seven days.' },
  slack: { initials: 'S', description: 'Deliver report links to your team’s chosen channel.', link: 'Create a preconfigured Slack app',
    instructions: ['Open the preconfigured registration flow below. Choose your Slack workspace and review the app manifest: the callback and chat:write permission are already filled in.', 'Create the app, then open Basic Information → App Credentials for its Client ID and Client Secret. You can also download the manifest below and use Create from manifest in Slack.'],
    scope: 'chat:write', after: 'Approve the app in Slack, invite its bot to your reporting channel, then enter the channel ID and enable notifications in Review delivery below.' },
};

export function slackAppManifest(redirectUri: string) {
  return {
    display_information: { name: 'AIccountants', description: 'Deliver accounting report links to your chosen Slack channel.', background_color: '#141b2e' },
    features: { bot_user: { display_name: 'AIccountants', always_online: false } },
    oauth_config: { redirect_urls: [redirectUri], scopes: { bot: ['chat:write'] } },
  };
}
export function registrationUrl(provider: string, redirectUri: string) {
  if (provider === 'slack') {
    const url = new URL('https://api.slack.com/apps');
    url.searchParams.set('new_app', '1');
    url.searchParams.set('manifest_json', JSON.stringify(slackAppManifest(redirectUri)));
    return url.toString();
  }
  return provider === 'google' ? 'https://console.cloud.google.com/apis/credentials' : 'https://developer.intuit.com/app/developer/myapps';
}
function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
/** Parse in the browser. The uploaded document itself never leaves the device. */
export function importAppCredentials(provider: string, document: string, redirectUri: string) {
  if (document.length > 32768) throw new Error('Choose a credential JSON file smaller than 32 KB.');
  let parsed: unknown;
  try { parsed = JSON.parse(document); } catch { throw new Error('Choose a valid JSON credential file.'); }
  if (!record(parsed)) throw new Error('The credential file must contain a JSON object.');
  if (parsed.type === 'service_account' || parsed.installed) throw new Error('Use OAuth credentials for a Web application, not a service account or desktop client.');
  if (provider === 'google' && !record(parsed.web)) throw new Error('Choose the JSON downloaded for your Google Web application OAuth client.');
  const values = provider === 'google' && record(parsed.web) ? parsed.web : record(parsed.credentials) ? parsed.credentials : parsed;
  const clientId = typeof values.client_id === 'string' ? values.client_id.trim() : '';
  const clientSecret = typeof values.client_secret === 'string' ? values.client_secret.trim() : '';
  if (!clientId || !clientSecret || clientId.length > 2048 || clientSecret.length > 4096 || /\s/.test(clientId + clientSecret))
    throw new Error('This file does not contain a valid client_id and client_secret pair.');
  const redirects = values.redirect_uris;
  if (provider === 'google' || redirects !== undefined) {
    if (!Array.isArray(redirects) || !redirects.includes(redirectUri))
      throw new Error('This client does not list the callback address shown here. Add it in the provider settings, then download an updated credential file.');
  }
  return { clientId, clientSecret, redirectListed: Array.isArray(redirects) && redirects.includes(redirectUri) };
}
