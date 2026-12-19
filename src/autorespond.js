// Auto-responder: keyword triggers first (free + instant), then AI as a fallback.
const { config } = require('./config');
const { getHelpReply } = require('./ai');

const cooldowns = new Map(); // userId -> timestamp

function hasWord(text, word) {
  const escaped = word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|\\W)${escaped}(\\W|$)`, 'i').test(text);
}

/** Returns the first trigger whose words match, e.g. "install" + "nexus". */
function matchTrigger(text) {
  for (const t of config.triggers) {
    const all = t.all || [];
    const any = t.any || [];
    if (all.length && !all.every((w) => hasWord(text, w))) continue;
    if (any.length && !any.some((w) => hasWord(text, w))) continue;
    if (!all.length && !any.length) continue;
    return t;
  }
  return null;
}

const HELP_HINTS = ['how', 'where', 'why', 'what', 'help', "can't", 'cant', 'cannot', "doesn't", 'doesnt',
  "won't", 'wont', 'not working', 'error', 'issue', 'problem', 'stuck', 'broken', 'fix', 'crash', 'bug'];

function looksLikeQuestion(text) {
  return text.includes('?') || HELP_HINTS.some((w) => hasWord(text, w));
}

async function handleAutoRespond(message) {
  const ar = config.autoRespond;
  if (!ar.enabled) return;
  if (message.author.bot && !ar.replyToBots) return;
  if (ar.channels.length && !ar.channels.includes(message.channel.id)) return;
  if (ar.ignoreRoles.length && message.member?.roles.cache.some((r) => ar.ignoreRoles.includes(r.id))) return;

  const text = message.content.trim();
  if (text.length < 4) return;

  const last = cooldowns.get(message.author.id) || 0;
  if (Date.now() - last < ar.cooldownSeconds * 1000) return;

  // 1) keyword triggers
  const trigger = matchTrigger(text);
  if (trigger) {
    cooldowns.set(message.author.id, Date.now());
    return reply(message, trigger.reply);
  }

  // 2) AI help detection
  if (!config.ai.enabled) return;
  if (config.ai.onlyIfLooksLikeQuestion && !looksLikeQuestion(text)) return;

  const history = await message.channel.messages
    .fetch({ limit: config.ai.contextMessages + 1, before: message.id })
    .catch(() => null);
  const context = history
    ? [...history.values()].reverse().map((m) => `${m.author.username}: ${m.content.slice(0, 300)}`)
    : [];

  const answer = await getHelpReply(`${message.author.username}: ${text.slice(0, 1500)}`, context);
  if (answer) {
    cooldowns.set(message.author.id, Date.now());
    await message.channel.sendTyping().catch(() => {});
    await new Promise((r) => setTimeout(r, Math.min(3000, 500 + answer.length * 15))); // short "typing…" before replying
    return reply(message, answer);
  }
}

function reply(message, content) {
  // allowedMentions: never let an auto-reply ping @everyone/roles
  return message.reply({ content, allowedMentions: { repliedUser: true, parse: [] } }).catch(() => {});
}

module.exports = { handleAutoRespond, matchTrigger, looksLikeQuestion };
