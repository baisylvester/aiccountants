# Handoff: AIccountants free demo deploy — LIVE on Render

> **Status 2026-12-14: live at https://aiccountants.onrender.com** (Render free web service `srv-dcfk62d6e07s73d1bni0`
> plus free Render Postgres `aiccountants-db`, Oregon, from blueprint `render.yaml` at commit `a4f157d`).
> Verified live: `/healthz` returns ok; `/api/ready` reports ready with database, queue and worker true;
> `/api/bootstrap` reports demo mode with setup required; `/`, `/signup` and `/login` return 200.
> - **Neon dropped:** pasting into the Browser pane didn't work, so the blueprint now uses Render's own free
>   Postgres, and DATABASE_URL is wired by Render. The Neon project `aiccountants` is unused.
> - **First owner:** the setup token is APP_SETUP_TOKEN in the service's Environment tab on Render.
>   The user reads it there; never put it in chat.
> - **Free-tier limits:** the web instance sleeps after 15 idle minutes (about 50 s to wake). The free
>   database **expires 30 days after creation** (around 2027-01-13) unless upgraded or recreated.
> - **Still open (user):** revoke the exposed Anthropic key and the Hugging Face token(s), and reset or delete
>   the Neon project whose password was shown in a screenshot.

> **Update 2026-12-11, later:** the Space could not be created. Hugging Face replied that Docker
> Spaces on free cpu-basic need a **PRO subscription**. Nothing was created on HF. The new target is a
> **Render free web service** running the same `space/Dockerfile`, via `render.yaml` at the repo
> root (Render generates the key and setup token; the user pastes DATABASE_URL in Render's form).
> - **Tests:** the image passed the full smoke test capped at 512 MB / 0.1 CPU (peak about 212 MB),
>   and again with `PORT=10000`, `RENDER_EXTERNAL_URL` and a non-base64 generated key. Data persisted
>   across a restart.
> - **Next:** push `main` to GitHub (needs the user's yes); the user signs in to Render, then
>   **New > Blueprint** with the repo, and pastes the Neon string themselves.
> - **Neon password:** it showed in a chat screenshot. The user must reset it (Neon > Roles >
>   neondb_owner > Reset password) before use.
> - **Exposed HF token:** the Hugging Face token used for the failed deploy is now unused; the user
>   should delete it.
> The sections below describe the earlier HF attempt and still apply to the shared image.

From: Claude Code session, 2026-12-11.
Repo: `C:\Users\PC2\Documents\GitHub\aiccountants-launcher`, remote `origin` =
https://github.com/baisylvester/aiccountants (**public**), branch `main`.
The previous handoff (static launcher image, 2026-12-09) is out of date; it stays in git history.

## Goal

The user wants the app running **fully in the cloud, at no cost, with no payment card**, and a
link they can open. Agreed target: a public **Hugging Face Docker Space** (web app, worker and
Redis in one container) plus a free **Neon** Postgres. **Demo mode only** (synthetic data, no
Anthropic or QuickBooks calls).

Rejected along the way, so don't offer them again: Hetzner and Oracle (both need a card),
Cloudflare-only hosting (the worker needs paid Containers), Railway (trial only), and running it
on this PC (the user wants everything in the cloud). The Cloudflare account has **no domains**,
so the Cloudflare Tunnel mode can't be used yet either.

## State

| Item | Status |
|---|---|
| `space/Dockerfile`, `space/start.sh`, `space/deploy.mjs`, README section | Committed: `969cd4f`, then fix `1ee31d2` |
| Local test of the Space image | **Passed** on 2026-12-11: built `-f space/Dockerfile`, ran against a throwaway `postgres:17-alpine`, `/api/ready` all true, `node scripts/smoke.mjs` passed (all 10 workflows, queue, verification, exports, auth). Test containers removed. |
| Push to GitHub | `969cd4f` and `1ee31d2` are **local only** (`main` is 2 ahead of `origin`). Ask the user before pushing. |
| Neon | Project `aiccountants` created on the user's free plan, AWS US East 1, project id `odd-shape-24361373`. Its database is still empty; the migrations run when the Space starts. |
| Hugging Face Space | **Not created.** The deploy script has never got past the token prompt. |
| Live link | None yet. It will be `https://<hf-username>-aiccountants.hf.space/signup`. |

Earlier commits on `origin/main` from the same day:
- `7662367` hardened token encryption, backups and the agent boundary.
- `d4956d6` added the Cloudflare Tunnel edge to `cloud/`. CI passed for `7662367`; the `d4956d6` run was queued when last checked.

## The blocker, and the next step

`node space/deploy.mjs` failed twice with "That does not look like a Hugging Face token".
1. **Probable cause:** the terminal wraps pasted text in bracketed-paste escape codes, and the
   hidden prompt kept them. Fixed in `1ee31d2`: the prompt now strips escape sequences and
   control characters, and the error says how many characters arrived and whether they start
   with `hf_`.
   The raw-mode prompt also never received Enter in the desktop app's terminal panel, so
   `space/deploy.ps1` now reads both values with PowerShell's masked `Read-Host -AsSecureString`
   and passes them to `deploy.mjs` in process-only environment variables.
2. **Next:** the **user** runs `powershell -ExecutionPolicy Bypass -File C:\Users\PC2\Documents\GitHub\aiccountants-launcher\space\deploy.ps1`
   and pastes, at the masked prompts:
   - a **new** Hugging Face **Write** token (`hf_…`),
   - the Neon connection string (`postgresql://…`; from Neon **Connect**, with pooling turned off).
3. The script creates the public Space, sets the secrets and variables, pushes the code, waits
   until the Space is RUNNING and `/api/ready` reports ready, then prints the link and the
   first-owner setup token **in the user's terminal only**.
4. If it fails, ask the user for the **error line only**; it contains no secrets. Build or runtime
   errors are in the Space's **Logs** tab.
5. After success, check `https://<space-host>/healthz`, `/api/ready` and `/api/bootstrap`
   (expect mode `demo`), then give the user the `/signup` link.

## Credential rules (important)

- The user has pasted credentials into the chat several times: an Anthropic key (`sk-ant-usr-…`,
  twice) and two Hugging Face tokens. **Never use, store or repeat a credential that arrives in
  chat.** Tell the user it is exposed and should be revoked, and point them to the hidden prompt.
  The agent never types tokens into fields or prompts on the user's behalf.
- Exposed and still to revoke **by the user**: the Anthropic key (Anthropic Console → API Keys)
  and both Hugging Face tokens pasted in chat (HF → Settings → Access Tokens).
- `deploy.mjs` keeps the generated `TOKEN_ENCRYPTION_KEY` and `APP_SETUP_TOKEN` in
  `%USERPROFILE%\.aiccountants\aiccountants.json`, outside the repo, so redeploys reuse them.
  Never commit that file or print it into chat.
- The SSH key `C:\Users\PC2\.ssh\aiccountants_vm` (ed25519, no passphrase) was made for a VM
  plan that was dropped. It is unused, and deleting it is up to the user.

## How the Space build works (for debugging)

- **What the script pushes:** `deploy.mjs` runs `git archive HEAD`, so only committed files go
  up. It adds a Space card `README.md` (`sdk: docker`, `app_port: 7860`) and copies
  `space/Dockerfile` to the root. It force-pushes to `huggingface.co/spaces/<user>/aiccountants`.
  The token travels in an `http.extraHeader` taken from the environment, never on the command line.
- **Startup (`start.sh`):**
  - checks that the `DATABASE_URL`, `TOKEN_ENCRYPTION_KEY` and `APP_SETUP_TOKEN` secrets exist,
  - sets `APP_URL` from the variable, or else from `https://$SPACE_HOST`,
  - starts Redis on 127.0.0.1 with a new password each boot and no persistence,
  - runs `scripts/migrate.ts`, then the worker and Next on port 7860,
  - exits on the first process death so the Space restarts.
- **Client IP:** `TRUST_PROXY_CLIENT_IP` stays off, because the host doesn't set
  `X-AICC-Client-IP`. Per-email lockout still applies.
- **Embedding:** the app sends `X-Frame-Options: DENY` and `frame-ancestors 'none'`, so the
  embedded view on huggingface.co stays blank. Use the direct `*.hf.space` address. Don't
  loosen these headers.
- **Free-tier limits:** the Space sleeps after about 48 hours idle. Neon's free compute scales
  to zero, so the first request can be slow.

## Out of scope / don't

- Don't switch to live mode, add `ANTHROPIC_API_KEY`, or connect QuickBooks on this host. It's
  for the demo only, because it lacks the VM stack's isolation and sealed backups.
- Don't create paid resources, accounts or billing, or push to GitHub, without the user's explicit yes.
- The production path stays `cloud/launch.sh` on a VM (Caddy or Cloudflare Tunnel), once the
  user has a paid host and, for the tunnel, a domain on Cloudflare.

## Done means

The user has a working `https://…hf.space/signup` link, created the first owner with the setup
token from their terminal, and a demo review runs end to end. The user has also been reminded to
revoke the exposed keys.
