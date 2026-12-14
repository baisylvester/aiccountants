# AIccountants cloud launch - existing Linux VM

This release targets one existing Linux VM with Docker Engine and Docker Compose.
It runs Caddy (automatic HTTPS), Next.js, the persistent Claude worker, PostgreSQL 17,
and password-protected Redis. PostgreSQL and Redis have no published host ports.
The cloud stack has its own project and volumes; it does not change the local stack.

The supplied source archive is ready to build on the VM. It does not contain built
images, credentials, an account, or a database. The manual cloud-release workflow
can additionally produce importable app images. No registry or cloud account is
created and no automatic deployment is configured.

## Prerequisites

- An existing Linux VM, ideally Ubuntu/Debian, with at least 2 vCPU / 4 GiB RAM for
  the supplied limits and on-VM build. The Claude SDK needs a continuously running
  worker; this is not a static-site deployment. Leave space for images and backups.
- Docker Engine and Compose v2.24.4+ (the CI override uses `!override`). Your login
  account must already have approved Docker access. Host Node.js is not needed.
- A public domain/subdomain whose A record points to the VM. Any AAAA record must
  also reach this VM. Open inbound TCP 80 and 443 in the VM and cloud firewalls.
  Preserve your authorized SSH access. The launcher does not change firewalls/IAM.
- Outbound access for image downloads, certificate issuance, and enabled providers.
- Keep the deployment directory owned by the operator, outside any web-served folder.

## First launch - synthetic demo

Upload the source archive and its checksum file through your existing SSH access.
Verify its checksum, then extract into a dedicated directory:

```bash
sha256sum --check SHA256SUMS.txt
mkdir -p aiccountants
tar -xzf AIccountants-Cloud-0.4.0.tar.gz -C aiccountants
cd aiccountants
bash cloud/launch.sh init --domain YOUR_PUBLIC_DOMAIN --email YOUR_CONTACT_EMAIL --mode demo
bash cloud/launch.sh check
bash cloud/launch.sh deploy --build
```

Replace the two uppercase placeholders. Do not use example.com or an IP address.
The first command generates `cloud/cloud.env` with independent random service
passwords, registration token, token-encryption key, and the public half of a
backup key pair. It refuses to overwrite existing configuration. It also writes
`cloud/backup-private-key.pem`, the only key that can open backups: copy it to a
password manager or another machine, then remove it from the VM (`shred -u
cloud/backup-private-key.pem`). `check` warns while it is still there. The VM can
create backups but cannot decrypt them. Never paste cloud.env or the key into chat.

Installations created before this change keep a symmetric BACKUP_ENCRYPTION_KEY in
cloud.env, and `check` refuses them until you run `bash cloud/launch.sh
migrate-backup-key`. That writes a new private key plus `cloud/backup-legacy-key.txt`
(the old key, still needed for older backups); move both off the VM.

Open `https://YOUR_PUBLIC_DOMAIN/signup`. In your private VM terminal run:

```bash
bash cloud/launch.sh token
```

Use that installation token to create your own email/password account. The token
is sensitive and reusable for separate workspaces. Do not distribute it as a team
invitation. Each account gets a separate workspace; the ten accounting team members
are AI roles. In demo mode, new accounts receive a synthetic entity and all ten roles
can run without paid API or accounting calls.

Successful deployment verifies TLS, the expected web version, a recent worker
heartbeat for the same release/mode, database/queue readiness, and signup/sign-in
pages. HTTPS verification is never bypassed. On failure the script stops and saves
private diagnostics in `cloud/diagnostics/`; it never deletes persistent volumes.

## Alternative: Cloudflare Tunnel (no open ports)

Cloudflare serves HTTPS for the domain, and a `cloudflared` container dials out
from the VM to Cloudflare. The VM needs no inbound ports (keep only your SSH access)
and no A record. Caddy stays inside the stack to limit request bodies and to pass
Cloudflare's `CF-Connecting-IP` on as the trusted client address. Cloudflare's edge
always overwrites that header, so the per-address sign-in limits keep working.

Requirements: the domain's DNS is on Cloudflare (a free plan is enough).

1. In the Cloudflare dashboard open **Zero Trust > Networks > Tunnels**, create a
   *Cloudflared* tunnel, and copy the token from its install command (the long
   value after `--token`). Do not run that install command on the VM.
2. Add a **public hostname** to the tunnel: your subdomain, service type `HTTP`,
   URL `proxy:80`. Cloudflare creates the DNS record for it.
3. On the VM:

```bash
bash cloud/launch.sh init --domain YOUR_PUBLIC_DOMAIN --edge cloudflare-tunnel --mode demo
bash cloud/launch.sh set-secret CLOUDFLARE_TUNNEL_TOKEN   # paste at the hidden prompt
bash cloud/launch.sh check
bash cloud/launch.sh deploy --build
```

