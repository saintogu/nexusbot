# nexusbot

A community Discord bot with **mod commands**, **AutoMod**, and **AI auto-responses** that read chat and help people who are stuck.

## How auto-response works

Every message goes through two steps:

0. **Questions about the project** (they contain a word from `ai.alwaysAnswerKeywords`, e.g. "nexus"): when an AI key is set, the AI answers them using `knowledge.md` as its source and reasons through the answer.
1. **Keyword triggers** (free and instant), set in `config.json` → `triggers`.
   A trigger fires when the message has **all** the words in `all` and **at least one** of the words in `any`.
   Example: `"how do I install nexus"` has `install` and `nexus`, so the bot posts the install reply.
2. **AI fallback (Gemini by default, free).** If no trigger matched and the message looks like a question, the AI reads it plus the last few messages and decides whether the person needs help. It replies **only** when it can answer from `knowledge.md`, so normal chat gets no reply.

👉 **Put your real FAQ, install steps and links in `knowledge.md`.** The AI only answers from that file.

## Commands

Every command works with the prefix (default `,`, set `prefix` in `config.json`) and as a slash command. Replies look like the bleed bot: green when something worked, yellow for warnings and mistakes, purple (`embedColor`) for info pages. Use the wrong format and the bot shows the right usage. `,help` lists the commands and `,help <command>` shows how one works.

| Command | Opposite | Who can use it |
|---|---|---|
| `,ban <user> [reason]` | `,unban <user id> [reason]` | ban members |
| `,kick <user> [reason]` | (they can rejoin) | kick members |
| `,mute <user> [time] [reason]` (10m, 2h, 1d; default 10m) | `,unmute <user>` | moderate members |
| `,warn <user> <reason>` | `,unwarn <user> <number>` | moderate members |
| `,warnings <user>` | `,clearwarns <user>` | moderate members |
| `,lock [channel]` | `,unlock [channel]` | manage channels |
| `,hide [channel]` | `,unhide [channel]` | manage channels |
| `,slowmode <time>` | `,slowmode off` | manage channels |
| `,nick <user> [name]` | `,nick <user>` (resets) | manage nicknames |
| `,addrole <user> <role>` | `,removerole <user> <role>` | manage roles |
| `,purge <number>` / `,purge all` | | manage messages |
| `,help [command]`, `,ping`, `,ask <question>` | | everyone |
| `,say [channel] <message>`, `,triggers` | | manage messages |

`,purge 10` deletes 10 messages **including your command**. `,purge all` asks for confirmation, then remakes the channel empty (same name, settings and permissions; the channel gets a new ID).

**AutoMod**, and **AI auto-responses** that read chat and help people who are stuck.

## How auto-response works

Every message goes through two steps:

0. **Questions about the project** (they contain a word from `ai.alwaysAnswerKeywords`, e.g. "nexus"): when an AI key is set, the AI answers them using `knowledge.md` as its source and reasons through the answer.
1. **Keyword triggers** (free and instant), set in `config.json` → `triggers`.
   A trigger fires when the message has **all** the words in `all` and **at least one** of the words in `any`.
   Example: `"how do I install nexus"` has `install` and `nexus`, so the bot posts the install reply.
2. **AI fallback (Gemini by default, free).** If no trigger matched and the message looks like a question, the AI reads it plus the last few messages and decides whether the person needs help. It replies **only** when it can answer from `knowledge.md`, so normal chat gets no reply.

👉 **Put your real FAQ, install steps and links in `knowledge.md`.** The AI only answers from that file.

## Commands

| Command | Who can use it | What it does |
|---|---|---|
| `/ban` `/unban` | Ban Members | Ban or unban (can delete up to 7 days of messages) |
| `/kick` | Kick Members | Kick |
| `/timeout` `/untimeout` | Moderate Members | Mute for N minutes |
| `/warn` `/warnings` `/clearwarnings` | Moderate Members | Warning system (saved in `data/warnings.json`) |
| `/purge` | Manage Messages | Bulk delete 1–100 messages, optionally from one user |
| `/slowmode` `/lock` `/unlock` | Manage Channels | Channel controls |
| `/say` | Manage Messages | Bot posts a message |
| `/triggers` | Manage Messages | List the auto-response triggers |
| `/ask` | Everyone | Ask the AI directly |

**AutoMod** (staff with Manage Messages are skipped): blocked words, Discord invite links, and spam (times the user out). Actions are posted to `moderation.logChannelId` if you set it.

## Setup

1. **Create the bot:** https://discord.com/developers/applications → New Application → **Bot** tab.
   - Click **Reset Token** and copy it.
   - Under **Privileged Gateway Intents**, turn on **Message Content Intent** and **Server Members Intent**. Without these the bot can't read chat.
2. **Invite it:** OAuth2 → URL Generator → scopes `bot` + `applications.commands` → permissions: Send Messages, Read Message History, Manage Messages, Kick Members, Ban Members, Moderate Members, Manage Channels. Open the URL and add it to your server.
   - Drag the bot's role **above** the roles it should moderate.
3. **Get a free AI key (optional):** https://aistudio.google.com/apikey → Create API key. (Or use Groq, OpenRouter or OpenAI: set `ai.provider` and `ai.model` in `config.json`.)
4. **Install and configure** (needs Node.js 18+):
   ```bash
   npm install
   cp .env.example .env    # then fill in DISCORD_TOKEN, CLIENT_ID, GUILD_ID, AI_API_KEY
   npm run deploy          # register slash commands
   npm start
   ```

## Config (`config.json`)

