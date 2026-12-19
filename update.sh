#!/usr/bin/env bash
# Pull the latest code, reinstall dependencies, re-register commands, restart the bot.
#   bash update.sh
set -euo pipefail
cd "$(dirname "$0")"

git pull --ff-only
npm ci --omit=dev --no-audit --no-fund
npm run --silent deploy
pm2 restart nexusbot --update-env
echo "✔ Updated and restarted. Run 'pm2 logs nexusbot' to watch it."
