// Every command lives here. Each one works as a slash command (/ban) and a prefix command (,ban).
//
//   name, aliases   what you type
//   category        'moderation' or 'other' (used by the help menu)
//   short           one line for the slash command list and help menu (max 100 chars)
//   info            the longer explanation shown in help
//   args            what the command takes (see args.js for the types)
//   perms           permission the person needs
//   run(ctx, a)     does the thing. `a` holds the args by name
const {
  SlashCommandBuilder, PermissionFlagsBits: P, ChannelType,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ComponentType, MessageFlags,
} = require('discord.js');
const store = require('./store');
const { modLog } = require('./modlog');
const { config } = require('./config');
const { getHelpReply } = require('./ai');
const { embed, tagged, withAuthor, permName, formatDuration, parseDuration } = require('./ui');
const { ArgError } = require('./args');

const MAX_TIMEOUT = 28 * 864e5;
const DEFAULT_MUTE = 10 * 6e4;

// ------------------------------------------------------------------ checks

/** Can the person running the command (and the bot) act on this member? Throws a friendly error if not. */
function canActOn(ctx, member, verb) {
  if (!member) return;
  if (member.id === ctx.user.id) throw new ArgError(`you can't ${verb} yourself`);
  if (member.id === ctx.client.user.id) throw new ArgError(`i can't ${verb} myself`);
  if (member.id === ctx.guild.ownerId) throw new ArgError(`you can't ${verb} the server owner`);
  const isOwner = ctx.user.id === ctx.guild.ownerId;
  if (!isOwner && ctx.member.roles.highest.position <= member.roles.highest.position) {
    throw new ArgError(`you can't ${verb} ${member.user.username}, their role is the same or higher than yours`);
  }
  if (ctx.guild.members.me.roles.highest.position <= member.roles.highest.position) {
    throw new ArgError(`i can't ${verb} ${member.user.username}, their role is higher than mine. move my role up in server settings`);
  }
}

function canUseRole(ctx, role) {
  if (role.managed || role.id === ctx.guild.id) throw new ArgError(`${role.name} can't be given out by hand`);
  const isOwner = ctx.user.id === ctx.guild.ownerId;
  if (!isOwner && ctx.member.roles.highest.position <= role.position) throw new ArgError(`${role.name} is the same or higher than your top role`);
  if (ctx.guild.members.me.roles.highest.position <= role.position) throw new ArgError(`${role.name} is higher than my role, so i can't manage it`);
}

const reasonText = (r) => r || 'no reason given';
const forReason = (r) => (r ? ` for ${r}` : '');
const who = (user) => `**${user.username}**`;

// ------------------------------------------------------------------ purge helpers

async function deleteRecent(channel, count) {
  let left = count;
  let deleted = 0;
  let tooOld = false;
  const cutoff = Date.now() - 14 * 864e5 + 60e3; // discord can't bulk delete messages older than 14 days
  while (left > 0) {
    const batch = await channel.messages.fetch({ limit: Math.min(100, left) });
    if (!batch.size) break;
    const fresh = batch.filter((m) => m.createdTimestamp > cutoff);
    if (fresh.size) deleted += (await channel.bulkDelete(fresh, true)).size;
    if (fresh.size < batch.size) { tooOld = true; break; }
    left -= batch.size;
    if (batch.size < 100) break;
  }
  return { deleted, tooOld };
}

