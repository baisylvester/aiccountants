#!/usr/bin/env bash
# Starts Redis (loopback only), applies migrations, then runs the worker and the web app.
# If any process exits, the container exits so the Space restarts it.
set -Eeuo pipefail
umask 077
cd /app
for name in DATABASE_URL TOKEN_ENCRYPTION_KEY APP_SETUP_TOKEN; do
  [[ -n "${!name:-}" ]] || { echo "Missing Space secret: $name. Run space/deploy.mjs again." >&2; exit 1; }
done
# Public address: explicit APP_URL, else what the host provides (Render, then Hugging Face).
if [[ -z "${APP_URL:-}" && -n "${RENDER_EXTERNAL_URL:-}" ]]; then export APP_URL="${RENDER_EXTERNAL_URL%/}"; fi
if [[ -z "${APP_URL:-}" && -n "${SPACE_HOST:-}" ]]; then export APP_URL="https://${SPACE_HOST}"; fi
[[ -n "${APP_URL:-}" ]] || { echo 'Set APP_URL (the public https:// address of this app).' >&2; exit 1; }
# Hosts that generate secrets (Render's generateValue) don't promise a 32-byte base64 key, so
# any other value is turned into one with SHA-256. Same input, same key, on every boot.
TOKEN_ENCRYPTION_KEY="$(node -e "const v=process.env.TOKEN_ENCRYPTION_KEY;const b=Buffer.from(v,'base64');process.stdout.write(/^[A-Za-z0-9+/]{43}=$/.test(v)&&b.length===32?v:require('crypto').createHash('sha256').update('aicc-token-key:'+v).digest('base64'))")"
export TOKEN_ENCRYPTION_KEY
export RUNNER_MODE="${RUNNER_MODE:-demo}"
# The host's proxy does not set the trusted client-address header, so per-address
# sign-in limits stay off; per-email lockout still applies.
unset TRUST_PROXY_CLIENT_IP

# Queue state is disposable: Redis keeps nothing on disk and gets a new password each boot.
export REDISCLI_AUTH
REDISCLI_AUTH="$(node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))")"
redis_conf="$(mktemp /tmp/redis-XXXXXX.conf)"
printf 'bind 127.0.0.1\nport 6379\nprotected-mode yes\nrequirepass %s\nsave ""\nappendonly no\ndir /tmp\nmaxmemory 256mb\nmaxmemory-policy noeviction\n' "$REDISCLI_AUTH" >"$redis_conf"
redis-server "$redis_conf" &
for _ in $(seq 1 50); do redis-cli -h 127.0.0.1 ping 2>/dev/null | grep -q PONG && break; sleep 0.2; done
rm -f -- "$redis_conf"
export REDIS_URL="redis://:${REDISCLI_AUTH}@127.0.0.1:6379"
unset REDISCLI_AUTH

node --import tsx scripts/migrate.ts
node --import tsx worker/index.ts &
(cd web && PORT="${PORT:-7860}" HOSTNAME=0.0.0.0 exec node server.js) &
echo "AIccountants is starting at ${APP_URL} (${RUNNER_MODE} mode)."
wait -n
echo 'A service stopped; exiting so the Space restarts.' >&2
exit 1
