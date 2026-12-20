// Honeypot channels: a channel nobody should ever type in. Spam bots post everywhere,
// so anyone who talks there gets that message and their last 50 messages in the whole server deleted.
const {
  PermissionFlagsBits: P, ChannelType, MessageFlags, ContainerBuilder, SectionBuilder, TextDisplayBuilder,
  ThumbnailBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
} = require('discord.js');
const settings = require('./settings');
const { config } = require('./config');

// Honey pot emoji from Twemoji (CC-BY 4.0). Set "honeypotImage" in config.json to use your own picture.
const IMAGE = 'https://cdn.jsdelivr.net/gh/jdecked/twemoji@latest/assets/72x72/1f36f.png';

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
  const stats = { ...settings.get(guildId).honeypotStats };
  delete stats[channelId];
  settings.set(guildId, { honeypots: before.filter((id) => id !== channelId), honeypotStats: stats });
  return before.includes(channelId);
}

// { channelId: { messageId, caught } } so the counter on the warning can be updated
const statsOf = (guildId, channelId) => settings.get(guildId).honeypotStats?.[channelId] || { messageId: null, caught: 0 };
function saveStats(guildId, channelId, patch) {
  const all = { ...settings.get(guildId).honeypotStats };
  all[channelId] = { ...statsOf(guildId, channelId), ...patch };
  settings.set(guildId, { honeypotStats: all });
}

/** The warning card: big heading + text, honey pot on the right, "Caught: N" button under it. */
function card(caught) {
  const box = new ContainerBuilder()
    .addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(
        '# DO NOT SEND MESSAGES IN THIS CHANNEL\n' +
        'This channel is used to catch spam bots. Any message sent here will get your last 50 messages in this server deleted.',
      ))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(config.honeypotImage || IMAGE)))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('honeypot:count').setStyle(ButtonStyle.Secondary)
        .setEmoji('\u{1F36F}').setLabel(`Caught: ${caught}`),
    ));
  return { components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

/** Posts the warning card (removing the old one if there is one). */
async function postCard(channel) {
  const { messageId, caught } = statsOf(channel.guild.id, channel.id);
  if (messageId) await channel.messages.delete(messageId).catch(() => {});
  const msg = await channel.send(card(caught));
  saveStats(channel.guild.id, channel.id, { messageId: msg.id });
  return msg;
}

async function countCatch(channel) {
  const { messageId, caught } = statsOf(channel.guild.id, channel.id);
  saveStats(channel.guild.id, channel.id, { caught: caught + 1 });
  if (messageId) await channel.messages.edit(messageId, card(caught + 1)).catch(() => {});
}

const CONFIRM_MS = 60_000;
const answered = new Set(); // confirm messages someone already clicked
const confirmRow = (userId) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`honeypot:yes:${userId}`).setLabel('Yes, make it a honeypot').setStyle(ButtonStyle.Danger),
  new ButtonBuilder().setCustomId(`honeypot:no:${userId}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
);

/** Wipes the channel (clone + delete, like purge all) and makes the copy a honeypot. */
async function setup(channel, user) {
  const fresh = await channel.clone({ reason: `honeypot by ${user.username}` });
  await fresh.setPosition(channel.position).catch(() => {});
  await channel.delete(`honeypot by ${user.username}`);
  add(channel.guild.id, fresh.id);
  await postCard(fresh);
  require('./modlog').modLog(channel.guild, { action: `honeypot made in #${fresh.name}`, moderator: user });
}

/**
 * Buttons: the counter (does nothing) and Yes/Cancel from ,honeypot create.
 * Everything needed is in the button id, so they keep working after a restart.
 */
async function handleButton(i) {
  if (!i.customId?.startsWith('honeypot:')) return false;
  const [, kind, ownerId] = i.customId.split(':');
  const { tagged, v2 } = require('./ui');
  try {
    if (kind === 'count' || !ownerId) return void (await i.deferUpdate());
    if (i.user.id !== ownerId) {
      return void (await i.reply({ ...v2({ embeds: [tagged(i.user, "that button isn't yours", 'warn')] }), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral }));
    }
    answered.add(i.message.id);
    if (kind === 'no') return void (await i.update(v2({ embeds: [tagged(i.user, 'cancelled, nothing changed', 'warn')] })));
    if (Date.now() - i.message.createdTimestamp > CONFIRM_MS) {
      return void (await i.update(v2({ embeds: [tagged(i.user, 'timed out, nothing changed. run the command again', 'warn')] })));
    }
    if (!i.memberPermissions?.has(P.ManageGuild) && !require('./owners').isBotOwner(i.user.id)) {
      return void (await i.update(v2({ embeds: [tagged(i.user, 'you need the manage server permission for this', 'warn')] })));
    }
    if (isHoneypot(i.guild.id, i.channel.id)) return void (await i.deferUpdate());
    await i.update(v2({ embeds: [tagged(i.user, 'setting up the honeypot...')] }));
    await setup(i.channel, i.user);
  } catch (err) {
    console.error('[honeypot] button failed:', err.message);
  }
  return true;
}
/** purge all remakes a channel with a new id; keep it a honeypot. */
function moved(guildId, oldId, newId) {
  const { caught } = statsOf(guildId, oldId);
  if (remove(guildId, oldId)) { add(guildId, newId); saveStats(guildId, newId, { caught }); }
}

/** The owner and admins can talk in it (to set it up or test) without losing anything. */
function exempt(message) {
  if (message.author.id === message.guild.ownerId || require('./owners').isBotOwner(message.author.id)) return true;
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
  countCatch(message.channel).catch(() => {});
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

const wasAnswered = (id) => answered.has(id);

module.exports = { wasAnswered, check, add, remove, moved, list, isHoneypot, postCard, handleButton, confirmRow, CONFIRM_MS };