async function purgeAll(ctx) {
  const channel = ctx.channel;
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('purgeall:yes').setLabel('yes, delete everything').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('purgeall:no').setLabel('cancel').setStyle(ButtonStyle.Secondary),
  );
  const msg = await ctx.reply({
    embeds: [embed(
      `${ctx.user}: this deletes every message in ${channel}.\n` +
      'the channel gets remade with the same name, settings and permissions, so it will just be empty after.\n\n' +
      'you have 30 seconds to confirm.',
      'purge all',
    )],
    components: [row],
  });

  const click = await msg.awaitMessageComponent({
    componentType: ComponentType.Button,
    filter: (i) => i.user.id === ctx.user.id,
    time: 30_000,
  }).catch(() => null);

  if (!click) {
    return msg.edit({ embeds: [tagged(ctx.user, 'timed out, nothing was deleted')], components: [] }).catch(() => {});
  }
  if (click.customId === 'purgeall:no') {
    return click.update({ embeds: [tagged(ctx.user, 'cancelled, nothing was deleted')], components: [] });
  }

  await click.update({ embeds: [tagged(ctx.user, 'clearing the channel...')], components: [] });
  const fresh = await channel.clone({ reason: `purge all by ${ctx.user.username}` });
  await fresh.setPosition(channel.position).catch(() => {});
  await channel.delete(`purge all by ${ctx.user.username}`);
  await fresh.send({ embeds: [tagged(ctx.user, 'cleared this channel')], allowedMentions: { parse: [] } });
  modLog(ctx.guild, { action: `purge all in #${fresh.name}`, moderator: ctx.user });
}

// ------------------------------------------------------------------ help

function categoryList(cat) {
  return commands.filter((c) => c.category === cat).map((c) => `\`${c.name}\``).join(' ');
}

function helpHome(ctx) {
  const name = ctx.client.user.username.toLowerCase();
  return withAuthor(embed(
    `hey, i'm ${name}. i hang out in the ${config.projectName.toLowerCase()} server, answer questions about the app when people get stuck, ` +
    'and give the mods a few tools to keep things tidy.\n\n' +
    `you can use my commands with \`${config.prefix}\` in front (like \`${config.prefix}ban\`) or as slash commands.`,
    `${name} help`,
  ), ctx.user).addFields(
    { name: 'moderation', value: categoryList('moderation') },
    { name: 'other', value: categoryList('other') },
  ).setFooter({ text: 'pick a command from the menu below to see how it works' });
}

/** "command: ban" page: short info, then syntax + example in one code block. */
function usageEmbed(ctx, cmd, prefix) {
  const p = prefix ?? (ctx.isSlash ? '/' : config.prefix);
  const block = [`syntax: ${usageOf(cmd, p)}`];
  if (cmd.example) block.push(`example: ${p}${cmd.example}`);
  return embed(`${cmd.info}\n\`\`\`\n${block.join('\n')}\n\`\`\``, `command: ${cmd.name}`)
    .setAuthor({ name: `${ctx.client.user.username.toLowerCase()} help`, iconURL: ctx.client.user.displayAvatarURL?.() });
}

function helpFor(ctx, cmd) {
  return usageEmbed(ctx, cmd)
    .addFields(
      { name: 'aliases', value: cmd.aliases?.length ? cmd.aliases.join(', ') : 'none', inline: true },
      { name: 'parameters', value: cmd.args.length ? cmd.args.map((a) => a.name).join(', ') : 'none', inline: true },
      { name: 'information', value: cmd.perms ? `needs ${permName(cmd.perms)}` : 'anyone can use it', inline: true },
    )
    .setFooter({ text: `module: ${cmd.category}  ·  <> required, [] optional` });
}

function helpMenu(selected) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('help:select')
    .setPlaceholder('select command')
    .addOptions(
      { label: 'overview', value: '__home', description: 'back to the start', default: selected === '__home' },
      ...commands.map((c) => ({ label: c.name, value: c.name, description: c.short.slice(0, 100), default: selected === c.name })),
    );
  return new ActionRowBuilder().addComponents(menu);
}

async function showHelp(ctx, start) {
  const first = start ? helpFor(ctx, start) : helpHome(ctx);
  const msg = await ctx.reply({ embeds: [first], components: [helpMenu(start?.name)] });

  const collector = msg.createMessageComponentCollector({ componentType: ComponentType.StringSelect, time: 5 * 60_000 });
  collector.on('collect', async (i) => {
    if (i.user.id !== ctx.user.id) {
      return i.reply({ embeds: [tagged(i.user, `this menu belongs to **${ctx.user.username}**, use \`${config.prefix}help\` to get your own`)], flags: MessageFlags.Ephemeral });
    }
    const value = i.values[0];
    const cmd = commands.find((c) => c.name === value);
    await i.update({ embeds: [cmd ? helpFor(ctx, cmd) : helpHome(ctx)], components: [helpMenu(value)] });
  });
  collector.on('end', () => msg.edit({ components: [] }).catch(() => {}));
}

