// Moderation the AI proposes in free chat ("nexus warn everyone saying don't install this for Misguidance").
// Safety rules:
//   - only people on the AI whitelist get the tool, and only for commands they could run themselves
//   - nothing happens until that same person clicks Confirm; everything is checked again at that moment
//   - warn / unwarn / mute / unmute only
const {
  MessageFlags, ContainerBuilder, TextDisplayBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, SeparatorBuilder,
} = require('discord.js');
const access = require('./access');
const store = require('./store');
const { modLog } = require('./modlog');
const { canActOn } = require('./cmdutil');
const { parseDuration, formatDuration, v2, embed, icon } = require('./ui');

const ACTIONS = ['warn', 'unwarn', 'mute', 'unmute'];
const actionLog = require('./db').db('aiactions'); // guildId -> last 30 actions done through the AI
const DEFAULT_MUTE = 10 * 60_000;
const MAX_MUTE = 28 * 864e5;
const EXPIRE_MS = 5 * 60_000;
const pending = new Map(); // id -> { guildId, channelId, userId, actions, at }

/** Which of the AI actions this person may use (same rules as typing the command). */
function allowedActions(member) {
  if (!member) return [];
  const { findCommand: find } = require('./commands');
  return ACTIONS.filter((name) => access.check({
    guild: member.guild, member, permissions: member.permissions, userId: member.id, username: member.user.username,
  }, find(name)).ok);
}

/** Text of a message, including Components V2 cards (their text is in text displays, not content). */
function textOf(m) {
  const parts = [m.content || ''];
  const walk = (c) => {
    const j = c?.toJSON ? c.toJSON() : c;
    if (!j) return;
    if (j.type === 10 && j.content) parts.push(j.content);
    for (const k of j.components || []) walk(k);
  };
  for (const c of m.components || []) walk(c);
  for (const e of m.embeds || []) parts.push(e.description || '');
  return parts.join(' ').replace(/<@!?(\d+)>/g, '<@$1>').replace(/\s+/g, ' ').trim();
}

/** Recent chat with user ids, so the AI can say who it means, plus how many warnings those people have. */
async function chatWithIds(message, limit = 30) {
  const history = await message.channel.messages.fetch({ limit, before: message.id }).catch(() => null);
  if (!history) return [];
  const msgs = [...history.values()].reverse();
  const lines = msgs.map((m) => `[id:${m.author.id}] ${m.author.username}${m.author.bot ? ' (bot)' : ''}: ${textOf(m).slice(0, 300)}`);
  const ids = new Set();
  for (const m of msgs) {
    if (!m.author.bot) ids.add(m.author.id);
    for (const [, id] of textOf(m).matchAll(/<@(\d+)>/g)) ids.add(id);
  }
  const done = actionLog.get(message.guild.id, []).filter((e) => Date.now() - e.at < 7 * 864e5).slice(-15);
  if (done.length) {
    lines.push('', 'Moderation you carried out recently (newest last):');
    for (const e of done) lines.push(`- ${new Date(e.at).toISOString().slice(0, 16).replace('T', ' ')} ${e.action} [id:${e.userId}] ${e.username} for "${e.reason}" (asked by ${e.by})`);
    for (const e of done) ids.add(e.userId);
  }
  const recent = store.recentWarnings(message.guild.id, Date.now() - 864e5).slice(-20);
  if (recent.length) {
    lines.push('', 'Warnings given in this server in the last 24 hours (oldest first):');
    for (const w of recent) lines.push(`- [id:${w.userId}] warning ${w.n} for "${w.reason}" by [id:${w.modId}], ${Math.round((Date.now() - w.at) / 60000)} min ago`);
    for (const w of recent) ids.add(w.userId);
  }
  const warned = [...ids].map((id) => [id, store.getWarnings(message.guild.id, id).length]).filter(([, n]) => n);
  if (warned.length) lines.push('', 'Warnings on record right now: ' + warned.map(([id, n]) => `[id:${id}] ${n}`).join(', '));
  return lines;
}

/** Drops ids the bot can't or shouldn't touch; returns [{ member, note }]. */
async function resolveTargets(guild, ctx, ids, action) {
  const out = [];
  for (const id of [...new Set(ids)]) {
    if (!/^\d{15,21}$/.test(id)) continue;
    const member = await guild.members.fetch(id).catch(() => null);
    if (!member || member.user.bot) continue;
    try {
      canActOn(ctx, member, action);
    } catch (err) {
      out.push({ member, skip: err.message });
      continue;
    }
    if (action === 'unmute' && !member.isCommunicationDisabled()) { out.push({ member, skip: "isn't muted" }); continue; }
    if (action === 'unwarn' && !store.getWarnings(guild.id, member.id).length) { out.push({ member, skip: 'has no warnings' }); continue; }
    out.push({ member });
  }
  return out;
}

const label = (a) => {
  if (a.action === 'mute') return `Mute (${formatDuration(a.ms)})`;
  if (a.action === 'unwarn') return a.all ? 'Remove all warnings' : 'Remove latest warning';
  return a.action === 'warn' ? 'Warn' : 'Unmute';
};

/**
 * Shows the AI's plan with Confirm / Cancel. Returns the message payload, or null if there's nothing to do.
 */
