// Things that happen on their own: snipe saving, afk, reminders, welcome / goodbye, autorole, new-account kicks.
const { db } = require('./db');
const settings = require('./settings');
const { embed, tagged, v2, box } = require('./ui');
const { modLog } = require('./modlog');

const snipes = new Map();      // channelId -> [{ author, avatar, content, image, at }] newest first
const editSnipes = new Map();  // channelId -> { author, avatar, before, after, at }
const afk = db('afk');         // "guildId:userId" -> { reason, at }
const reminders = db('reminders');

const hidden = new Set(); // message ids deleted by automod
function hideFromSnipe(id) {
  hidden.add(id);
  setTimeout(() => hidden.delete(id), 60_000).unref?.();
}

function onDelete(message) {
  if (message.partial || !message.guild || message.author?.bot) return;
  if (hidden.has(message.id)) return;
  if (!message.content && !message.attachments.size) return;
  const list = snipes.get(message.channel.id) || [];
  list.unshift({
    author: message.author.username,
    avatar: message.author.displayAvatarURL(),
    content: message.content,
    image: message.attachments.find((x) => x.contentType?.startsWith('image/'))?.url || null,
    at: Date.now(),
  });
  snipes.set(message.channel.id, list.slice(0, 20));
}

function onEdit(before, after) {
  if (before.partial || !before.guild || before.author?.bot || before.content === after.content) return;
  editSnipes.set(before.channel.id, {
    author: before.author.username, avatar: before.author.displayAvatarURL(),
    before: before.content, after: after.content, at: Date.now(),
  });
}

/** Clears your afk when you talk, and tells people when they ping someone who is afk. */
async function onMessage(message) {
  if (!message.guild || message.author.bot) return;
  const mine = `${message.guild.id}:${message.author.id}`;
  const prefix = settings.prefixFor(message.guild.id);
  if (afk.get(mine) && !message.content.toLowerCase().startsWith(`${prefix}afk`)) {
    const was = afk.get(mine);
    afk.delete(mine);
    const mins = Math.max(1, Math.round((Date.now() - was.at) / 60000));
    message.channel.send(v2({ embeds: [tagged(message.author, `welcome back, you were away for ${mins} minute${mins === 1 ? '' : 's'}`)] })).catch(() => {});
  }
  for (const user of message.mentions.users.values()) {
    const away = afk.get(`${message.guild.id}:${user.id}`);
    if (away && user.id !== message.author.id) {
      message.channel.send(v2({ embeds: [tagged(message.author, `**${user.username}** is afk: ${away.reason} - <t:${Math.floor(away.at / 1000)}:R>`)] })).catch(() => {});
      break;
    }
  }
}

function fill(text, member) {
  return text
    .replace(/\{user\}/g, `${member}`)
    .replace(/\{name\}/g, member.user.username)
    .replace(/\{server\}/g, member.guild.name)
    .replace(/\{count\}/g, String(member.guild.memberCount));
}

async function greet(member, kind) {
  const g = settings.get(member.guild.id)[kind];
  if (!g) return;
  const ch = member.guild.channels.cache.get(g.channelId);
  if (!ch?.isTextBased()) return;
  const box = embed(fill(g.message, member)).setThumbnail(member.user.displayAvatarURL({ size: 256 }));
  await ch.send(v2({ embeds: [box], allowedMentions: { users: kind === 'welcome' ? [member.id] : [] } })).catch(() => {});
}

async function onJoin(member) {
  const s = settings.get(member.guild.id);
  if (s.minAccountAgeDays > 0 && !member.user.bot) {
    const ageDays = (Date.now() - member.user.createdTimestamp) / 864e5;
    if (ageDays < s.minAccountAgeDays) {
      await member.send(v2({ embeds: [box(`Your account is too new to join **${member.guild.name}**. Try again in a few days.`)] })).catch(() => {});
      await member.kick(`account younger than ${s.minAccountAgeDays} days`).catch(() => {});
      modLog(member.guild, { action: 'new account kicked', target: member.user, reason: `account is ${ageDays.toFixed(1)} days old` });
      return;
    }
  }
  if (s.autoroleId) await member.roles.add(s.autoroleId, 'autorole').catch((err) => console.warn('[autorole]', err.message));
  await greet(member, 'welcome');
}

const onLeave = (member) => greet(member, 'goodbye');

/** Sends reminders that are due. Runs every 15 seconds. */
function startReminders(client) {
  const tick = async () => {
    const now = Date.now();
    for (const [id, r] of reminders.entries()) {
      if (r.at > now) continue;
      reminders.delete(id);
      const text = `<@${r.userId}> reminder from <t:${Math.floor(r.made / 1000)}:R>: **${r.text}**`;
      const ch = await client.channels.fetch(r.channelId).catch(() => null);
      const body = v2({ embeds: [box(text)], allowedMentions: { users: [r.userId] } });
      const sent = ch && (await ch.send(body).catch(() => null));
      if (!sent) {
        const user = await client.users.fetch(r.userId).catch(() => null);
        await user?.send(body).catch(() => {});
      }
    }
  };
  setInterval(tick, 15_000).unref();
  tick();
}

module.exports = { hideFromSnipe, snipes, editSnipes, afk, onDelete, onEdit, onMessage, onJoin, onLeave, startReminders };