- `autoRespond.channels`: channel IDs to auto-reply in (empty = all channels).
- `autoRespond.ignoreRoles`: role IDs to never auto-reply to (for example staff).
- `autoRespond.cooldownSeconds`: per-user cooldown between auto-replies.
- `ai.enabled`: set to `false` to use keyword triggers only.
- `ai.provider`: `gemini` (default), `groq`, `openrouter` or `openai`. `ai.model`: leave empty for Gemini (uses `gemini-flash-latest`); required for the others.
- `ai.alwaysAnswerKeywords`: a question that contains one of these words (default: nexus, nexusworks) always goes to the AI first, which answers from `knowledge.md` and reasons it through. Keyword triggers are the backup.
- `ai.reasoningEffort`: how much the AI "thinks" before answering: `low`, `medium` or `high` (`""` turns it off). If the model doesn't support it, the bot retries without it.
- `ai.unknownReply`: what the bot says when someone needs help but `knowledge.md` doesn't have the answer. Set to `""` to stay quiet instead.
- `ai.maxDailyCalls`: cap on AI calls per day, to control cost.
- `ai.onlyIfLooksLikeQuestion`: only ask the AI about messages with `?` or help words like "how", "error", "not working". This saves a lot of calls.
- `moderation.blockedWords`, `blockInvites`, `antiSpam`, `logChannelId`.

Restart the bot after editing `config.json`. `knowledge.md` is re-read on every AI call.

## Hosting 24/7 (free)

On a free Linux server (Oracle Cloud Always Free, Google Cloud e2-micro, a Raspberry Pi, or an old PC running Ubuntu):

```bash
git clone https://github.com/saintogu/nexusbot.git
cd nexusbot
bash setup.sh
```

`setup.sh` installs Node.js, adds swap on low-RAM servers, installs dependencies, asks for your tokens (saved to `.env`), registers the slash commands, and starts the bot with **pm2** so it keeps running, restarts if it crashes, and starts again after a reboot. You can run it again safely.

| Command | What it does |
|---|---|
| `pm2 logs nexusbot` | Watch the bot's output |
| `pm2 status` | Check it's online |
| `pm2 restart nexusbot` | Restart after editing `config.json` |
| `bash update.sh` | Pull the latest code from GitHub and restart |

### Running on an Android phone (Termux)

1. Install **Termux** from **F-Droid** (the Play Store version is outdated and broken).
2. In Termux:
   ```bash
   pkg update -y && pkg install -y git
   git clone https://github.com/saintogu/nexusbot.git
   cd nexusbot
   bash setup.sh
   ```
3. Android Settings → Apps → Termux → Battery → **Unrestricted**. Otherwise Android kills the bot when the screen is off.

`setup.sh` detects Termux, installs Node with `pkg`, turns on a wake lock, and starts the bot with pm2. You can close the Termux window; the bot keeps running while the "Termux" notification is showing.

**After the phone restarts:** just open Termux and the bot starts again by itself. (Optional: install the **Termux:Boot** app from F-Droid, and the bot will start on boot without opening Termux.)

Keep the phone charging and on Wi-Fi.

### Free bot host with a web panel (bot-hosting.net and similar)

No commands needed: the bot registers its slash commands by itself when it starts.

1. Sign in at bot-hosting.net with Discord, earn the free coins, and create a **Node.js** server.
2. Get the code onto it, either way:
   - **Git (easiest updates):** in the **Startup** tab, set the Git repo to `https://github.com/saintogu/nexusbot`, your GitHub username, and a GitHub access token (the repo is private). Restart to pull.
   - **Upload:** on GitHub, **Code → Download ZIP**. In the panel, **Files → Upload** the zip, then **Unarchive** it, and move everything out of the `nexusbot-main` folder into the top folder.
3. **Startup** tab: set the main/start file to `src/index.js`.
4. **Files → New File** named `.env`:
   ```
   DISCORD_TOKEN=your_token
   CLIENT_ID=your_application_id
   GUILD_ID=your_server_id_or_empty
   AI_API_KEY=your_gemini_key_or_empty
   ```
5. **Console → Start.** Look for `✅ Logged in as ...` and `✅ Registered 15 slash commands`.

The panel installs the packages from `package.json` by itself. Renew the server before it expires, or it gets switched off.

## Backup phone (failover)

You can run the bot on a second phone as a backup. It stays offline while the main one runs and
only takes over if the main one goes quiet for 3 minutes, so there are no double replies.

1. Set it up the normal way (`git clone`, then `bash setup.sh`).
2. When setup asks "main or backup", type `backup` (or put `BOT_ROLE=backup` in `.env`).

The main bot makes a private `#nexusbot-status` channel and posts a check-in there every 30 seconds
(it needs Manage Channels for that). Don't delete it. Warnings saved on one phone aren't copied to the other.

## Auto-update from GitHub

If the bot was installed with `git clone`, `setup.sh` also starts **nexusbot-updater**. Every 2 minutes it checks GitHub, and when `main` has changed it downloads the new code, runs `npm ci` if the packages changed, and restarts the bot. So you can edit files on GitHub (website or app) from any device, and the server picks them up by itself.

- Edit on **GitHub**, not on the server: the updater replaces server-side edits to tracked files. `.env` and `data/` are never touched.
- Watch it: `pm2 logs nexusbot-updater`
- Change how often it checks: `UPDATE_INTERVAL_SECONDS=300 pm2 restart nexusbot-updater --update-env`
- Turn it off: `pm2 delete nexusbot-updater && pm2 save`

The repo is private, so the server needs a read-only GitHub token to download it (see the Termux section of the setup guide below).