async function proposal(message, aiText, actions) {
  const ctx = { user: message.author, member: message.member, guild: message.guild, client: message.client };
  const plan = [];
  for (const a of actions) {
    const ms = a.action === 'mute' ? Math.min(parseDuration(a.duration) || DEFAULT_MUTE, MAX_MUTE) : null;
    const targets = await resolveTargets(message.guild, ctx, a.userIds, a.action);
    const ok = targets.filter((t) => !t.skip);
    if (targets.length) plan.push({ action: a.action, reason: a.reason, ms, all: Boolean(a.all), targets, ids: ok.map((t) => t.member.id) });
  }
  const runnable = plan.filter((p) => p.ids.length);

  const lines = [];
  if (aiText) lines.push(aiText.slice(0, 1500), '');
  for (const p of plan) {
    lines.push(`**${label(p)}** for *${p.reason}*`);
    for (const t of p.targets) lines.push(t.skip ? `-# ~~${t.member.user.username}~~ (${t.skip})` : `- ${t.member} (${t.member.user.username})`);
  }
  if (!runnable.length) {
    lines.push(plan.length ? '-# Nothing left to do.' : `${icon('warn')} I couldn't find anyone in the chat that fits.`);
    return { components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n').slice(0, 3900)))], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
  }

  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  pending.set(id, { guildId: message.guild.id, userId: message.author.id, plan: runnable, at: Date.now() });
  setTimeout(() => pending.delete(id), EXPIRE_MS).unref?.();
  lines.push('', `-# Nothing happens until you confirm. Expires in 5 minutes.`);
  const box = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n').slice(0, 3900)))
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`aiact:yes:${id}:${message.author.id}`).setLabel('Confirm').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`aiact:no:${id}:${message.author.id}`).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    ));
  return { components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

function remember(guildId, entry) {
  actionLog.update(guildId, (list) => [...list, { ...entry, at: Date.now() }].slice(-30), []);
}

/** Runs one planned action for one member. Returns a result line. */
async function runOne(ctx, p, member) {
  const line = await doOne(ctx, p, member);
  if (line.startsWith(icon('approve'))) {
    remember(ctx.guild.id, { action: p.action, userId: member.id, username: member.user.username, reason: p.reason, by: ctx.user.username });
  }
  return line;
}

async function doOne(ctx, p, member) {
  const reason = p.reason;
  canActOn(ctx, member, p.action); // roles may have changed since the proposal
  if (p.action === 'warn') {
    const count = store.addWarning(ctx.guild.id, member.id, ctx.user.id, reason);
    member.send(v2({ embeds: [embed(`You got a warning in **${ctx.guild.name}** for ${reason}`)] })).catch(() => {});
    modLog(ctx.guild, { action: `warn #${count} (via ai)`, target: member.user, moderator: ctx.user, reason });
    return `${icon('approve')} warned ${member} (warning ${count})`;
  }
  if (p.action === 'unwarn') {
    const list = store.getWarnings(ctx.guild.id, member.id);
    if (!list.length) return `${icon('warn')} ${member} has no warnings`;
    if (p.all) {
      const n = store.clearWarnings(ctx.guild.id, member.id);
      modLog(ctx.guild, { action: `clear ${n} warnings (via ai)`, target: member.user, moderator: ctx.user, reason });
      return `${icon('approve')} removed all ${n} warning${n === 1 ? '' : 's'} from ${member}`;
    }
    const removed = store.removeWarning(ctx.guild.id, member.id, list.length);
    modLog(ctx.guild, { action: `unwarn #${list.length} (via ai)`, target: member.user, moderator: ctx.user, reason: removed?.reason });
    return `${icon('approve')} removed warning ${list.length} from ${member} (${removed?.reason || 'no reason'})`;
  }
  if (p.action === 'mute') {
    await member.timeout(p.ms, `${reason} (by ${ctx.user.username} via ai)`);
    modLog(ctx.guild, { action: `mute (${formatDuration(p.ms)}, via ai)`, target: member.user, moderator: ctx.user, reason });
    return `${icon('approve')} muted ${member} for ${formatDuration(p.ms)}`;
  }
  await member.timeout(null, `${reason} (by ${ctx.user.username} via ai)`);
  modLog(ctx.guild, { action: 'unmute (via ai)', target: member.user, moderator: ctx.user, reason });
  return `${icon('approve')} unmuted ${member}`;
}

/** Confirm / Cancel buttons. */
async function handleButton(i) {
  if (!i.customId?.startsWith('aiact:')) return false;
  const [, kind, id, ownerId] = i.customId.split(':');
  const box = (text) => ({ components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(text.slice(0, 3900)))], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
  try {
    if (i.user.id !== ownerId) {
      return void (await i.reply({ ...box(`${icon('warn')} only the person who asked can confirm this`), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral }));
    }
    const job = pending.get(id);
    if (kind === 'no') { pending.delete(id); return void (await i.update(box(`${icon('warn')} Cancelled, nothing was done.`))); }
    if (!job || Date.now() - job.at > EXPIRE_MS) return void (await i.update(box(`${icon('warn')} This expired (or the bot restarted). Ask again.`)));
    pending.delete(id);
    await i.update(box('Working on it...'));

    const member = await i.guild.members.fetch(i.user.id);
    const ctx = { user: i.user, member, guild: i.guild, client: i.client };
    const allowed = allowedActions(member);
    const results = [];
    for (const p of job.plan) {
      if (!allowed.includes(p.action)) { results.push(`${icon('deny')} you can't ${p.action} anymore`); continue; }
      for (const uid of p.ids) {
        const target = await i.guild.members.fetch(uid).catch(() => null);
        if (!target) { results.push(`${icon('deny')} <@${uid}> left the server`); continue; }
        try { results.push(await runOne(ctx, p, target)); } catch (err) { results.push(`${icon('deny')} ${target}: ${err.message}`); }
      }
    }
    await i.editReply(box(`**Done** (confirmed by ${i.user})\n${results.join('\n')}`));
  } catch (err) {
    console.error('[ai actions] button failed:', err.message);
  }
  return true;
}

module.exports = { textOf, allowedActions, chatWithIds, proposal, handleButton, ACTIONS };