// ------------------------------------------------------------------ the commands

const user = (required = true, description = 'who') => ({ name: 'user', type: 'user', required, description });
const member = (required = true, description = 'who') => ({ name: 'user', type: 'member', required, description });
const reason = { name: 'reason', type: 'text', description: 'why (shows in the audit log)' };
const channelArg = { name: 'channel', type: 'channel', description: 'which channel (default: this one)' };

const commands = [
  // ---- moderation
  {
    name: 'ban', category: 'moderation', perms: P.BanMembers,
    short: 'ban someone from the server',
    info: "bans someone so they can't come back until they're unbanned. works on people who already left too, just use their id.",
    args: [user(), reason], example: 'ban @tom posting scam links',
    async run(ctx, a) {
      canActOn(ctx, a.user.member, 'ban');
      await ctx.guild.members.ban(a.user.user.id, { reason: `${reasonText(a.reason)} (by ${ctx.user.username})` });
      await ctx.ok(`banned ${who(a.user.user)}${forReason(a.reason)}`);
      modLog(ctx.guild, { action: 'ban', target: a.user.user, moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'unban', category: 'moderation', perms: P.BanMembers,
    short: 'let a banned person back in',
    info: "removes someone's ban so they can join again. you'll need their user id since they're not in the server.",
    args: [user(true, 'their user id'), reason], example: 'unban 123456789012345678 appealed',
    async run(ctx, a) {
      const ban = await ctx.guild.bans.fetch(a.user.user.id).catch(() => null);
      if (!ban) throw new ArgError(`${a.user.user.username} isn't banned`);
      await ctx.guild.members.unban(a.user.user.id, `${reasonText(a.reason)} (by ${ctx.user.username})`);
      await ctx.ok(`unbanned ${who(a.user.user)}${forReason(a.reason)}`);
      modLog(ctx.guild, { action: 'unban', target: a.user.user, moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'kick', category: 'moderation', perms: P.KickMembers,
    short: 'kick someone out (they can rejoin with an invite)',
    info: "removes someone from the server. unlike a ban they can come back if they have an invite, so there's no unkick.",
    args: [member(), reason], example: 'kick @tom calm down and come back later',
    async run(ctx, a) {
      canActOn(ctx, a.user.member, 'kick');
      await a.user.member.kick(`${reasonText(a.reason)} (by ${ctx.user.username})`);
      await ctx.ok(`kicked ${who(a.user.user)}${forReason(a.reason)}`);
      modLog(ctx.guild, { action: 'kick', target: a.user.user, moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'mute', aliases: ['timeout'], category: 'moderation', perms: P.ModerateMembers,
    short: "stop someone from talking for a while",
    info: "puts someone in timeout so they can't send messages or join voice. give a time like 10m, 2h or 1d (max 28d). if you leave it out it's 10 minutes.",
    args: [member(), { name: 'time', type: 'duration', description: 'how long, like 10m, 2h, 1d (default 10m)' }, reason],
    example: 'mute @tom 1h spamming',
    async run(ctx, a) {
      canActOn(ctx, a.user.member, 'mute');
      const ms = a.time || DEFAULT_MUTE;
      if (ms > MAX_TIMEOUT) throw new ArgError('discord only allows up to 28 days');
      await a.user.member.timeout(ms, `${reasonText(a.reason)} (by ${ctx.user.username})`);
      await ctx.ok(`muted ${who(a.user.user)} for **${formatDuration(ms)}**${a.reason ? ` (${a.reason})` : ''}`);
      modLog(ctx.guild, { action: `mute (${formatDuration(ms)})`, target: a.user.user, moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'unmute', aliases: ['untimeout'], category: 'moderation', perms: P.ModerateMembers,
    short: 'take someone out of timeout early',
    info: 'ends a mute early so they can talk again.',
    args: [member(), reason], example: 'unmute @tom',
    async run(ctx, a) {
      if (!a.user.member.isCommunicationDisabled()) throw new ArgError(`${a.user.user.username} isn't muted`);
      canActOn(ctx, a.user.member, 'unmute');
      await a.user.member.timeout(null, `${reasonText(a.reason)} (by ${ctx.user.username})`);
      await ctx.ok(`unmuted ${who(a.user.user)}`);
      modLog(ctx.guild, { action: 'unmute', target: a.user.user, moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'warn', category: 'moderation', perms: P.ModerateMembers,
    short: 'give someone a warning',
    info: "adds a warning to someone's record and dms them about it. you can see them with warnings and take one back with unwarn.",
    args: [user(), { ...reason, required: true, description: 'what they did' }], example: 'warn @tom no spamming in general',
    async run(ctx, a) {
      if (a.user.member) canActOn(ctx, a.user.member, 'warn');
      const count = store.addWarning(ctx.guild.id, a.user.user.id, ctx.user.id, a.reason);
      await ctx.ok(`warned ${who(a.user.user)} for ${a.reason}, that's warning \`${count}\``);
      a.user.user.send({ embeds: [embed(`you got a warning in **${ctx.guild.name}** for ${a.reason}`)] }).catch(() => {});
      modLog(ctx.guild, { action: `warn #${count}`, target: a.user.user, moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'unwarn', aliases: ['delwarn'], category: 'moderation', perms: P.ModerateMembers,
    short: 'take back one of their warnings',
    info: "removes one warning. use warnings first to see the numbers, then unwarn with the number you want gone.",
    args: [user(), { name: 'number', type: 'integer', required: true, min: 1, description: 'which warning (see warnings)' }],
    example: 'unwarn @tom 2',
    async run(ctx, a) {
      const removed = store.removeWarning(ctx.guild.id, a.user.user.id, a.number);
      if (!removed) throw new ArgError(`${a.user.user.username} doesn't have a warning number ${a.number}`);
      await ctx.ok(`removed warning \`${a.number}\` from ${who(a.user.user)} (${removed.reason})`);
      modLog(ctx.guild, { action: `unwarn #${a.number}`, target: a.user.user, moderator: ctx.user, reason: removed.reason });
    },
  },
  {
    name: 'warnings', aliases: ['warns'], category: 'moderation', perms: P.ModerateMembers,
    short: "see someone's warnings",
    info: 'lists every warning someone has, who gave it and when.',
    args: [user()], example: 'warnings @tom',
    async run(ctx, a) {
      const list = store.getWarnings(ctx.guild.id, a.user.user.id);
      if (!list.length) return ctx.ok(`${who(a.user.user)} has no warnings`);
      const lines = list.map((w, n) => `\`${n + 1}\` ${w.reason} - by <@${w.modId}> <t:${Math.floor(w.at / 1000)}:R>`);
      return ctx.reply({ embeds: [withAuthor(embed(lines.join('\n').slice(0, 4000), `warnings for ${a.user.user.username}`), ctx.user)
        .setFooter({ text: `${list.length} warning${list.length === 1 ? '' : 's'}` })] });
    },
  },
  {
    name: 'clearwarns', aliases: ['clearwarnings'], category: 'moderation', perms: P.ModerateMembers,
    short: "wipe all of someone's warnings",
    info: 'deletes every warning someone has, for a clean slate.',
    args: [user()], example: 'clearwarns @tom',
    async run(ctx, a) {
      const n = store.clearWarnings(ctx.guild.id, a.user.user.id);
      await ctx.ok(n ? `cleared **${n}** warning${n === 1 ? '' : 's'} from ${who(a.user.user)}` : `${who(a.user.user)} had no warnings`);
      if (n) modLog(ctx.guild, { action: 'clear warnings', target: a.user.user, moderator: ctx.user });
    },
  },
  {
    name: 'purge', aliases: ['clear'], category: 'moderation', perms: P.ManageMessages,
    short: 'delete a bunch of messages, or all of them',
    info: 'deletes the last few messages in this channel. with a prefix the number counts your own command message too. ' +
      '`purge all` wipes the whole channel (it asks first). discord won\'t let bots bulk delete messages older than 2 weeks, so those get skipped.',
    args: [{ name: 'amount', type: 'word', required: true, description: 'how many (up to 1000), or "all"' }],
    example: 'purge 20',
    async run(ctx, a) {
      if (a.amount.toLowerCase() === 'all') return purgeAll(ctx);
      const n = Number(a.amount);
      if (!Number.isInteger(n) || n < 1) throw new ArgError('give me a number like 20, or "all"');
      if (n > 1000) throw new ArgError('i can do up to 1000 at a time');

      if (ctx.isSlash) await ctx.interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const { deleted, tooOld } = await deleteRecent(ctx.channel, n);
      const text = `deleted ${deleted} message${deleted === 1 ? '' : 's'}` + (tooOld ? '\nsome were older than 2 weeks, so i skipped those' : '');
      if (ctx.isSlash) await ctx.interaction.editReply({ embeds: [tagged(ctx.user, text)] });
      else {
        const note = await ctx.channel.send({ embeds: [tagged(ctx.user, text)], allowedMentions: { parse: [] } });
        setTimeout(() => note.delete().catch(() => {}), 4000);
      }
      modLog(ctx.guild, { action: `purge ${deleted} in #${ctx.channel.name}`, moderator: ctx.user });
    },
  },
  {
    name: 'lock', category: 'moderation', perms: P.ManageChannels,
    short: 'stop everyone from talking in a channel',
    info: 'locks a channel so regular members can read it but not send messages. use unlock to open it again.',
    args: [channelArg, reason], example: 'lock #general raid',
    async run(ctx, a) {
      const ch = a.channel || ctx.channel;
      await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: false }, { reason: reasonText(a.reason) });
      await ctx.ok(`locked ${ch}`);
      modLog(ctx.guild, { action: `lock #${ch.name}`, moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'unlock', category: 'moderation', perms: P.ManageChannels,
    short: 'let people talk in a locked channel again',
    info: 'opens a locked channel back up.',
    args: [channelArg, reason], example: 'unlock #general',
    async run(ctx, a) {
      const ch = a.channel || ctx.channel;
      await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: null }, { reason: reasonText(a.reason) });
      await ctx.ok(`unlocked ${ch}`);
      modLog(ctx.guild, { action: `unlock #${ch.name}`, moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'hide', category: 'moderation', perms: P.ManageChannels,
    short: 'hide a channel from regular members',
    info: "makes a channel invisible to regular members. staff with their own access can still see it. use unhide to show it again.",
    args: [channelArg, reason], example: 'hide #events',
    async run(ctx, a) {
      const ch = a.channel || ctx.channel;
      await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { ViewChannel: false }, { reason: reasonText(a.reason) });
      await ctx.ok(`hid ${ch}`);
      modLog(ctx.guild, { action: `hide #${ch.name}`, moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'unhide', category: 'moderation', perms: P.ManageChannels,
    short: 'show a hidden channel again',
    info: 'makes a hidden channel visible to everyone again.',
    args: [channelArg, reason], example: 'unhide #events',
    async run(ctx, a) {
      const ch = a.channel || ctx.channel;
      await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { ViewChannel: null }, { reason: reasonText(a.reason) });
      await ctx.ok(`${ch} is visible again`);
      modLog(ctx.guild, { action: `unhide #${ch.name}`, moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'slowmode', aliases: ['slow'], category: 'moderation', perms: P.ManageChannels,
    short: 'make people wait between messages',
    info: 'sets how long people have to wait between messages in this channel. use a time like 5s, 1m or 1h (max 6h), or `off` to turn it off.',
    args: [{ name: 'time', type: 'word', required: true, description: 'like 5s, 30s, 1m, or off' }], example: 'slowmode 10s',
    async run(ctx, a) {
      const raw = a.time.toLowerCase();
      let secs;
      if (['off', '0', 'none', 'stop'].includes(raw)) secs = 0;
      else if (/^\d+$/.test(raw)) secs = Number(raw);
      else {
        const ms = parseDuration(raw);
        if (!ms) throw new ArgError(`"${a.time}" isn't a time. try 5s, 1m or off`);
        secs = Math.round(ms / 1000);
      }
      if (secs > 21600) throw new ArgError('slowmode can be 6 hours at most');
      await ctx.channel.setRateLimitPerUser(secs);
      await ctx.ok(secs ? `set slowmode to **${formatDuration(secs * 1000)}**` : 'turned slowmode off');
    },
  },
  {
    name: 'nick', aliases: ['nickname'], category: 'moderation', perms: P.ManageNicknames,
    short: "change someone's nickname, or reset it",
    info: "sets someone's nickname in this server. leave the name out to reset it back to normal.",
    args: [member(), { name: 'name', type: 'text', description: 'new nickname (leave empty to reset)' }],
    example: 'nick @tom tommy',
    async run(ctx, a) {
      if (a.user.member.id !== ctx.user.id) canActOn(ctx, a.user.member, 'rename');
      if (a.name && a.name.length > 32) throw new ArgError('nicknames can be 32 characters at most');
      await a.user.member.setNickname(a.name || null, `by ${ctx.user.username}`);
      await ctx.ok(a.name ? `changed ${who(a.user.user)}'s nickname to **${a.name}**` : `reset ${who(a.user.user)}'s nickname`);
    },
  },
  {
    name: 'addrole', aliases: ['giverole'], category: 'moderation', perms: P.ManageRoles,
    short: 'give someone a role',
    info: 'gives someone a role. you can use the role mention, its id, or just type its name.',
    args: [member(), { name: 'role', type: 'role', required: true, description: 'which role' }], example: 'addrole @tom helper',
    async run(ctx, a) {
      canUseRole(ctx, a.role);
      if (a.user.member.roles.cache.has(a.role.id)) throw new ArgError(`${a.user.user.username} already has ${a.role.name}`);
      await a.user.member.roles.add(a.role, `by ${ctx.user.username}`);
      await ctx.ok(`gave ${a.role} to ${who(a.user.user)}`);
      modLog(ctx.guild, { action: `add role ${a.role.name}`, target: a.user.user, moderator: ctx.user });
    },
  },
  {
    name: 'removerole', aliases: ['takerole'], category: 'moderation', perms: P.ManageRoles,
    short: 'take a role away from someone',
    info: 'removes a role from someone. same as addrole, you can use the mention, id or name.',
    args: [member(), { name: 'role', type: 'role', required: true, description: 'which role' }], example: 'removerole @tom helper',
    async run(ctx, a) {
      canUseRole(ctx, a.role);
      if (!a.user.member.roles.cache.has(a.role.id)) throw new ArgError(`${a.user.user.username} doesn't have ${a.role.name}`);
      await a.user.member.roles.remove(a.role, `by ${ctx.user.username}`);
      await ctx.ok(`removed ${a.role} from ${who(a.user.user)}`);
      modLog(ctx.guild, { action: `remove role ${a.role.name}`, target: a.user.user, moderator: ctx.user });
    },
  },

  // ---- other
  {
    name: 'help', aliases: ['commands', 'h'], category: 'other',
    short: 'see what i can do',
    info: 'shows info about the bot and a menu where you can look up any command.',
    args: [{ name: 'command', type: 'word', description: 'jump straight to one command' }], example: 'help ban',
    async run(ctx, a) {
      let start = null;
      if (a.command) {
        start = findCommand(a.command.replace(/^[/,]/, ''));
        if (!start) throw new ArgError(`there's no command called ${a.command}`);
      }
      return showHelp(ctx, start);
    },
  },
  {
    name: 'ping', category: 'other',
    short: "check if i'm awake",
    info: 'shows how fast i can talk to discord right now.',
    args: [], example: 'ping',
    async run(ctx) {
      await ctx.ok(`pong, **${Math.round(ctx.client.ws.ping)}ms**`);
    },
  },
  {
    name: 'ask', category: 'other',
    short: `ask me something about ${config.projectName.toLowerCase()}`,
    info: `ask anything about ${config.projectName.toLowerCase()} and i'll answer from what i know about the app.`,
    args: [{ name: 'question', type: 'text', required: true, description: 'your question' }], example: 'ask how do i export to roblox',
    async run(ctx, a) {
      if (ctx.isSlash) await ctx.interaction.deferReply();
      const answer = await getHelpReply(`${ctx.user.username}: ${a.question}`, [], { direct: true, noFallback: true });
      const text = answer || "i'm not sure about that one. a helper or mod will get back to you";
      const payload = { embeds: [tagged(ctx.user, text)], allowedMentions: { parse: [] } };
      return ctx.isSlash ? ctx.interaction.editReply(payload) : ctx.reply(payload);
    },
  },
  {
    name: 'say', category: 'other', perms: P.ManageMessages,
    short: 'make me post a message',
    info: "posts a message as me. with a prefix your command gets deleted so it looks clean. pings won't go off.",
    args: [channelArg, { name: 'message', type: 'text', required: true, description: 'what to say' }], example: 'say #announcements update is out',
    async run(ctx, a) {
      const ch = a.channel || ctx.channel;
      await ch.send({ content: a.message, allowedMentions: { parse: [] } });
      if (ctx.isSlash) await ctx.interaction.reply({ embeds: [tagged(ctx.user, `sent in ${ch}`)], flags: MessageFlags.Ephemeral });
      else ctx.message.delete().catch(() => {});
    },
  },
  {
    name: 'triggers', category: 'other', perms: P.ManageMessages,
    short: 'list the auto reply triggers',
    info: 'shows the keyword auto replies set up in config.json and which words set them off.',
    args: [], example: 'triggers',
    async run(ctx) {
      const lines = config.triggers.map((t) => {
        const parts = [];
        if (t.all?.length) parts.push(`needs all of: ${t.all.join(', ')}`);
        if (t.any?.length) parts.push(`and one of: ${t.any.join(', ')}`);
        return `\`${config.triggers.indexOf(t) + 1}\` **${t.name}**\n${parts.join('\n')}`;
      });
      await ctx.reply({ embeds: [withAuthor(embed(lines.join('\n\n').slice(0, 4000) || 'no triggers set up', 'auto replies'), ctx.user)] });
    },
  },
];

// ------------------------------------------------------------------ lookup, usage, slash builders

function findCommand(name) {
  const n = String(name).toLowerCase();
  return commands.find((c) => c.name === n || c.aliases?.includes(n));
}

function usageOf(cmd, prefix) {
  const parts = cmd.args.map((s) => (s.required ? `<${s.name}>` : `[${s.name}]`));
  return [`${prefix}${cmd.name}`, ...parts].join(' ');
}

function toSlash(cmd) {
  const b = new SlashCommandBuilder().setName(cmd.name).setDescription(cmd.short.slice(0, 100)).setDMPermission(false);
  if (cmd.perms) b.setDefaultMemberPermissions(cmd.perms);
  // discord wants required options first
  const ordered = [...cmd.args.filter((s) => s.required), ...cmd.args.filter((s) => !s.required)];
  for (const s of ordered) {
    const opt = (o) => o.setName(s.name).setDescription(s.description.slice(0, 100)).setRequired(Boolean(s.required));
    switch (s.type) {
      case 'user': case 'member': b.addUserOption(opt); break;
      case 'integer': b.addIntegerOption((o) => { opt(o); if (s.min !== undefined) o.setMinValue(s.min); if (s.max !== undefined) o.setMaxValue(s.max); return o; }); break;
      case 'channel': b.addChannelOption((o) => opt(o).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)); break;
      case 'role': b.addRoleOption(opt); break;
      case 'word':
        if (cmd.name === 'help') {
          b.addStringOption((o) => opt(o).addChoices(...commands.slice(0, 25).map((c) => ({ name: c.name, value: c.name }))));
          break;
        }
        b.addStringOption(opt); break;
      default: b.addStringOption(opt);
    }
  }
  return b;
}

const slashData = () => commands.map((c) => toSlash(c).toJSON());

module.exports = { commands, findCommand, usageOf, slashData, helpFor, usageEmbed };
