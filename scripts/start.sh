#!/usr/bin/env bash
#
# Monitoring Portal — one-file setup for Windows, Linux & Ubuntu.
#
# Usage:
#   bash scripts/start.sh          # set up databases + start the Docker stack
#   bash scripts/start.sh stop     # stop the Docker stack
#
# On Windows run it from Git Bash or WSL.
#
# What it does:
#   1. Detects the OS (Windows / Linux)
#   2. Checks MySQL & ClickHouse — if missing, installs them the OS-appropriate
#      way (never touches existing installs):
#        MySQL:      apt on Linux · winget/Chocolatey on Windows
#        ClickHouse: native apt install on Linux · official Docker container
#                    on Windows (no native Windows build exists)
#   3. Creates the databases + user + password from .env (idempotent)
#   4. Builds & starts the Docker stack — the container connects to these
#      databases using the same .env credentials

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# ── OS detection ─────────────────────────────────────────────────────────────
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) OS="windows" ;;
  Linux*)               OS="linux" ;;
  *)                    OS="unknown" ;;
esac
echo "[start] Detected OS: $OS"
if [ "$OS" = "unknown" ]; then
  echo "[start] ERROR: unsupported OS. Supported: Windows (Git Bash/WSL), Linux/Ubuntu." >&2
  exit 1
fi

# ── Load .env ────────────────────────────────────────────────────────────────
if [ ! -f .env ]; then
  echo "[start] ERROR: .env not found. Copy .env.example to .env first:" >&2
  echo "          cp .env.example .env" >&2
  exit 1
fi
set -a
# shellcheck disable=SC1091
. ./.env
set +a

MYSQL_DATABASE="${MYSQL_DATABASE:-monitoring_portal}"
MYSQL_USER="${MYSQL_USER:-root}"
MYSQL_PASSWORD="${MYSQL_PASSWORD:-root}"
MYSQL_PASSWORD="${MYSQL_PASSWORD:-}"
CLICKHOUSE_DATABASE="${CLICKHOUSE_DATABASE:-monitoring_diagnostics}"
CLICKHOUSE_USER="${CLICKHOUSE_USER:-default}"
CLICKHOUSE_PASSWORD="${CLICKHOUSE_PASSWORD:-}"

# root privileges for Linux installs
SUDO=""
if [ "$OS" = "linux" ] && [ "$(id -u)" -ne 0 ]; then SUDO="sudo"; fi

# ── Helpers ──────────────────────────────────────────────────────────────────
log() { echo "[start] $*"; }

port_open() {  # $1 host, $2 port
  if [ "$OS" = "windows" ]; then
    powershell -NoProfile -Command "(Test-NetConnection -ComputerName '$1' -Port $2 -InformationLevel Quiet)" 2>/dev/null | tr -d '\r' | grep -q True
  else
    (echo > "/dev/tcp/$1/$2") >/dev/null 2>&1
  fi
}

wait_port() {  # $1 host, $2 port, $3 name, $4 timeout (s)
  local waited=0
  until port_open "$1" "$2"; do
    waited=$((waited + 2))
    if [ "$waited" -ge "${4:-180}" ]; then
      log "ERROR: timed out waiting for $3 on $1:$2" >&2
      exit 1
    fi
    sleep 2
  done
  log "$3 is up on $1:$2"
}

# ── MySQL ────────────────────────────────────────────────────────────────────
mysql_service_name() {  # Windows only: name of the first non-running MySQL* service (or empty)
  powershell -NoProfile -Command "Get-Service -Name 'MySQL*' -ErrorAction SilentlyContinue | Where-Object { \$_.Status -ne 'Running' } | Select-Object -First 1 -ExpandProperty Name" 2>/dev/null | tr -d '\r'
}

