'use client';
import { useState, type FormEvent } from 'react';
import { send } from './api';
import { copyText } from './clipboard';

export interface ProviderSummary { provider: string; label: string; ready: boolean; missing: string[]; redirectUri: string; source?: string; }
export interface SavedConnection { id: string; provider: string; account_key: string; label: string; }
const guides: Record<string, { initials: string; description: string; url: string; link: string; steps: string[]; after: string; scope: string }> = {
  quickbooks: {
    initials: 'qb', description: 'Bring company details and financial reports into your reviews.',
    url: 'https://developer.intuit.com/app/developer/myapps', link: 'Open Intuit Developer',
    steps: ['Create an app named AIccountants for QuickBooks Online. Select the Accounting API.', 'Open Keys & OAuth under Development for your sandbox app. Add the redirect address below, then copy the Client ID and Client Secret.'],
    scope: 'com.intuit.quickbooks.accounting', after: 'Choose a QuickBooks sandbox company when connecting. Then select that company in Your entities below. Reviews only read your books; accounting entries remain drafts.',
  },
  google: {
    initials: 'G', description: 'Archive completed reports in Google Drive.',
    url: 'https://console.cloud.google.com/apis/credentials', link: 'Open Google Cloud',
    steps: ['Create or select a Google Cloud project for AIccountants, and enable the Google Drive API.', 'Configure Google Auth Platform with the app name AIccountants and your support email. For an External app in Testing, add your Google account as a test user.', 'Create an OAuth client with application type Web application. Add the redirect address below and copy its Client ID and Client Secret. Request only the drive.file scope.'],
    scope: 'https://www.googleapis.com/auth/drive.file', after: 'Sign in to Google to allow report uploads. Drive access is limited to files created by, or explicitly shared with, this app. Testing authorizations may need reconnecting after seven days.',
  },
  slack: {
    initials: 'S', description: 'Deliver report links to your team’s chosen channel.',
    url: 'https://api.slack.com/apps', link: 'Open Slack apps',
    steps: ['Create an app from scratch named AIccountants and select your Slack workspace.', 'Under OAuth & Permissions, add the redirect address below and save it. Add chat:write under Bot Token Scopes.', 'Open Basic Information → App Credentials and copy the Client ID and Client Secret.'],
    scope: 'chat:write', after: 'Approve the app for your workspace, then invite its bot to your reporting channel. Enter the channel ID and enable notifications in Review delivery below.',
  },
};

