#!/usr/bin/env bash
# One-command server setup for nexusbot (Ubuntu / Debian, e.g. Oracle Cloud or Google Cloud free tier).
#
# Also works on Android phones in Termux (install Termux from F-Droid, not the Play Store).
#
# Usage (after cloning the repo onto the server):
#   cd nexusbot
#   bash setup.sh
#
# Safe to run again: it skips steps that are already done.
# To update the bot later, run:  bash update.sh
set -euo pipefail

APP_NAME="nexusbot"
NODE_MAJOR=22
cd "$(dirname "$0")"

say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
ok()   { printf '\033[1;32m✔ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m! %s\033[0m\n' "$*"; }

TERMUX=0
if [ -n "${TERMUX_VERSION:-}" ] || [[ "${PREFIX:-}" == *com.termux* ]]; then TERMUX=1; fi

SUDO=""
if [ "$TERMUX" = 0 ] && [ "$(id -u)" -ne 0 ]; then SUDO="sudo"; fi

# ---------------------------------------------------------------- 1. Node.js
say "Checking Node.js"
current_major=0
if command -v node >/dev/null 2>&1; then
  current_major="$(node -p 'process.versions.node.split(".")[0]')"
fi
if [ "$current_major" -lt 18 ] && [ "$TERMUX" = 1 ]; then
  say "Installing Node.js (Termux)"
  pkg update -y
  pkg install -y nodejs-lts git
elif [ "$current_major" -lt 18 ]; then
  say "Installing Node.js ${NODE_MAJOR}"
  $SUDO apt-get update -y
  $SUDO apt-get install -y curl ca-certificates git
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | $SUDO -E bash -
  $SUDO apt-get install -y nodejs
fi
ok "Node $(node -v)"

# ---------------------------------------------------------------- 2. Swap (small servers)
# Free-tier servers can have 1 GB RAM. A little swap stops npm install from crashing.
mem_kb="$(awk '/MemTotal/ {print $2}' /proc/meminfo)"
if [ "$TERMUX" = 0 ] && [ "$mem_kb" -lt 1500000 ] && ! swapon --show 2>/dev/null | grep -q .; then
  say "Low RAM detected, adding a 1 GB swap file"
  $SUDO fallocate -l 1G /swapfile || $SUDO dd if=/dev/zero of=/swapfile bs=1M count=1024
  $SUDO chmod 600 /swapfile
  $SUDO mkswap /swapfile >/dev/null
  $SUDO swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | $SUDO tee -a /etc/fstab >/dev/null
  ok "Swap enabled"
fi

# ---------------------------------------------------------------- 3. Dependencies
say "Installing bot dependencies"
npm ci --omit=dev --no-audit --no-fund
ok "Dependencies installed"

# ---------------------------------------------------------------- 4. .env
ask() { # ask VAR "Question" secret(0/1) required(0/1)
  local var="$1" question="$2" secret="$3" required="$4" value="${!1:-}"
  while [ -z "$value" ]; do
    local got=0
    if [ "$secret" = 1 ]; then read -rsp "$question: " value && got=1; echo; else read -rp "$question: " value && got=1; fi
    if [ "$got" = 0 ] && [ "$required" = 1 ]; then warn "No input for $var. Re-run setup.sh in a terminal."; rm -f .env; exit 1; fi
    if [ "$required" = 0 ]; then break; fi
    [ -z "$value" ] && warn "This one is required."
  done
  printf '%s=%s\n' "$var" "$value" >> .env
}

if [ -f .env ]; then
  ok ".env already exists (delete it and re-run to enter new tokens)"
else
  say "Creating .env — paste your tokens (secret ones won't show while you type)"
  umask 077
  : > .env
  ask DISCORD_TOKEN     "Discord bot token" 1 1
  ask CLIENT_ID         "Discord Application ID" 0 1
  ask GUILD_ID          "Your server ID (Enter to register commands globally)" 0 0
  ask AI_API_KEY "AI API key, e.g. free Gemini key (Enter to skip and use keyword triggers only)" 1 0
  ask BOT_ROLE   "Is this the main host or a backup? Type main or backup (Enter = main)" 0 0
  chmod 600 .env
  ok ".env saved"
fi

# ---------------------------------------------------------------- 5. Slash commands
say "Registering slash commands"
npm run --silent deploy

# ---------------------------------------------------------------- 6. pm2 (keeps it running 24/7)
say "Setting up pm2 so the bot runs 24/7"
if ! command -v pm2 >/dev/null 2>&1; then
  $SUDO npm install -g pm2 --no-audit --no-fund
fi
if pm2 describe "$APP_NAME" >/dev/null 2>&1; then
  pm2 restart "$APP_NAME" --update-env
else
  pm2 start src/index.js --name "$APP_NAME" --max-memory-restart 300M
fi

# Auto-update from GitHub (only when installed with `git clone`)
if [ -d .git ] && [ "${AUTO_UPDATE:-true}" != "false" ]; then
  if pm2 describe "${APP_NAME}-updater" >/dev/null 2>&1; then
    pm2 restart "${APP_NAME}-updater"
  else
    pm2 start autoupdate.sh --name "${APP_NAME}-updater" --interpreter bash
  fi
  ok "Auto-update on: changes pushed to GitHub reach this device within ~2 minutes"
fi
pm2 save

# Start on boot
if [ "$TERMUX" = 1 ]; then
  # Stop Android from pausing Termux while the screen is off
  command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock || true
  # Restart the bot whenever Termux is opened (e.g. after the phone reboots)
  if ! grep -q "# ${APP_NAME}-autostart" "$HOME/.bashrc" 2>/dev/null; then
    printf '\n# %s-autostart\npm2 describe %s >/dev/null 2>&1 || { termux-wake-lock 2>/dev/null; pm2 resurrect >/dev/null 2>&1 && echo "%s started"; }\n' \
      "$APP_NAME" "$APP_NAME" "$APP_NAME" >> "$HOME/.bashrc"
  fi
  # Optional: with the Termux:Boot app installed, it starts on boot without opening Termux
  mkdir -p "$HOME/.termux/boot"
  printf '#!/data/data/com.termux/files/usr/bin/sh\ntermux-wake-lock\npm2 resurrect\n' > "$HOME/.termux/boot/start-${APP_NAME}"
  chmod +x "$HOME/.termux/boot/start-${APP_NAME}"
  ok "Wake lock on. After the phone restarts, just open Termux and the bot starts again"
  warn "Android Settings → Apps → Termux → Battery → Unrestricted, or Android will stop the bot"
elif command -v systemctl >/dev/null 2>&1; then
  $SUDO env PATH="$PATH" "$(command -v pm2)" startup systemd -u "$(whoami)" --hp "$HOME" >/dev/null \
    && ok "Bot will start automatically after a reboot" \
    || warn "Couldn't set up auto-start on boot. Run 'pm2 startup' and follow what it prints."
fi

say "Done! 🎉"
cat <<EOF
Your bot is running. Useful commands:
  pm2 logs ${APP_NAME}       see what the bot is doing (Ctrl+C to exit)
  pm2 status                 is it online?
  pm2 restart ${APP_NAME}    restart after editing config.json or knowledge.md
  bash update.sh             pull the latest code from GitHub and restart
EOF
