# Standalone Next.js launcher

## Implemented scope

Next.js dashboard/API, a separate Claude Agent SDK worker, PostgreSQL and BullMQ/Redis.
Owner setup and password sign-in use opaque, expiring HTTP-only sessions. Entity
mappings, OAuth connections, runs, events and reports are organization-scoped.

All ten AI roles are enabled:

| Member | Work product |
| --- | --- |
| Cassie | CFO overview and executive financial indicators |
| Connie | Controller review and variance follow-up |
| Cleo | Month-end close checklist with dated AR/AP aging |
| Vera | Financial supervision review and investigation queue |
| Annie | Balanced, user-evidenced journal-entry draft |
| Billie | User-evidenced contract invoice draft and approval gates |
| Mabel | Monthly business review and management indicators |
| Chuck | Customer revenue movement and unconfirmed churn signals |
| Finn | Financial package with receivables/payables aging |
| Audrey | Source integrity review, or fresh-source comparison to a saved report |

Each role uses the same validated read-only financial source pack, with its own
sections and schedules. Live runs use the matching packaged skill for explanation.
Connie, Mabel, Vera and Cassie do not receive budget or operational data unless it
is supplied as context. Chuck does not confirm cancellations or calculate bonuses
without CRM/mail evidence and a bonus policy. Cleo marks unsupported close steps
for human review; it does not lock the period. Missing evidence is not marked passed.

The agent only writes the summary and findings, and its boundaries are enforced in
code ([worker/agent-guard.ts](../worker/agent-guard.ts)), not just in the prompt:

- **Tools:** the dataset tool, structured output, and `Read` of files in that agent's
  own skill folder. The file check resolves symbolic links and junctions first.
  Shell, write, web and search tools, other agents' skills, worker source and `.env`
  are all refused.
- **Untrusted data:** the company name, ledger account names, notes, contract text and
  other strings reach the agent only inside a marked data block whose closing tag
  cannot be forged from a value. The prompt itself contains only server-controlled values.
- **Output:** links, `mailto:`/`javascript:` URLs, markdown links and invisible or
  bidirectional control characters are removed from the explanation, and the report
  gains a warning saying how many links were removed. Figures and statuses come from
  the server, never from the agent.
- **Slack:** notifications contain only the agent name, entity name, report link and
  an audit flag, never agent-written text or source labels.

Annie requires a completed Mabel review for the same entity/month in live mode.
The proposed accounts, amount and rationale are supplied by the user; the server
checks the debit/credit balance in exact cents. Chart mapping, treatment, duplicate
and freshness checks remain human approval gates. Annie never posts or sends Slack
notifications. Billie takes the relevant contract text and proposed billing inputs;
signatures, prices, dates, customer/item mappings, tax and duplicates require review.
She does not create or send invoices, recurring templates, customers or emails.
These are explicitly labeled proposals, not the original artifact's autonomous
invoice-sending workflow. No accounting mutations are exposed.

Audrey can verify any completed team report, including its role-specific schedules.
This is source consistency verification, not a comprehensive IAS/IFRS audit or
assurance opinion. Optional automatic verification, Drive archival and opt-in Slack
report-link delivery are available. Transaction memos, email/CRM retrieval, vendor
research, segment/pipeline reconciliation and EXPORT-mode ingestion remain outside
this source adapter. Live reviews require a connected QuickBooks company.

## Local start

Use Docker Desktop with Linux containers and Node.js 24 LTS. From the repository:

```powershell
npm ci
.\scripts\Verify-Next.ps1 -Demo
```

Open http://localhost:8100/. The script creates an ignored `.env` with random secrets,
builds images, migrates the database, starts services and checks readiness. Use the
printed APP_SETUP_TOKEN (also in .env) to create the first owner email/password.
Add an entity in Connections & setup, then run Connie. Passwords require 12 characters.
`-Demo` explicitly sets synthetic mode; no external services or API calls are made.
It changes an existing .env to demo mode. Omit the switch to preserve the current mode.

Port 8099 is untouched. The new container replaces the static container on 8100.
The app, PostgreSQL (5438) and Redis (6388) bind to loopback. Persistent volumes survive
restarts. Back up PostgreSQL and TOKEN_ENCRYPTION_KEY (and any previous keys) together; the key is required to
decrypt saved connections. Create account is always available at /signup and from the sign-in screen and
workspace sidebar. The existing APP_SETUP_TOKEN authorizes creation of additional,
separate private workspaces. Each account has its own owner/workspace; registration
never resets another account or grants access to an existing workspace. New demo
accounts receive a starter demo entity. Existing owners continue to sign in at
/login. Duplicate emails and incorrect setup tokens are rejected. Human invitations,
shared-workspace membership, password recovery and organization switching are not
implemented. The ten named team members are AI roles, not human user accounts.

## Live connections

1. Set RUNNER_MODE=live and ANTHROPIC_API_KEY in .env. ANTHROPIC_MODEL is optional;
   otherwise the SDK chooses its default. API billing is separate from the Claude
   website. The model budget defaults to $2 per run; the time limit is 15 minutes.
2. Open Connections & setup and use **Set up app** for Intuit, Google and Slack.
   Each panel links to the developer console, explains registration, and provides the
   redirect address. Save the client ID and client secret in its form; both values
   are encrypted for the signed-in workspace and never returned to the browser.
   Server client IDs/secrets in .env remain a fallback. Never use NEXT_PUBLIC_ for secrets.
   Setup is a workspace-owned wizard: registration, credential import/entry, then OAuth.
   Slack's create-from-manifest URL preloads the callback and bot scope, and an authenticated
   manifest download is available at `/api/connections/slack/manifest`. Google Web-client
   JSON is parsed in the browser and rejected if its redirect list omits this deployment.
   No credential file is uploaded or retained by the application.
