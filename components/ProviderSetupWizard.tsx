'use client';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import type { ProviderSummary } from './ServiceConnections';
import { send } from './api';
import { copyText } from './clipboard';
import { emptySetupChecks, importAppCredentials, providerGuides, registrationUrl, slackAppManifest, type SetupChecks } from './integration-setup';

export default function ProviderSetupWizard({provider, connected, busy, refresh, connect, onWorking}: {
  provider: ProviderSummary; connected: boolean; busy: boolean; refresh: () => Promise<void>;
  connect: (provider: string) => Promise<void>; onWorking: (working: boolean) => void;
}) {
  const [step, setStep] = useState(provider.ready ? 3 : 1);
  const [checks, setChecks] = useState<SetupChecks>(provider.setupChecks ?? emptySetupChecks);
  const [working, setWorking] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const guide = providerGuides[provider.provider];
  const disabled = busy || working;
  useEffect(() => { setChecks(provider.setupChecks ?? emptySetupChecks); }, [provider.setupChecks?.registration, provider.setupChecks?.redirect, provider.setupChecks?.permissions]);
  if (!guide) return null;
  function progress(value: boolean) { setWorking(value); onWorking(value); }
  function goTo(value: number) { setStep(value); setError(''); setMessage(''); }
  async function updateCheck(check: keyof SetupChecks, completed: boolean) {
    progress(true); setError(''); setMessage('');
    try {
      await send(`/api/connections/${provider.provider}/setup/progress`, {step: check, completed});
      setChecks(current => ({...current, [check]: completed}));
      await refresh(); setMessage('Setup checklist saved for this workspace.');
    } catch (e) { setError((e as Error).message); }
    finally { progress(false); }
  }
  async function copyCallback() {
    setError(''); setMessage('Copying redirect address…');
    if (await copyText(provider.redirectUri)) setMessage('Redirect address copied.');
    else { setMessage(''); setError('Select and copy the callback address below; this browser did not allow automatic copying.'); }
  }
  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget; const file = input.files?.[0];
    if (!file) return;
    setError(''); setMessage(''); progress(true);
    try {
      if (file.size > 32768) throw new Error('Choose a credential JSON file smaller than 32 KB.');
      const imported = importAppCredentials(provider.provider, await file.text(), provider.redirectUri);
      setClientId(imported.clientId); setClientSecret(imported.clientSecret);
      setMessage(imported.redirectListed ? 'Credentials imported. The file lists the correct callback address. Save to continue.' : 'Credentials imported. Save to continue.');
    } catch (e) { setError((e as Error).message); }
    finally { input.value = ''; progress(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const authorize = submitter?.value !== 'save';
    progress(true); setError(''); setMessage('');
    try {
      await send(`/api/connections/${provider.provider}/setup`, {clientId, clientSecret});
      setClientId(''); setClientSecret('');
      await refresh(); setStep(3);
      setMessage('App credentials saved. The provider will verify them when you connect.');
      if (authorize) await connect(provider.provider);
    } catch (e) { setError((e as Error).message); }
    finally { progress(false); }
  }
  return <div id="provider-setup" className="provider-setup" aria-label={`${provider.label} setup`}>
    <div className="setup-title"><div><p className="eyebrow">WORKSPACE APP SETUP</p><h3>Set up {provider.label}</h3></div><span className="muted">Your app. Your credentials. Your workspace.</span></div>
    <nav className="setup-wizard-nav" aria-label={`${provider.label} setup steps`}>{['Register app', 'Add credentials', 'Connect account'].map((label, index) => <button key={label} type="button" className={step === index + 1 ? 'current' : ''} aria-current={step === index + 1 ? 'step' : undefined} disabled={disabled} onClick={() => goTo(index + 1)}><span>{index + 1}</span>{label}</button>)}</nav>
    {message && <div className="notice success" role="status">{message}</div>}{error && <div className="notice error" role="alert">{error}</div>}
    {step === 1 && <div className="wizard-page"><h3>Register your workspace’s provider app</h3><p>Keep this setup open while you register with {provider.label}. The provider handles account verification and issues your credentials in a separate tab.</p><ol className="registration-instructions">{guide.instructions.map(instruction => <li key={instruction}>{instruction}</li>)}</ol>
      <div className="button-row"><a className="button-link primary" href={registrationUrl(provider.provider, provider.redirectUri)} target="_blank" rel="noopener noreferrer">{guide.link} ↗</a>{provider.provider === 'slack' && <a className="button-link secondary" href="/api/connections/slack/manifest" download>Download Slack manifest</a>}</div>
      <h3>Callback address</h3><p>Add this exact address to the provider’s authorized redirect URLs.</p><div className="callback-address"><code>{provider.redirectUri}</code><button type="button" className="secondary" onClick={() => void copyCallback()} aria-label={`Copy ${provider.label} redirect address`}>Copy</button></div><p className="scope-label">Requested permission: <code>{guide.scope}</code></p>
      {provider.provider === 'slack' && <details className="manifest-preview"><summary>Review the prefilled Slack configuration</summary><pre>{JSON.stringify(slackAppManifest(provider.redirectUri), null, 2)}</pre></details>}
      <fieldset className="setup-checklist"><legend>Your setup checklist</legend><p>These are your confirmations, saved for this workspace. Connection is verified separately by the provider.</p>{([['registration', 'I created the provider app.'], ['redirect', 'I added the callback address.'], ['permissions', 'I configured the requested permissions.']] as const).map(([check, label]) => <label className="checkbox-label" key={check}><input type="checkbox" checked={checks[check]} disabled={disabled} onChange={event => void updateCheck(check, event.currentTarget.checked)}/><span>{label}</span></label>)}</fieldset>
      <button type="button" className="primary" disabled={disabled} onClick={() => goTo(2)}>Continue to credentials →</button>
    </div>}
    {step === 2 && <div className="wizard-page"><h3>Add your app credentials</h3><p>Credentials are encrypted for this workspace. Saved values are never returned to the page.</p>{provider.ready && <p className="credential-source">{provider.source === 'workspace' ? 'This workspace already has saved app credentials.' : 'Server credentials are available as a fallback.'}</p>}
      {connected ? <div className="notice">Disconnect the linked accounts above before replacing their app credentials.</div> : <form onSubmit={save} autoComplete="off">
        <label className="credential-import">{provider.provider === 'google' ? 'Import Google OAuth credential JSON' : 'Import credential JSON (optional)'}<input type="file" accept="application/json,.json" disabled={disabled} onChange={event => void importFile(event)}/><small>{provider.provider === 'google' ? 'Choose the JSON downloaded for your Web application OAuth client. The callback address is checked before importing.' : 'Accepts a JSON object with client_id and client_secret. You can also enter the two fields below.'} The file is read on your device; only the credential pair is sent when you save.</small></label>
        <div className="form-grid"><label htmlFor={`${provider.provider}-client-id`}>Client ID<input id={`${provider.provider}-client-id`} value={clientId} onChange={event => setClientId(event.target.value)} required maxLength={2048} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Paste the client ID" disabled={disabled}/></label><label htmlFor={`${provider.provider}-client-secret`}>Client secret<input id={`${provider.provider}-client-secret`} value={clientSecret} onChange={event => setClientSecret(event.target.value)} type="password" required maxLength={4096} autoComplete="new-password" spellCheck={false} placeholder="Paste the client secret" disabled={disabled}/></label></div>
        <div className="button-row"><button type="submit" value="connect" className="primary" disabled={disabled}>{working ? 'Saving…' : 'Save and connect →'}</button><button type="submit" value="save" className="secondary" disabled={disabled}>Save credentials only</button></div><small className="muted">The provider verifies your credentials during authorization.</small>
      </form>}
      <button type="button" className="text-button" disabled={disabled} onClick={() => goTo(1)}>← Registration and callback address</button>
    </div>}
    {step === 3 && <div className="wizard-page"><h3>{connected ? 'Your account is connected' : 'Authorize your account'}</h3><p>{guide.after}</p><div className="setup-connection-state"><span className={`status-pill ${connected ? 'connected' : provider.ready ? 'queued' : 'offline'}`}>{connected ? 'Account connected' : provider.ready ? 'Credentials saved · awaiting authorization' : 'Credentials needed'}</span></div>
      <button type="button" className="primary" disabled={disabled || !provider.ready} onClick={() => void connect(provider.provider)}>{connected ? 'Connect another account' : `Connect ${provider.label}`} ↗</button>{!provider.ready && <button type="button" className="secondary" disabled={disabled} onClick={() => goTo(2)}>Add app credentials</button>}<div><button type="button" className="text-button" disabled={disabled} onClick={() => goTo(2)}>Manage app credentials</button></div>
    </div>}
  </div>;
}
