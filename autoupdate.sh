#!/usr/bin/env bash
# Auto-updater: checks GitHub every few minutes. When the branch changes, it downloads
# the new code, reinstalls packages if needed, and restarts the bot.
#
# setup.sh starts this with pm2 when the bot was installed with `git clone`.
# Run it once by hand to test:   bash autoupdate.sh --once
#
# GitHub is the source of truth: edits made to tracked files on the server are replaced.
# .env and data/ are not tracked, so your tokens and warnings are safe.
set -uo pipefail
cd "$(dirname "$0")"

APP_NAME="nexusbot"
INTERVAL="${UPDATE_INTERVAL_SECONDS:-120}"
BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo main)"

log() { echo "[autoupdate $(date '+%H:%M:%S')] $*"; }

check_once() {
  if ! git fetch --quiet origin "$BRANCH" 2>/tmp/nexusbot-fetch.err; then
    log "can't reach GitHub: $(head -c 200 /tmp/nexusbot-fetch.err)"
    return
  fi
  local local_sha remote_sha
  local_sha="$(git rev-parse HEAD)"
  remote_sha="$(git rev-parse FETCH_HEAD)"
  [ "$local_sha" = "$remote_sha" ] && return

  log "new version found: $(git log -1 --format='%h %s' FETCH_HEAD)"
  local deps_changed=0
  git diff --quiet "$local_sha" "$remote_sha" -- package.json package-lock.json || deps_changed=1

  git reset --hard --quiet FETCH_HEAD
  if [ "$deps_changed" = 1 ]; then
    log "packages changed, running npm ci"
    npm ci --omit=dev --no-audit --no-fund || { log "npm ci failed, not restarting"; return; }
  fi
  pm2 restart "$APP_NAME" --update-env >/dev/null && log "bot restarted on $(git rev-parse --short HEAD)"
}

if [ "${1:-}" = "--once" ]; then check_once; exit 0; fi

log "watching origin/$BRANCH every ${INTERVAL}s"
while true; do
  check_once
  sleep "$INTERVAL"
done
