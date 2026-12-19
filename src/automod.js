// AutoMod: blocked words, invite links, spam. Members with Manage Messages are skipped.
const { PermissionFlagsBits } = require('discord.js');
const { config } = require('./config');
const { modLog } = require('./modlog');

const recent = new Map(); // userId -> [timestamps]
const INVITE_RE = /(discord\.gg|discord(app)?\.com\/invite)\/\S+/i;

/** @returns {Promise<boolean>} true if the message was removed */
async function handleAutoMod(message) {
  const mod = config.moderation;
  if (!message.guild || message.author.bot) return false;
  if (message.member?.permissions.has(PermissionFlagsBits.ManageMessages)) return false;

  const text = message.content.toLowerCase();

  const badWord = mod.blockedWords.find((w) => w && text.includes(w.toLowerCase()));
  if (badWord) return punish(message, 'Blocked word');

  if (mod.blockInvites && INVITE_RE.test(message.content)) return punish(message, 'Invite link');

  if (mod.antiSpam.enabled) {
    const now = Date.now();
    const windowMs = mod.antiSpam.perSeconds * 1000;
    const list = (recent.get(message.author.id) || []).filter((t) => now - t < windowMs);
    list.push(now);
    recent.set(message.author.id, list);
    if (list.length > mod.antiSpam.maxMessages) {
      recent.delete(message.author.id);
      await message.member?.timeout(mod.antiSpam.timeoutMinutes * 60_000, 'AutoMod: spam').catch(() => {});
      return punish(message, `Spam (timed out ${mod.antiSpam.timeoutMinutes}m)`);
    }
  }
  return false;
}

async function punish(message, reason) {
  await message.delete().catch(() => {});
  const warn = await message.channel
    .send({ content: `${message.author}, your message was removed (${reason}).`, allowedMentions: { users: [message.author.id] } })
    .catch(() => null);
  if (warn) setTimeout(() => warn.delete().catch(() => {}), 6000);
  await modLog(message.guild, { action: `AutoMod: ${reason}`, target: message.author, reason: message.content.slice(0, 500), color: 0xe67e22 });
  return true;
}

module.exports = { handleAutoMod };