`set-secret` also takes ANTHROPIC_API_KEY, QBO_CLIENT_SECRET, GOOGLE_CLIENT_SECRET
and SLACK_CLIENT_SECRET, so secrets never appear in shell history or process lists.
Everything else (backups, token, rotation, updates) works the same as with Caddy.
In Cloudflare, leave Rocket Loader and Email Address Obfuscation off for this host:
they inject scripts that the app's Content Security Policy blocks. The
`cloudflared` image defaults to `latest`; to pin it, add CLOUDFLARED_IMAGE=cloudflare/cloudflared:TAG
to cloud.env. To switch an existing Caddy install, set
EDGE=cloudflare-tunnel in cloud.env, add the token, and deploy again.

## Use prebuilt app images

If a release includes the matching image archive, import it before deployment:

```bash
docker load --input AIccountants-Images-0.4.0.tar.gz
bash cloud/launch.sh deploy --loaded
```

These images must match the VM architecture. The manual CI workflow produces
linux/amd64 images; build on the VM for ARM64. Infrastructure images still download.
For an already approved registry, set WEB_IMAGE_REF and WORKER_IMAGE_REF in cloud.env
to exact matching release tags or digests and use `deploy --pull`. Do not use latest.
Set AICC_RELEASE to the actual application version in those images. Authenticate
with the registry through your normal secure Docker login, outside the repository.

## Enable live financial reviews

Edit cloud/cloud.env locally on the VM. Keep literal values without spaces, quotes,
`$`, `#`, or backslashes; the validator rejects interpolation and ambiguous quoting.

1. Set RUNNER_MODE=live, ANTHROPIC_API_KEY, QBO_CLIENT_ID, and QBO_CLIENT_SECRET.
   The launch check refuses live mode without these values. API usage is billed to
   your existing provider account. Review the per-run budget/time limits first.
2. Keep QBO_ENVIRONMENT=sandbox for test books; choose production deliberately for
   real books. Configure optional Google/Slack client credentials only if needed.
3. Register provider redirects using the exact HTTPS domain:
   - `https://YOUR_PUBLIC_DOMAIN/api/connections/quickbooks/callback`
   - `https://YOUR_PUBLIC_DOMAIN/api/connections/google/callback`
   - `https://YOUR_PUBLIC_DOMAIN/api/connections/slack/callback`
4. Re-run `deploy --build` (or the matching --loaded/--pull option), sign in, connect
   QuickBooks in Connections & setup, and map the entity's exact company/currency.
5. Run a review. Optional Drive archives and Slack report-link notifications require
   their configured OAuth apps and user authorization. Notifications default off.

Secrets go only to services that need them. The runtime database user has data
access, not schema-creation/superuser privileges; the migration user is separate.
The proxy overwrites the trusted client-address header; cloud authentication uses
per-address rate limits in addition to existing per-email login limits. Do not
publish the launcher port directly or enable TRUST_PROXY_CLIENT_IP behind an
untrusted proxy. Containers enforce resource limits and the app has a read-only root
filesystem with temporary writable storage. The proxy limits request body size.

## Updates and operations

```bash
bash cloud/launch.sh status
bash cloud/launch.sh logs
bash cloud/launch.sh backup
bash cloud/launch.sh stop
```

For an update, replace source files with a verified new release while retaining
cloud/cloud.env and volumes. The source packager excludes that private file. Run
deploy --build. It builds before stopping services, selects the source version,
pauses app writers, encrypts a database/config snapshot, starts data services, runs
migrations once, then waits for the worker/web app and verifies the public endpoint.
Expect brief downtime. For --pull/--loaded updates, select the desired AICC_RELEASE
and image references first. A failed update preserves data and diagnostics; it does
not automatically roll back database changes. Returning to an older image is safe
only with a compatible schema or a deliberate restore of the prior database.

Backups use PostgreSQL custom-format dumps sealed to BACKUP_PUBLIC_KEY (X25519 key
agreement, HKDF-SHA256, AES-256-GCM authenticated encryption). They include cloud.env
so the token encryption keys can be recovered. Only the off-VM private key opens
them; losing it makes the backups unusable. A compromised VM cannot read earlier
backups. Copy encrypted backups off the VM (for example with `rclone copy
cloud/backups remote:aiccountants-backups` or `scp`), and configure retention and
regular scheduling with your existing operations system. The launcher does not
silently create a cron job. Backups exclude Redis and Caddy certificates; the
database records queued runs, and the worker can redispatch them. Caddy can obtain
replacement certificates.

## Rotating the OAuth token key

Saved QuickBooks, Google and Slack tokens are encrypted with TOKEN_ENCRYPTION_KEY and
bound to their organization, provider and company, so a ciphertext copied to another
row fails to decrypt. To rotate the key (yearly, after staff changes, or after any
suspected exposure of cloud.env):

```bash
bash cloud/launch.sh rotate-token-key
```

It takes a backup, makes a new current key while keeping the old one in
TOKEN_ENCRYPTION_PREVIOUS_KEYS for decryption only, restarts the app, and re-encrypts
every saved connection in one transaction. Only then does it remove the old key and
restart again. If any connection cannot be decrypted, nothing is re-encrypted, the old
key stays configured, and the connection IDs are reported. Expect two brief restarts.

## Deliberate manual recovery

