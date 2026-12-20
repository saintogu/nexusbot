// Auto-responder: keyword triggers first (free + instant), then AI as a fallback.
const { config } = require('./config');
const { v2, box } = require('./ui');
const { getHelpReply, isFreeChatUser } = require('./ai');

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
  "won't", 'wont', 'not working', 'error', 'issue', 'problem', 'stuck', 'broken', 'fix', 'crash', 'bug',
  'possible', 'tutorial', 'wondering', 'need', 'idk', 'confused', 'explain', 'anyone know', 'is there',
  'how to', 'way to', 'able to', 'supposed to'];

// Messages that start like a question even without a "?" ("can i build a car in nexus")
const QUESTION_START = /^(?:hey|hi|yo|so|um+|uh+|ok|okay|guys|bro|pls|please|,|\s)*\b(can|could|does|do|did|is|are|was|were|will|would|should|shall|which|who|whom|whose|when|has|have|any|anyone|anybody|someone|somebody|tell me|show me)\b/i;

function looksLikeQuestion(text) {
  return text.includes('?') || QUESTION_START.test(text.trim()) || HELP_HINTS.some((w) => hasWord(text, w));
}

/** Free chat people (config.ai.freeChatUsers) can talk to the bot by pinging it or replying to it, even when auto replies are paused. */
async function talksToBot(message) {
  if (message.mentions?.users?.has(message.client.user.id)) return true;
  if (!message.reference?.messageId) return false;
  const ref = await message.fetchReference().catch(() => null);
  return ref?.author?.id === message.client.user.id;
}

async function freeChatReply(message, text) {
  const last = cooldowns.get(message.author.id) || 0;
  if (Date.now() - last < 3000) return;
  cooldowns.set(message.author.id, Date.now());
  await message.channel.sendTyping().catch(() => {});
  const img = require('./imagegen');
  if (img.wantsNanoBanana(text)) return nanoBanana(message, text);
  const clean = text.replace(new RegExp(`<@!?${message.client.user.id}>`, 'g'), '').trim() || text;
  const answer = await getHelpReply(`${message.author.username}: ${clean.slice(0, 1500)}`, await recentChat(message), { freeChat: true });
  return reply(message, answer || "couldn't get an answer just now, try again in a bit");
}

/** "@bot use nanobanana to make a dragon" -> picture (attached / replied-to pictures get edited). */
async function nanoBanana(message, text) {
  const img = require('./imagegen');
  const prompt = img.cleanPrompt(text, message.client.user.id);
  const isPic = (x) => x.contentType?.startsWith('image/');
  const pics = [...message.attachments.filter(isPic).map((x) => x.url)];
  if (message.reference?.messageId) {
    const ref = await message.fetchReference().catch(() => null);
    if (ref) pics.push(...ref.attachments.filter(isPic).map((x) => x.url));
  }
  if (!prompt && !pics.length) return reply(message, 'tell me what to make, like "use nanobanana to make a cat in space"');
  const typing = setInterval(() => message.channel.sendTyping().catch(() => {}), 8000);
  try {
    const result = await img.generateImage(prompt || 'make this picture look better', pics);
    const payload = img.imagePayload(result, prompt || 'edit', null);
    return message.reply({ ...payload, allowedMentions: { repliedUser: true, parse: [] } }).catch(() => {});
  } catch (err) {
    return reply(message, err instanceof img.ImageError ? err.message : "couldn't make that picture");
  } finally {
    clearInterval(typing);
  }
}

async function handleAutoRespond(message) {
  const ar = config.autoRespond;
  if (isFreeChatUser(message.author) && !message.author.bot && config.ai.enabled && process.env.AI_API_KEY) {
    const free = message.content.trim();
    if (free && (require('./imagegen').wantsNanoBanana(free) || await talksToBot(message))) return freeChatReply(message, free);
    // auto replies on: their questions get a normal assistant answer too
    const here = message.guild ? require('./settings').get(message.guild.id).autoRespond : null;
    if ((here ?? ar.enabled) && free.length >= 4 && looksLikeQuestion(free)) return freeChatReply(message, free);
  }
  const here = message.guild ? require('./settings').get(message.guild.id).autoRespond : null;
  if (!(here ?? ar.enabled)) return; // ,autorespond on/off wins over config.json
  if (message.author.bot && !ar.replyToBots) return;
  if (ar.channels.length && !ar.channels.includes(message.channel.id)) return;
  if (ar.ignoreRoles.length && message.member?.roles.cache.some((r) => ar.ignoreRoles.includes(r.id))) return;

  const text = message.content.trim();
  if (text.length < 4) return;

  const last = cooldowns.get(message.author.id) || 0;
  if (Date.now() - last < ar.cooldownSeconds * 1000) return;

  const aiReady = config.ai.enabled && Boolean(process.env.AI_API_KEY);
  const isQuestion = looksLikeQuestion(text);
  const aboutProject = (config.ai.alwaysAnswerKeywords || []).some((w) => hasWord(text, w));
  const ask = async (opts) => getHelpReply(`${message.author.username}: ${text.slice(0, 1500)}`, await recentChat(message), opts);

  // 1) A question that mentions the project ("nexus"): the AI answers it with the knowledge base + reasoning
  let triedDirect = false;
  if (aiReady && aboutProject && isQuestion) {
    triedDirect = true;
    await message.channel.sendTyping().catch(() => {});
    const answer = await ask({ direct: true, noFallback: true });
    if (answer) return send(message, answer);
  }

  // 2) keyword triggers (instant, free; also the backup when the AI is off or fails)
  const trigger = matchTrigger(text);
  if (trigger) {
    cooldowns.set(message.author.id, Date.now());
    return reply(message, trigger.reply);
  }

  // A message that mentions the project but doesn't look like a question: let the AI decide
  if (aiReady && aboutProject && !isQuestion) {
    const answer = await ask({ noFallback: true });
    if (answer) return send(message, answer);
    return;
  }

  if (triedDirect) {
    // The AI couldn't answer a question about the project and no trigger matched
    if (config.ai.unknownReply) return send(message, config.ai.unknownReply);
    return;
  }

  // 3) Other messages: the AI decides if someone needs help
  if (!aiReady) return;
  if (config.ai.onlyIfLooksLikeQuestion && !isQuestion) return;
  const answer = await ask({});
  if (answer) {
    await message.channel.sendTyping().catch(() => {});
    await new Promise((r) => setTimeout(r, Math.min(3000, 500 + answer.length * 15))); // short "typing…" before replying
    return send(message, answer);
  }
}

async function recentChat(message) {
  const history = await message.channel.messages
    .fetch({ limit: config.ai.contextMessages + 1, before: message.id })
    .catch(() => null);
  return history ? [...history.values()].reverse().map((m) => `${m.author.username}: ${m.content.slice(0, 300)}`) : [];
}

function send(message, content) {
  cooldowns.set(message.author.id, Date.now());
  return reply(message, content);
}

function reply(message, content) {
  // allowedMentions: never let an auto-reply ping @everyone/roles
  return message.reply(v2({ embeds: [box(content)], allowedMentions: { repliedUser: true, parse: [] } })).catch(() => {});
}

module.exports = { handleAutoRespond, matchTrigger, looksLikeQuestion };