mysql_install() {
  if port_open 127.0.0.1 3306; then
    log "MySQL already running — skipping install"
    return 0
  fi
  if [ "$OS" = "linux" ]; then
    if command -v mysqld >/dev/null 2>&1 || command -v mariadbd >/dev/null 2>&1; then
      log "MySQL/MariaDB installed but not running — starting"
      $SUDO systemctl start mysql 2>/dev/null || $SUDO service mysql start 2>/dev/null || {
        "$(command -v mysqld || command -v mariadbd)" --user=mysql --daemonize --bind-address=127.0.0.1 2>/dev/null || true
      }
      return 0
    fi
    log "MySQL not found — installing via apt..."
    $SUDO apt-get update
    $SUDO DEBIAN_FRONTEND=noninteractive apt-get install -y mysql-server >/dev/null
    $SUDO systemctl start mysql 2>/dev/null || $SUDO service mysql start 2>/dev/null || true
  else
    # Windows: no hardcoded service name — discover any MySQL service (MySQL84,
    # MySQL80, MySQL ...) and start it
    local svc
    svc="$(mysql_service_name)"
    if [ -n "$svc" ]; then
      log "MySQL service '$svc' exists but not running — starting it"
      net start "$svc" || { log "ERROR: could not start $svc (run as Administrator)" >&2; exit 1; }
      wait_port 127.0.0.1 3306 "MySQL"
      return 0
    fi
    log "MySQL not found — installing via winget/choco..."
    if command -v winget >/dev/null 2>&1; then
      winget install --id Oracle.MySQL --silent --accept-package-agreements --accept-source-agreements ||
        { log "winget failed — trying Chocolatey..."; command -v choco >/dev/null 2>&1 && choco install mysql -y; }
    elif command -v choco >/dev/null 2>&1; then
      choco install mysql -y   # registers + starts the 'MySQL' service itself
    else
      log "ERROR: neither winget nor Chocolatey available." >&2
      log "Install MySQL Server manually from https://dev.mysql.com/downloads/installer/ then rerun this script." >&2
      exit 1
    fi

    # The winget MSI installs binaries but does NOT configure the server
    # (no service, no initialized data dir) — set both up if still missing.
    local mysqld_bin
    mysqld_bin="$(ls "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysqld.exe" 2>/dev/null || ls "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe" 2>/dev/null || true)"
    if [ -n "$mysqld_bin" ]; then
      local datadir="C:/ProgramData/MySQL/MySQL Server 8.4/Data"
      mkdir -p "$datadir" 2>/dev/null || true
      if [ -z "$(ls "$datadir" 2>/dev/null)" ]; then
        log "initializing MySQL data directory (root password empty)..."
        "$mysqld_bin" --initialize-insecure --datadir="$datadir" --console 2>/dev/null || true
      fi
      if ! sc query MySQL84 >/dev/null 2>&1; then
        log "registering MySQL Windows service..."
        "$mysqld_bin" --install MySQL84 2>/dev/null || true
      fi
    fi

    svc="$(mysql_service_name)"
    if [ -n "$svc" ]; then
      net start "$svc" || { log "ERROR: could not start $svc (run as Administrator)" >&2; exit 1; }
    else
      log "ERROR: MySQL installed but no MySQL service found. Run MySQL Configurator manually." >&2
      exit 1
    fi
  fi
  wait_port 127.0.0.1 3306 "MySQL"
}

run_mysql_root() {  # $1 = SQL
  if [ "$OS" = "windows" ]; then
    if [ -n "$MYSQL_PASSWORD" ]; then
      mysql -uroot -p"$MYSQL_PASSWORD" -e "$1"
    else
      mysql -uroot -e "$1"
    fi
  else
    $SUDO mysql -uroot -e "$1"
  fi
}

