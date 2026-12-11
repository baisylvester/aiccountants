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

The original artifact is preserved byte-for-byte in `site/index.html`. Its historical
hosting notes are in [legacy/README-static.md](legacy/README-static.md).
The separate static Compose file serves it on port 8102.
