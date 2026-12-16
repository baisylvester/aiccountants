# AIccountants — standalone Next.js launcher

Next.js dashboard and API, a Claude Agent SDK worker, PostgreSQL, and Redis.
All ten AI team members are enabled with role-specific reports, workbooks, checks,
and proposal drafts. Create account remains available at /signup after initial setup.

## Start locally

```powershell
npm ci
.\scripts\Verify-Next.ps1 -Demo
```

Open http://localhost:8100/ and use the generated setup token to create your owner
account. Demo mode uses synthetic data and makes no external calls.

See [implementation and setup documentation](docs/IMPLEMENTATION.md) for live OAuth
configuration, API credentials, controls, limitations, development, and tests.

For an existing Linux cloud VM, see the [cloud launch guide](cloud/README.md).
It provides automatic HTTPS, private data services, separate migration/runtime
database roles, encrypted backups, release checks, and an operator-run launcher.
The manual cloud-release workflow builds downloadable source/image archives without
publishing to a registry or deploying to an account.

## Set up service connections

Open **Connections & setup** (`/settings/connections`) and select **Set up app**
for QuickBooks Online, Google Drive or Slack. Each workspace has a three-step wizard:
register its own provider app, add credentials, and authorize the account. Registration
opens the provider's secure page while setup stays open. Slack registration is prefilled
with the callback and `chat:write` scope; its manifest can also be downloaded in the app.
Your checklist is saved per workspace and does not count as provider verification.

Google credential JSON can be imported directly, with a check that the Web client lists
this deployment's callback. Other providers accept a JSON client ID/secret pair or manual
entry. Credential files are parsed on the device; only the pair is sent when saved.
Select **Save and connect** to encrypt the credentials for the workspace and start OAuth.
Existing server environment credentials remain
available as a fallback. Connected accounts must be disconnected before replacing
their app credentials. Provider account verification, app issuance, and OAuth consent
still take place with the provider; AIccountants does not collect provider passwords.

Apply database migrations when updating (`npm run db:migrate`); the Render container
does this automatically on startup. Demo mode supports connection setup while reviews
continue to use synthetic data.

The original artifact is preserved byte-for-byte in `site/index.html`. Its historical
hosting notes are in [legacy/README-static.md](legacy/README-static.md).
The separate static Compose file serves it on port 8102.
