'use client';
import { useState } from 'react';
import ProviderSetupWizard from './ProviderSetupWizard';
import { providerGuides, type SetupChecks } from './integration-setup';

export interface ProviderSummary { provider: string; label: string; ready: boolean; missing: string[]; redirectUri: string; source?: string; setupChecks?: SetupChecks; }
export interface SavedConnection { id: string; provider: string; account_key: string; label: string; }

export default function ServiceConnections({ providers, connections, mode, busy, refresh, connect, disconnect }: {
  providers: ProviderSummary[]; connections: SavedConnection[]; mode: 'demo' | 'live'; busy: boolean;
  refresh: () => Promise<void>; connect: (provider: string) => Promise<void>; disconnect: (connection: SavedConnection) => Promise<void>;
}) {
  const [active, setActive] = useState<string | null>(() => providers.find(provider => !provider.ready)?.provider ?? null);
  const [working, setWorking] = useState(false);
  const connectedCount = providers.filter(provider => connections.some(connection => connection.provider === provider.provider)).length;
  const selected = providers.find(provider => provider.provider === active);
  const locked = busy || working;
  return <section className="panel service-setup" aria-labelledby="services-heading">
    <div className="services-heading"><div><p className="eyebrow">MAKE THE CONNECTION</p><h2 id="services-heading">Connect your tools</h2><p>Register, configure, and connect your workspace’s provider apps in one setup flow.</p></div><span className="services-count">{connectedCount} of {providers.length} connected</span></div>
    {mode === 'demo' && <p className="setup-demo-note">You can configure and authorize real accounts here. Demo reviews continue to use sample data and do not upload files or send messages.</p>}
    <div className="service-cards">{providers.map(provider => {
      const guide = providerGuides[provider.provider];
      const accounts = connections.filter(connection => connection.provider === provider.provider);
      return <article key={provider.provider} className={`service-card ${active === provider.provider ? 'active' : ''}`}>
        <div className="service-card-top"><span className={`service-logo ${provider.provider}`} aria-hidden="true">{guide?.initials ?? '↗'}</span><span className={`status-pill ${accounts.length ? 'connected' : provider.ready ? 'queued' : 'offline'}`}>{accounts.length ? 'Connected' : provider.ready ? 'App configured' : 'Setup needed'}</span></div>
        <h3>{provider.label}</h3><p>{guide?.description}</p>
        <div className="service-actions"><button type="button" className="secondary" disabled={locked} aria-expanded={active === provider.provider} aria-controls="provider-setup" onClick={() => setActive(active === provider.provider ? null : provider.provider)}>{active === provider.provider ? 'Close setup' : provider.ready ? 'Manage setup' : 'Set up app'}</button><button type="button" className="primary" disabled={locked || !provider.ready} aria-label={`Connect ${provider.label}`} onClick={() => void connect(provider.provider)}>{accounts.length ? 'Connect again' : 'Connect'} ↗</button></div>
        {!provider.ready && <small>Use the setup wizard to enable Connect.</small>}
        {accounts.map(account => <div className="service-account" key={account.id}><span>{account.label}{account.account_key ? ` · ${account.account_key}` : ''}</span><button type="button" className="text-button danger" disabled={locked} aria-label={`Disconnect ${account.label}`} onClick={() => void disconnect(account)}>Disconnect</button></div>)}
      </article>;
    })}</div>
    {selected && <ProviderSetupWizard key={selected.provider} provider={selected} connected={connections.some(connection => connection.provider === selected.provider)} busy={busy} refresh={refresh} connect={connect} onWorking={setWorking}/>}
  </section>;
}