3. Register these redirect URLs, changing the origin together with APP_URL if needed:
   - http://localhost:8100/api/connections/quickbooks/callback
   - http://localhost:8100/api/connections/google/callback
   - http://localhost:8100/api/connections/slack/callback
   Follow each provider's localhost restrictions. Use its approved HTTPS development
   origin when required; do not bypass TLS warnings.
4. Enable Intuit Accounting, Google Drive API, and Slack bot chat:write. Google
   requests only drive.file (app-created or explicitly shared files). Intuit's accounting scope can
   grant writes, but this adapter exposes GET only. QBO_ENVIRONMENT=sandbox is the
   default; explicitly use production for real books.
5. Build/recreate services with `docker compose up -d --build --force-recreate`. Connect in the UI.
   Map each entity to its connected realm ID, exact company name and report currency.
   Mismatches stop execution. Leave the Drive folder blank for local downloads only;
   archival requires a folder accessible to the authorized application.
6. Slack notifications are disabled by default. Set the channel ID and enable them
   only when wanted. Invite the bot to that channel. A localhost report link opens
   only on the computer hosting the application.

OAuth state is user-bound, single-use and expiring. Tokens are encrypted using
AES-256-GCM; refresh tokens rotate under a row lock. Disconnect removes local tokens;
provider-side access can be revoked in that provider's own settings.

Workspace app credentials are stored in `oauth_apps` by migration `003-oauth-apps.sql`.
The authenticated, same-origin `/api/connections/:provider/setup` endpoint saves a
complete credential pair and invalidates outstanding authorizations for that provider.
App changes are serialized with authorization and refused while accounts are connected,
so refresh tokens continue to use the app that issued them. Bootstrap exposes only
readiness and credential source, never either saved value. `keys:reencrypt` rotates
both saved app credentials and connection tokens before the previous key is retired.

Migration `004-connection-setup-checks.sql` stores non-secret, workspace-scoped setup
confirmations. The authenticated same-origin `/api/connections/:provider/setup/progress`
endpoint accepts only the fixed checklist steps `registration`, `redirect`, and
`permissions`. These flags are user confirmations only: they cannot enable OAuth, create
a connection, or grant another workspace access to credentials. Bootstrap includes each
workspace's own checklist. Credentials and connected-account readiness remain separate.

Each token ciphertext (`v2.<key id>.<iv>.<tag>.<data>`) names the key that encrypted it
and is bound, as authenticated data, to its organization, provider and company. A
ciphertext copied into another row does not decrypt. Tokens saved in the earlier
format are still read and are re-encrypted in the new format the next time they are
used. To rotate the key locally: move the current TOKEN_ENCRYPTION_KEY into
TOKEN_ENCRYPTION_PREVIOUS_KEYS (comma-separated), set a new key (`node -e
"console.log(require('crypto').randomBytes(32).toString('base64'))"`), restart the web
app and worker, run `npm run keys:reencrypt`, then clear
TOKEN_ENCRYPTION_PREVIOUS_KEYS and restart again. Cloud installations use
`bash cloud/launch.sh rotate-token-key`, which runs the same steps after a backup.

## Run controls

The API validates entity access and saves a queued row before queue delivery. The
worker reconciles pending rows every three seconds. Request UUIDs prevent duplicate
launches. Concurrency and active-run limits bound load. Cancellation is cooperative:
an already-dispatched upload or Slack message cannot be recalled. External actions
are reserved before dispatch, so interrupted ambiguous actions are not automatically
repeated. Drive/Slack failures leave local results available and add clear warnings.

The agent sees only its instructions and a dataset tool, not provider tokens, shell
commands or accounting writes. Amounts use exact integer cents. Malformed amounts,
duplicate identities, no-data responses and unexpected report structures fail
explicitly. Excel text is protected from formula interpretation. Reports require a
signed-in user. Configure appropriate data retention and backups before real use.

## Development and checks

```powershell
npm ci
npm run typecheck
npm test
npm run build
# With Compose PostgreSQL/Redis running:
npm run db:migrate
npm run worker
# Separate terminal; preview on 8101:
npm run dev
```

Development uses APP_URL=http://localhost:8101 unless explicitly overridden. Register
matching redirect URLs for development OAuth. Do not run host and container workers
with different runner modes against the same queue/database.

/healthz is process liveness. /api/ready checks database schema, Redis and a recent
matching-mode worker heartbeat. PostgreSQL is required even for owner setup.
Tests use PGlite's embedded PostgreSQL engine for lifecycle and tenant isolation.
CI uses real PostgreSQL/Redis in Docker for HTTP end-to-end demo verification.
After starting the local PostgreSQL/Redis services, `node --import tsx scripts/test-stack.ts`
can run the same HTTP test in a separate temporary database and queue on port 8101.
It refuses remote database hosts; Ctrl+C removes its own test database and queue.
This harness never writes to the owner's workspace. Its known fixture password is
for this disposable test only. Transitive minimatch dependencies are pinned to a
patched version through npm overrides; preserve these overrides when updating.
`npm run test:e2e` requires AICC_E2E_DISPOSABLE=1, demo mode, and a fresh ownerless
database. It creates a test owner; never run it on your personal database. Live OAuth
and model execution require credentials and are not proved by synthetic tests.

## Preserved artifact

site/index.html is unchanged, with SHA-256
4996e33ee2d579f1dd0ef067f64e1c8cf2c126d1d8cb835fea167719f4b11fbf.
The original is https://claude.ai/artifact/NaXtRxcQcz5fU8K1LEA5Gs.
`docker compose -f docker-compose.static.yml up -d --build` serves its static copy on
8102. That copy still directs launches to Claude; the Next.js app has its own runtime
and database. Refresh the generated HTML through Claude's artifact tools only.