export default function ServiceConnections({ providers, connections, mode, busy, refresh, connect, disconnect }: {
  providers: ProviderSummary[]; connections: SavedConnection[]; mode: 'demo' | 'live'; busy: boolean;
  refresh: () => Promise<void>; connect: (provider: string) => Promise<void>; disconnect: (connection: SavedConnection) => Promise<void>;
}) {
  const [active, setActive] = useState<string | null>(() => providers.find(p => !p.ready)?.provider ?? null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const connected = providers.filter(p => connections.some(c => c.provider === p.provider)).length;
  const selected = providers.find(p => p.provider === active);
  const guide = active ? guides[active] : undefined;
  const locked = busy || saving;
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setSaving(true); setError(''); setMessage('');
    try {
      await send(`/api/connections/${selected.provider}/setup`, { clientId: fields.get('clientId'), clientSecret: fields.get('clientSecret') });
      form.reset();
      await refresh();
      setMessage(`${selected.label} app credentials saved. Select Connect to authorize your account.`);
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  }
  async function copyAddress() {
    if (!selected) return;
    setError(''); setMessage('Copying redirect address…');
    if (await copyText(selected.redirectUri)) setMessage('Redirect address copied.');
    else { setMessage(''); setError('Copy is unavailable in this browser. Select and copy the redirect address below.'); }
  }
  return <section className="panel service-setup" aria-labelledby="services-heading">
    <div className="services-heading"><div><p className="eyebrow">MAKE THE CONNECTION</p><h2 id="services-heading">Connect your tools</h2><p>Set up each app once, then securely connect your account.</p></div><span className="services-count">{connected} of {providers.length} connected</span></div>
    {mode === 'demo' && <p className="setup-demo-note">You can set up and connect accounts in demo mode. Demo reviews continue to use sample data and do not upload files or send messages.</p>}
    <div className="service-cards">{providers.map(provider => {
      const info = guides[provider.provider];
      const accounts = connections.filter(c => c.provider === provider.provider);
      return <article key={provider.provider} className={`service-card ${active === provider.provider ? 'active' : ''}`}>
        <div className="service-card-top"><span className={`service-logo ${provider.provider}`} aria-hidden="true">{info?.initials ?? '↗'}</span><span className={`status-pill ${accounts.length ? 'connected' : provider.ready ? 'queued' : 'offline'}`}>{accounts.length ? 'Connected' : provider.ready ? 'App configured' : 'Setup needed'}</span></div>
        <h3>{provider.label}</h3><p>{info?.description}</p>
        <div className="service-actions"><button type="button" className="secondary" disabled={locked} aria-expanded={active === provider.provider} aria-controls="provider-setup" onClick={() => { setActive(active === provider.provider ? null : provider.provider); setError(''); setMessage(''); }}>{active === provider.provider ? 'Close setup' : provider.ready ? 'Manage setup' : 'Set up app'}</button><button type="button" className="primary" disabled={locked || !provider.ready} aria-label={`Connect ${provider.label}`} onClick={() => void connect(provider.provider)}>{accounts.length ? 'Connect again' : 'Connect'} ↗</button></div>
        {!provider.ready && <small>Complete app setup to enable Connect.</small>}
        {accounts.map(account => <div className="service-account" key={account.id}><span>{account.label}{account.account_key ? ` · ${account.account_key}` : ''}</span><button type="button" className="text-button danger" disabled={locked} aria-label={`Disconnect ${account.label}`} onClick={() => void disconnect(account)}>Disconnect</button></div>)}
      </article>;
    })}</div>
    {message && <div className="notice success" role="status">{message}</div>}{error && <div className="notice error" role="alert">{error}</div>}
    {selected && guide && <div id="provider-setup" className="provider-setup" aria-label={`${selected.label} setup`}>
      <div className="setup-title"><div><p className="eyebrow">APP SETUP</p><h3>Set up {selected.label}</h3></div><span className="muted">Credentials stay in this workspace</span></div>
      <div className="setup-step"><span className="step-number">1</span><div><h3>Register your app</h3><ol>{guide.steps.map(step => <li key={step}>{step}</li>)}</ol><a className="button-link secondary" href={guide.url} target="_blank" rel="noopener noreferrer">{guide.link} ↗</a></div></div>
      <div className="setup-step"><span className="step-number">2</span><div><h3>Add your redirect address</h3><p>Paste this exact address into your provider’s authorized redirect URLs.</p><div className="callback-address"><code>{selected.redirectUri}</code><button type="button" className="secondary" onClick={() => void copyAddress()} aria-label={`Copy ${selected.label} redirect address`}>Copy</button></div><p className="scope-label">Requested scope: <code>{guide.scope}</code></p></div></div>
      <div className="setup-step"><span className="step-number">3</span><div><h3>Save your app credentials</h3><p>Paste both values from the app’s developer settings. They are encrypted on the server. Saved credentials are never returned to this page.</p>
        {selected.ready && <p className="credential-source">{selected.source === 'workspace' ? 'App credentials are saved for this workspace.' : 'App credentials are configured on the server.'} Saving a new pair replaces the credentials used by this workspace.</p>}
        {connections.some(c => c.provider === selected.provider) ? <div className="notice">Disconnect this service’s linked accounts above before replacing its app credentials.</div> : <form key={selected.provider} onSubmit={save} autoComplete="off"><div className="form-grid"><label htmlFor={`${selected.provider}-client-id`}>Client ID<input id={`${selected.provider}-client-id`} name="clientId" required maxLength={2048} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Paste the client ID" disabled={locked}/></label><label htmlFor={`${selected.provider}-client-secret`}>Client secret<input id={`${selected.provider}-client-secret`} name="clientSecret" type="password" required maxLength={4096} autoComplete="new-password" spellCheck={false} placeholder="Paste the client secret" disabled={locked}/></label></div><button type="submit" className="primary" disabled={locked}>{saving ? 'Saving…' : 'Save app credentials'}</button><small className="muted">Saving checks that both fields are present. The provider verifies them when you connect.</small></form>}
      </div></div>
      <div className="setup-step"><span className="step-number">4</span><div><h3>Connect your account</h3><p>{guide.after}</p><button type="button" className="primary" disabled={locked || !selected.ready} onClick={() => void connect(selected.provider)}>Connect {selected.label} ↗</button>{!selected.ready && <small className="muted">Save your app credentials to continue.</small>}</div></div>
    </div>}
  </section>;
}
