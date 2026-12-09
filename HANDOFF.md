# Handoff: AIccountants launcher — Docker image and cloud deploy

For: Codex. From: Claude Code session, 2026-12-09.
Working folder: `C:\Users\PC2\Documents\GitHub\aiccountants-launcher` (not yet a git repo).

## Context you need

- The launcher is a **Claude artifact**: https://claude.ai/artifact/NaXtRxcQcz5fU8K1LEA5Gs
  (slug `aebe7dab-2e7f-44ae-bc38-114d2b4cb240`). That live page is the only place agents
  can be launched. It gets the Claude Code Remote connector, its database (run history,
  photos, task IDs) and desktop-app install from claude.ai's `window.claude` runtime.
- This folder is a **static copy** of that page for cloud hosting. Off claude.ai the page
  shows "Not connected" and an **Open in Claude ↗** button linking to the live artifact.
  That is the intended behaviour. Do not try to make the hosted copy launch agents, call
  connectors, or fake `window.claude`.
- `site/index.html` is byte-identical to artifact version `1796788090-d76a`
  (sha256 starts `4996e33ee2d579f1`, 199,959 bytes). Treat it as generated: do not edit it
  by hand. Changes to the page are made on the artifact, then copied here.

## What already exists (verified)

| File | Purpose |
|---|---|
| `Dockerfile` | `nginxinc/nginx-unprivileged:1.27-alpine`, non-root, listens on **8080**, HEALTHCHECK on `/healthz` |
| `nginx.conf` | SPA fallback to `index.html`, gzip, `no-cache`, nosniff / Referrer-Policy / X-Frame-Options, `/healthz` → `ok` |
| `docker-compose.yml` | Local run, host port **8100** → 8080 (8099 is taken by another local server; leave it alone) |
| `.dockerignore` | Allow-list: Dockerfile, nginx.conf, site/ |
| `README.md` | Run and deploy notes |

Verified on 2026-12-09: `docker compose up -d --build` succeeds; `GET /` → 200, 199,959 B;
`GET /healthz` → `ok`; headers present; in a browser the page shows "Not connected" with
the Open in Claude link visible and no console errors. Container `aiccountants-launcher`
is currently running.

## Tasks for you

1. **Put it under version control.**
   - `git init`, add a `.gitignore` (OS/editor junk only), commit all files with a clear message.
   - Ask the user before creating or pushing to any remote. Do not choose a GitHub org/repo name yourself.
2. **Re-verify the image** from a clean build: `docker compose build --no-cache`, `docker compose up -d`,
   then check `http://localhost:8100/` (200, same byte size as `site/index.html`) and `/healthz` (`ok`).
   Confirm `docker inspect` shows a healthy status after ~30 s.
3. **Deploy to the cloud — only after the user names the target.** Ask which provider
   (e.g. Google Cloud Run, Azure Container Apps, AWS App Runner/ECS, Fly.io) and which
   project/registry/region. Then:
   - Build and tag for that registry, push, deploy with container port **8080**, public HTTP,
     min instances 0–1, a small memory size (128–256 MiB is plenty).
   - Set the platform health check to `GET /healthz`.
   - Report the public URL and confirm it serves the page and the Open in Claude link.
   - Do not create billing accounts, new cloud projects, or IAM changes without the user's explicit yes.
   - Never put credentials in the repo, the Dockerfile, or the handoff.
4. *(Optional, ask first)* Add a CI workflow that builds the image on push and runs the
   `/healthz` check. No deploy step unless the user asks for one.

## Out of scope for Codex (needs Claude with the artifact tools, or the user)

- Updating `site/index.html` from the artifact: needs Claude's artifact `read_file` tool.
  When the artifact changes, the user asks Claude to refresh the copy, then you rebuild.
- Anything about agents actually running: Claude Code Remote task creation, connector
  permissions, QuickBooks/Slack connectors, real entity names in the Entity dropdown.
- Ten obsolete cloud scheduled tasks created over the HTTP API on 2026-12-09
  (names end "- AIccountants launcher"; e.g. `trig_01UxkhbJVJ2vT1XRGzNLfK46`) cannot be
  fired by the page. The user removes them under Routines at claude.ai/code. Don't touch them.

## Open status (for the user, not blocking you)

- First real launch (Connie, the Controller) from the live artifact has not been confirmed
  yet. The page now creates each agent's task on that agent's first Run.
- QuickBooks and Slack are not connected to the account, so agent runs will stop at those steps.

## Done means

- Folder is a git repo with one clean commit (and a remote only if the user approved one).
- Clean rebuild verified locally (page 200 + `/healthz` ok + container healthy).
- If the user named a cloud target: deployed, public URL reported, health check passing.
- A short report to the user listing exactly what was created (repo, image tag, service, URL).
