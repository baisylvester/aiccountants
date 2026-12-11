#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
ENV_FILE="$ROOT/cloud/cloud.env"
COMPOSE=(docker compose --project-name aiccountants-cloud --env-file "$ENV_FILE" -f "$ROOT/cloud/compose.yml")
TOOLS_IMAGE=node:24-bookworm-slim
helper() {
  docker run --rm -i --user "$(id -u):$(id -g)" \
    --mount "type=bind,src=$ROOT,dst=/project" --workdir /project \
    "$TOOLS_IMAGE" node cloud/config.mjs "$@"
}
compose() { "${COMPOSE[@]}" "$@"; }
preflight() {
  command -v docker >/dev/null || { echo 'Install Docker Engine and the Compose plugin first.' >&2; exit 1; }
  docker info >/dev/null 2>&1 || { echo 'Docker is unavailable to this user. Start Docker or use your authorized Docker account.' >&2; exit 1; }
  docker compose version >/dev/null
}
diagnostics() {
  mkdir -p cloud/diagnostics
  local target="cloud/diagnostics/$(date -u +%Y%m%dT%H%M%SZ).log"
  { compose ps --all; compose logs --no-color --tail 100 launcher worker postgres redis proxy; } >"$target" 2>&1 || true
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
  bash cloud/launch.sh deploy --build   Build on this VM and launch/update
  bash cloud/launch.sh deploy --pull    Pull configured release images and launch/update
  bash cloud/launch.sh deploy --loaded  Launch app images previously imported with docker load
  bash cloud/launch.sh check           Validate private configuration and Compose
  bash cloud/launch.sh status          Show services and verify the public HTTPS app
  bash cloud/launch.sh logs            Show recent private service logs
  bash cloud/launch.sh backup          Encrypt a database/config snapshot
  bash cloud/launch.sh open-backup INPUT OUTPUT.tar  Authenticate/decrypt for manual recovery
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
case "$command" in
  check) helper check; compose config --quiet;;
  token) helper value APP_SETUP_TOKEN;;
  status) compose ps --all; helper probe;;
  logs) compose logs --no-color --tail 100;;
  stop) compose stop;;
  backup) helper check; backup;;
  open-backup) [[ $# == 2 ]] || { usage; exit 1; }; helper open "$1" "$2";;
  deploy)
    [[ $# == 1 && ( "$1" == --build || "$1" == --pull || "$1" == --loaded ) ]] || { usage; exit 1; }
    trap diagnostics ERR
    helper check
    compose config --quiet
    if [[ "$1" == --build ]]; then
      helper release --local
      compose build launcher worker
      compose pull postgres redis proxy
    elif [[ "$1" == --pull ]]; then
      compose pull launcher worker postgres redis proxy
    else
      compose pull postgres redis proxy
    fi
    # Pause writers and save the old database before any new migration executes.
    if [[ -n "$(compose ps --status running -q postgres)" ]]; then
      compose stop proxy launcher worker
      backup
    fi
    compose up -d --wait --wait-timeout 120 postgres redis
    compose run --rm --no-deps migrate
    compose up -d --no-build --wait --wait-timeout 240 worker launcher proxy
    helper probe
    echo 'Launch completed. Retrieve the first-owner token locally with: bash cloud/launch.sh token'
    ;;
  *) usage; exit 1;;
esac
