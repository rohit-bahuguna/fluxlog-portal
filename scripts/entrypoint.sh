#!/usr/bin/env bash
#
# QBH Monitoring Portal container bootstrap
#
# Databases are installed & provisioned on the HOST by scripts/start.sh.
# This script only waits for them to be reachable (the container often starts
# before the host DB services finish booting), then starts the app.

set -e

MYSQL_HOST="${MYSQL_HOST:-localhost}"
MYSQL_PORT="${MYSQL_PORT:-3306}"

CH_HOST=localhost
CH_PORT=8123
if [ -n "${CLICKHOUSE_HOST:-}" ]; then
  CH_URL="${CLICKHOUSE_HOST#*://}"
  CH_HOST="${CH_URL%%[:/]*}"
  CH_PORT="${CH_URL##*:}"
  CH_PORT="${CH_PORT%%/*}"
  case "$CH_PORT" in *[!0-9]*) CH_PORT=8123 ;; esac
fi

log() { echo "[entrypoint] $*"; }

wait_tcp() {  # $1 host, $2 port, $3 name, $4 timeout (s)
  local waited=0
  until (echo > "/dev/tcp/$1/$2") >/dev/null 2>&1; do
    waited=$((waited + 2))
    if [ "$waited" -ge "${4:-60}" ]; then
      log "ERROR: $3 not reachable at $1:$2 after ${4:-60}s" >&2
      exit 1
    fi
    sleep 2
  done
  log "$3 reachable at $1:$2"
}

log "waiting for databases (provisioned on the host by scripts/start.sh)..."
wait_tcp "$MYSQL_HOST" "$MYSQL_PORT" "MySQL"
wait_tcp "$CH_HOST" "$CH_PORT" "ClickHouse"

log "databases ready → starting application: $*"
exec "$@"