# AIccountants launcher (Docker)

A static copy of the AIccountants launcher, served by nginx, ready for any
container host (Cloud Run, Azure Container Apps, ECS, Fly.io, a VM).

**Important:** agents can only be launched from the live Claude artifact,
https://claude.ai/artifact/NaXtRxcQcz5fU8K1LEA5Gs. The page gets its
Claude Code Remote connector, run history and photos from claude.ai, which a
self-hosted copy can't provide. Hosted here, it shows "Not connected" and an
**Open in Claude** button that takes people to the live launcher.

## Run locally

```powershell
docker compose up -d --build
```

Open http://localhost:8100. Health check: http://localhost:8100/healthz.

## Deploy to the cloud

The container listens on port **8080** and runs as a non-root user.

```powershell
docker build -t <registry>/aiccountants-launcher:latest .
docker push <registry>/aiccountants-launcher:latest
```

Then point your host at that image with container port 8080.

## Updating the page

`site/index.html` is a copy of the artifact. After the artifact changes, ask
Claude to download the latest version into `site/index.html`, then rebuild.

## Verify a clean local build

From PowerShell in this folder:

```powershell
.\scripts\Verify-Local.ps1
```

This rebuilds without cache, starts the existing Compose service, waits for a
healthy container, and checks that port 8100 serves the exact source HTML and
`/healthz` returns `ok`. It leaves the local service running.

## CI

`.github/workflows/docker-check.yml` builds the image and checks container health,
`/healthz`, exact page content, and the Claude artifact link on pushes and pull
requests. It can also run manually. It has no image push or deployment step.
The workflow is stored locally until a GitHub remote is approved and added.
