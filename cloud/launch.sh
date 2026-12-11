#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
ENV_FILE="$ROOT/cloud/cloud.env"
COMPOSE=(docker compose --project-name aiccountants-cloud --env-file "$ENV_FILE" -f "$ROOT/cloud/compose.yml")
EDGE_SERVICES=(proxy)
TOOLS_IMAGE=node:24-bookworm-slim
helper() {
  # -e NAME passes the value from this shell only when set (legacy backup recovery), never via argv.
  docker run --rm -i --user "$(id -u):$(id -g)" -e AICC_BACKUP_KEY \
    --mount "type=bind,src=$ROOT,dst=/project" --workdir /project \
    "$TOOLS_IMAGE" node cloud/config.mjs "$@"
}
compose() { "${COMPOSE[@]}" "$@"; }
# EDGE=cloudflare-tunnel adds the cloudflared service and drops Caddy's public ports.
select_edge() {
  if [[ "$(sed -n 's/^EDGE=//p' "$ENV_FILE")" == cloudflare-tunnel ]]; then
    COMPOSE+=(-f "$ROOT/cloud/compose.tunnel.yml"); EDGE_SERVICES=(proxy cloudflared)
  fi
}
# Reads a secret at a hidden prompt (or from a pipe) and hands it to the helper on stdin.
set_secret() {
  local value
  if [[ -t 0 ]]; then read -rsp "Paste $1 (input hidden), then press Enter: " value; echo >&2; else value="$(cat)"; fi
  printf '%s' "$value" | helper set-secret "$1"
}
preflight() {
  command -v docker >/dev/null || { echo 'Install Docker Engine and the Compose plugin first.' >&2; exit 1; }
  docker info >/dev/null 2>&1 || { echo 'Docker is unavailable to this user. Start Docker or use your authorized Docker account.' >&2; exit 1; }
  docker compose version >/dev/null
}
diagnostics() {
  mkdir -p cloud/diagnostics
  local target="cloud/diagnostics/$(date -u +%Y%m%dT%H%M%SZ).log"
  { compose ps --all; compose logs --no-color --tail 100 launcher worker postgres redis "${EDGE_SERVICES[@]}"; } >"$target" 2>&1 || true
  echo "Deployment stopped. Private diagnostics saved in $target. Existing volumes were preserved." >&2
}
backup() (
  mkdir -p cloud/backups
  local temporary target
  temporary="$(mktemp -d "$ROOT/cloud/.backup-XXXXXXXX")"
  trap 'rm -f -- "$temporary/database.dump" "$temporary/cloud.env"; rmdir -- "$temporary"' EXIT
  target="backups/$(date -u +%Y%m%dT%H%M%SZ)-${RANDOM}.aiccbackup"
  compose exec -T postgres pg_dump -U aicc_admin -d aiccountants -Fc >"$temporary/database.dump"
  compose exec -T postgres pg_restore --list <"$temporary/database.dump" >/dev/null
  cp "$ENV_FILE" "$temporary/cloud.env"
  tar -C "$temporary" -cf - database.dump cloud.env | helper seal "$target"
  echo "Created authenticated encrypted database/config backup: cloud/$target"
)
usage() {
  cat <<'TEXT'
AIccountants Linux VM launcher
  bash cloud/launch.sh init --domain YOUR_DOMAIN --email YOUR_EMAIL [--mode demo|live]
  bash cloud/launch.sh init --domain YOUR_DOMAIN --edge cloudflare-tunnel [--mode demo|live]
  bash cloud/launch.sh set-secret NAME  Enter CLOUDFLARE_TUNNEL_TOKEN, ANTHROPIC_API_KEY or a
                                       provider client secret at a hidden prompt
  bash cloud/launch.sh deploy --build   Build on this VM and launch/update
  bash cloud/launch.sh deploy --pull    Pull configured release images and launch/update
  bash cloud/launch.sh deploy --loaded  Launch app images previously imported with docker load
  bash cloud/launch.sh check           Validate private configuration and Compose
  bash cloud/launch.sh status          Show services and verify the public HTTPS app
  bash cloud/launch.sh logs            Show recent private service logs
  bash cloud/launch.sh backup          Seal a database/config snapshot to the backup public key
  bash cloud/launch.sh open-backup INPUT OUTPUT.tar < backup-private-key.pem
                                       Authenticate/decrypt for manual recovery
                                       (legacy backups: set AICC_BACKUP_KEY instead)
  bash cloud/launch.sh migrate-backup-key  Replace a VM-stored backup key with a public key
  bash cloud/launch.sh rotate-token-key    Back up, rotate the OAuth token key, re-encrypt
  bash cloud/launch.sh token           Print the local owner-registration token
  bash cloud/launch.sh stop            Stop services, retaining persistent volumes
TEXT
}
command="${1:-help}"; shift || true
case "$command" in
  help|-h|--help) usage; exit 0;;
esac
preflight
if [[ "$command" == init ]]; then helper init "$@"; exit; fi
[[ -f "$ENV_FILE" ]] || { echo 'Run init first. Do not copy your local .env to a fresh cloud installation.' >&2; exit 1; }
select_edge
case "$command" in
  check) helper check; compose config --quiet;;
  token) helper value APP_SETUP_TOKEN;;
  set-secret) [[ $# == 1 ]] || { usage; exit 1; }; set_secret "$1";;
  status) compose ps --all; helper probe;;
  logs) compose logs --no-color --tail 100;;
  stop) compose stop;;
  backup) helper check; backup;;
  open-backup) [[ $# == 2 ]] || { usage; exit 1; }; helper open "$1" "$2";;
  migrate-backup-key) helper migrate-backup-key;;
  rotate-token-key)
    [[ $# == 0 ]] || { usage; exit 1; }
    [[ -n "$(compose ps --status running -q worker)" ]] || { echo 'Deploy and start the application before rotating its token key.' >&2; exit 1; }
    trap diagnostics ERR
    helper check
    backup
    # 1. New key encrypts, old key still decrypts. 2. Re-encrypt every row. 3. Drop the old key.
    helper rotate-token-key
    compose up -d --no-build --wait --wait-timeout 240 worker launcher
    compose run --rm --no-deps worker npm run keys:reencrypt
    helper retire-token-keys
    compose up -d --no-build --wait --wait-timeout 240 worker launcher
    helper probe
    echo 'Token key rotated. The pre-rotation backup holds the old key; keep it until you no longer need that restore point.'
    ;;
  deploy)
    [[ $# == 1 && ( "$1" == --build || "$1" == --pull || "$1" == --loaded ) ]] || { usage; exit 1; }
    trap diagnostics ERR
    helper check
    compose config --quiet
    if [[ "$1" == --build ]]; then
      helper release --local
      compose build launcher worker
      compose pull postgres redis "${EDGE_SERVICES[@]}"
    elif [[ "$1" == --pull ]]; then
      compose pull launcher worker postgres redis "${EDGE_SERVICES[@]}"
    else
      compose pull postgres redis "${EDGE_SERVICES[@]}"
    fi
    # Pause writers and save the old database before any new migration executes.
    if [[ -n "$(compose ps --status running -q postgres)" ]]; then
      compose stop "${EDGE_SERVICES[@]}" launcher worker
      backup
    fi
    compose up -d --wait --wait-timeout 120 postgres redis
    compose run --rm --no-deps migrate
    compose up -d --no-build --wait --wait-timeout 240 worker launcher "${EDGE_SERVICES[@]}"
    helper probe
    echo 'Launch completed. Retrieve the first-owner token locally with: bash cloud/launch.sh token'
    ;;
  *) usage; exit 1;;
esac
