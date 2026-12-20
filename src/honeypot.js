// Honeypot channels: a channel nobody should ever type in. Spam bots post everywhere,
// so anyone who talks there gets that message and their last 50 messages in the whole server deleted.
const { PermissionFlagsBits: P, ChannelType } = require('discord.js');
const settings = require('./settings');

const LIMIT = 50;            // how many of their older messages to remove
const WAIT_MS = 3000;        // spam bots post in bursts, so wait a moment and catch the whole burst
const SCAN_PER_CHANNEL = 100;
const TWO_WEEKS = 14 * 24 * 60 * 60 * 1000 - 60_000;
const busy = new Set();      // guildId:userId being cleaned right now

const list = (guildId) => settings.get(guildId).honeypots || [];
const isHoneypot = (guildId, channelId) => list(guildId).includes(channelId);

function add(guildId, channelId) {
  settings.set(guildId, { honeypots: [...new Set([...list(guildId), channelId])] });
}
function remove(guildId, channelId) {
  const before = list(guildId);
  settings.set(guildId, { honeypots: before.filter((id) => id !== channelId) });
  return before.includes(channelId);
}
/** purge all remakes a channel with a new id; keep it a honeypot. */
function moved(guildId, oldId, newId) {
  if (remove(guildId, oldId)) add(guildId, newId);
}

/** The owner and admins can talk in it (to set it up or test) without losing anything. */
function exempt(message) {
  if (message.author.id === message.guild.ownerId) return true;
  return Boolean(message.member?.permissions?.has(P.Administrator));
}

const readable = (ch, me) => {
  const perms = ch.permissionsFor(me);
  return perms?.has([P.ViewChannel, P.ReadMessageHistory, P.ManageMessages]);
};

/** Their newest messages across every channel the bot can clean, newest first. */
async function findMessages(guild, userId, skipId) {
  const me = guild.members.me;
  const channels = [
    ...guild.channels.cache.values(),
  ].filter((ch) => ch.isTextBased?.() && ch.type !== ChannelType.GuildCategory && readable(ch, me));
  try {
    const active = await guild.channels.fetchActiveThreads();
    for (const t of active.threads.values()) if (readable(t, me)) channels.push(t);
  } catch { /* no threads */ }

  const found = [];
  for (let i = 0; i < channels.length; i += 5) {
    await Promise.all(channels.slice(i, i + 5).map(async (ch) => {
      const batch = await ch.messages.fetch({ limit: SCAN_PER_CHANNEL }).catch(() => null);
      if (!batch) return;
      for (const m of batch.values()) if (m.author.id === userId && m.id !== skipId) found.push(m);
    }));
  }
  return found.sort((a, b) => b.createdTimestamp - a.createdTimestamp).slice(0, LIMIT);
}

async function deleteAll(messages) {
  const { hideFromSnipe } = require('./events');
  const byChannel = new Map();
  for (const m of messages) {
    hideFromSnipe(m.id);
    if (!byChannel.has(m.channel.id)) byChannel.set(m.channel.id, []);
    byChannel.get(m.channel.id).push(m);
  }
  let deleted = 0;
  for (const msgs of byChannel.values()) {
    const ch = msgs[0].channel;
    const recent = msgs.filter((m) => Date.now() - m.createdTimestamp < TWO_WEEKS);
    const old = msgs.filter((m) => !recent.includes(m));
    if (recent.length > 1) deleted += (await ch.bulkDelete(recent.map((m) => m.id), true).catch(() => null))?.size || 0;
    else if (recent.length === 1) old.push(recent[0]);
    for (const m of old) if (await m.delete().then(() => true, () => false)) deleted++;
  }
  return deleted;
}

/** Returns true when the message was in a honeypot (nothing else should handle it). */
async function check(message) {
  if (!message.guild || !isHoneypot(message.guild.id, message.channel.id)) return false;
  if (exempt(message)) return true;

  const { hideFromSnipe } = require('./events');
  hideFromSnipe(message.id);
  await message.delete().catch(() => {});

  const key = `${message.guild.id}:${message.author.id}`;
  if (busy.has(key)) return true; // already cleaning up after them
  busy.add(key);
  try {
    await new Promise((r) => setTimeout(r, WAIT_MS));
    const msgs = await findMessages(message.guild, message.author.id, message.id);
    const deleted = await deleteAll(msgs);
    console.log(`[honeypot] caught ${message.author.tag} in #${message.channel.name}, deleted ${deleted} more messages`);
    require('./modlog').modLog(message.guild, {
      action: 'honeypot caught someone',
      target: message.author,
      reason: `talked in #${message.channel.name}. deleted that message and ${deleted} more`,
    });
  } catch (err) {
    console.error('[honeypot]', err.message);
  } finally {
    busy.delete(key);
  }
  return true;
}

module.exports = { check, add, remove, moved, list, isHoneypot };