Bring the backup private key to the machine doing the recovery; a newly generated key
cannot decrypt an old backup. `open-backup` reads the key from standard input, so it
is never stored in the project folder. It takes paths relative to cloud/,
authenticates the encrypted file, and refuses to overwrite its output:

```bash
bash cloud/launch.sh open-backup backups/YOUR_FILE.aiccbackup recovery.tar < /secure/path/backup-private-key.pem
mkdir -m 700 cloud/recovery
tar -xf cloud/recovery.tar -C cloud/recovery
```

Backups made before `migrate-backup-key` use the old symmetric format. Open them with
the original key in the environment instead (the leading space keeps it out of shell
history in most shells):

```bash
 AICC_BACKUP_KEY="$(cat /secure/path/backup-legacy-key.txt)" bash cloud/launch.sh open-backup backups/OLD.aiccbackup recovery.tar
```

Recovery files are now plaintext and private. Inspect cloud/recovery/cloud.env;
recover its TOKEN_ENCRYPTION_KEY together with the matching database. Stop app
writers, take another backup if any data must be preserved, then use pg_restore
against the intended database. A typical operator-controlled restore is:

```bash
docker compose --env-file cloud/cloud.env -f cloud/compose.yml stop proxy launcher worker
docker compose --env-file cloud/cloud.env -f cloud/compose.yml exec -T postgres \
  pg_restore -U aicc_admin -d aiccountants --role=aicc_migrator --clean --if-exists --no-owner < cloud/recovery/database.dump
```

This replaces data in that cloud database. It is intentionally not automated by the
launcher. Do not import the old host's database passwords over a running deployment
without also rotating the actual database roles. Restored tables must belong to the
migration role and have runtime grants; use `--role=aicc_migrator` with the admin
connection when restoring so default privileges apply. Re-run the chosen release's
migrations/startup checks, then test login, an existing report, and a demo run.
Remove plaintext recovery material once verification is complete. A backup is not
a tested disaster-recovery plan until a restoration drill has passed.

## Scope and verification

This package adds a launch baseline, not every security recommendation from the
security report. MFA/passkeys, single-use invitations, human membership/RBAC, RLS,
scheduled offsite backups, and an independent penetration test remain separate work.
Financial posting/invoice sending remain human-reviewed drafts. Live OAuth/model
execution and public certificate issuance need actual credentials and DNS and must
be verified on the destination VM. Local demo tests cannot establish those results.

References: [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https),
[Docker startup order](https://docs.docker.com/compose/how-tos/startup-order/),
[Compose service configuration](https://docs.docker.com/reference/compose-file/services/),
[PostgreSQL 17 pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html).

## Free demo hosting: Render (free web service + free Postgres)

`render.yaml` deploys the single-container demo image (`space/Dockerfile`) as a free Render
web service with a free Render Postgres. Render generates TOKEN_ENCRYPTION_KEY and
APP_SETUP_TOKEN and wires DATABASE_URL itself, so nothing secret is typed. The web instance
has 512 MB (the stack peaks near 215 MB) and sleeps after 15 idle minutes; the free database
expires 30 days after creation. Demo data only.

1. Push this repository to GitHub, then in Render choose **New > Blueprint** and pick the repo
   (or open `https://render.com/deploy?repo=<repo URL>`), and click **Deploy Blueprint**.
2. The app runs at the service's `https://<name>.onrender.com` address.
3. Read APP_SETUP_TOKEN in the service's **Environment** tab and use it at `/signup`.
4. RUNNER_MODE is managed in the dashboard (`sync: false`) and defaults to `demo`. To try live
   mode against a QuickBooks **sandbox**, set RUNNER_MODE=live, ANTHROPIC_API_KEY and the provider
   client IDs and secrets there, registering `https://<name>.onrender.com/api/connections/<provider>/callback`
   with each provider. Keep real client books on the VM deployment.

## Free demo hosting: Hugging Face Space + Neon (now needs HF PRO)

Hugging Face started requiring a PRO subscription for Docker Spaces on free hardware in
December 2026, so this path is no longer free.

For a no-cost **demo** (synthetic data only), `space/` packs the web app, the worker
and a loopback-only Redis into one container for a Hugging Face Docker Space, with
PostgreSQL on a free Neon project. It has none of the VM stack's service isolation,
separate database roles or sealed backups, and the Space sleeps after about 48 hours
without visitors. Do not use it for real client books.

1. Create a free Neon project and copy its connection string (Connect > Node.js).
2. Create a Hugging Face access token with **write** access.
3. Commit your changes, then run in an interactive terminal:

```bash
node space/deploy.mjs            # add --space NAME for another Space, --set-database to replace the DB
```

The script asks for both values at hidden prompts, creates a public Docker Space,
stores the database URL, a generated token-encryption key and a setup token as Space
secrets, pushes the committed source, waits for the build, and prints the
`https://<user>-aiccountants.hf.space/signup` address. The generated key and setup
token are kept in `~/.aiccountants/<space>.json` so redeploys reuse them. Open the
app at its own address: the framed view on huggingface.co is blocked on purpose.