mysql_provision() {
  log "Creating database '$MYSQL_DATABASE' and user '$MYSQL_USER' from .env..."
  run_mysql_root "
CREATE DATABASE IF NOT EXISTS \`$MYSQL_DATABASE\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$MYSQL_USER'@'%' IDENTIFIED BY '$MYSQL_PASSWORD';
GRANT ALL PRIVILEGES ON \`$MYSQL_DATABASE\`.* TO '$MYSQL_USER'@'%';
CREATE USER IF NOT EXISTS '$MYSQL_USER'@'localhost' IDENTIFIED BY '$MYSQL_PASSWORD';
GRANT ALL PRIVILEGES ON \`$MYSQL_DATABASE\`.* TO '$MYSQL_USER'@'localhost';
FLUSH PRIVILEGES;"
  log "MySQL provisioned"
}

# ── ClickHouse ───────────────────────────────────────────────────────────────
clickhouse_install() {
  if [ "$OS" = "linux" ]; then
    if command -v clickhouse-server >/dev/null 2>&1; then
      log "ClickHouse installed — starting"
      $SUDO systemctl enable --now clickhouse-server 2>/dev/null || $SUDO service clickhouse-server start 2>/dev/null || true
      wait_port 127.0.0.1 8123 "ClickHouse"
      return 0
    fi
    log "ClickHouse not found — installing from the official repo..."
    $SUDO apt-get install -y apt-transport-https ca-certificates curl gnupg >/dev/null
    $SUDO curl -fsSL 'https://packages.clickhouse.com/rpm/lts/repodata/repomd.xml.key' | $SUDO gpg --dearmor -o /usr/share/keyrings/clickhouse-keyring.gpg
    echo "deb [signed-by=/usr/share/keyrings/clickhouse-keyring.gpg arch=$(dpkg --print-architecture)] https://packages.clickhouse.com/deb stable main" | $SUDO tee /etc/apt/sources.list.d/clickhouse.list >/dev/null
    $SUDO apt-get update
    $SUDO DEBIAN_FRONTEND=noninteractive apt-get install -y clickhouse-server clickhouse-client >/dev/null
    $SUDO systemctl enable --now clickhouse-server 2>/dev/null || $SUDO service clickhouse-server start 2>/dev/null || true
  else
    # Windows: ClickHouse has no native Windows build, so it runs as an
    # official Docker container (Linux hosts always install it natively above)
    if port_open 127.0.0.1 8123; then
      log "ClickHouse already running — skipping install"
      return 0
    fi
    if docker inspect monitoring-clickhouse >/dev/null 2>&1; then
      log "ClickHouse container exists but stopped — starting it"
      docker start monitoring-clickhouse
    else
      log "ClickHouse not found — starting official Docker container..."
      docker run -d --name monitoring-clickhouse --restart unless-stopped \
        -p 8123:8123 \
        -e CLICKHOUSE_DB="$CLICKHOUSE_DATABASE" \
        -e CLICKHOUSE_USER="$CLICKHOUSE_USER" \
        -e CLICKHOUSE_PASSWORD="$CLICKHOUSE_PASSWORD" \
        -v clickhouse_data:/var/lib/clickhouse \
        clickhouse/clickhouse-server
    fi
  fi
  wait_port 127.0.0.1 8123 "ClickHouse"
}

clickhouse_provision() {
  log "Creating database '$CLICKHOUSE_DATABASE' from .env..."
  if [ "$OS" = "windows" ]; then
    docker exec monitoring-clickhouse clickhouse-client --query "CREATE DATABASE IF NOT EXISTS \`$CLICKHOUSE_DATABASE\`"
  else
    clickhouse-client --query "CREATE DATABASE IF NOT EXISTS \`$CLICKHOUSE_DATABASE\`"
  fi
  log "ClickHouse provisioned"
}

# ── Main ─────────────────────────────────────────────────────────────────────
case "${1:-}" in
  stop)
    log "Stopping the Docker stack..."
    docker compose down
    exit 0
    ;;
esac

log "Step 1/3 — MySQL"
mysql_install
mysql_provision

log "Step 2/3 — ClickHouse"
clickhouse_install
clickhouse_provision

log "Step 3/3 — Docker stack"
log "Building & starting the containers (uses the same .env credentials)..."
docker compose up -d --build

log "Done! Portal: http://localhost:4000"
log "Login with the ADMIN_* credentials from your .env"
