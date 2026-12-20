// Every command lives here. Each one works as a slash command (/ban) and a prefix command (,ban).
//
//   name, aliases   what you type
//   category        'moderation' or 'other' (shown on the help page)
//   short           one line for the slash command list and usage embed (max 100 chars)
//   info            the longer explanation shown in help
//   args            what the command takes (see args.js for the types)
//   perms           permission the person needs
//   run(ctx, a)     does the thing. `a` holds the args by name
const {
  SlashCommandBuilder, PermissionFlagsBits: P, ChannelType,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags, StringSelectMenuBuilder,
  ContainerBuilder, SectionBuilder, ThumbnailBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, parseEmoji,
} = require('discord.js');
const store = require('./store');
const { modLog } = require('./modlog');
const { config } = require('./config');
const { getHelpReply, isFreeChatUser } = require('./ai');
const { v2, icon, textBox, line, embed, tagged, sentence, withAuthor, permName, formatDuration, parseDuration } = require('./ui');
const { ArgError } = require('./args');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

/** Version info from git: 1.0.<number of commits>, when the code last changed, and what changed. */
function versionInfo() {
  const pkg = require('../package.json');
  const [major, minor] = pkg.version.split('.');
  const git = (...args) => execFileSync('git', args, { cwd: ROOT, timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  try {
    return {
      version: `${major}.${minor}.${git('rev-list', '--count', 'HEAD')}`,
      updated: Number(git('log', '-1', '--format=%ct')),
      change: git('log', '-1', '--no-merges', '--format=%s'),
      commit: git('rev-parse', '--short', 'HEAD'),
    };
  } catch {
    // not a git clone (e.g. uploaded to a panel host): fall back to package.json + file dates
    const updated = Math.floor(fs.statSync(path.join(ROOT, 'src')).mtimeMs / 1000);
    return { version: pkg.version, updated, change: null, commit: null };
  }
}

const askCooldown = new Map(); // userId -> last ,ask (stops one person burning the daily AI limit)
const imageCooldown = new Map(); // userId -> last ,imagine
const MAX_TIMEOUT = 28 * 864e5;
const DEFAULT_MUTE = 10 * 6e4;

const { canActOn, canUseRole, reasonText, forReason, who } = require('./cmdutil');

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
    new ButtonBuilder().setCustomId('purgeall:yes').setLabel('Yes, delete everything').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('purgeall:no').setLabel('Cancel').setStyle(ButtonStyle.Secondary),
  );
  const msg = await ctx.reply({
    embeds: [tagged(ctx.user,
      `this deletes **every** message in ${channel}. the channel gets remade with the same name, settings and permissions, ` +
      'so it will just be empty after. you have 30 seconds to confirm.', 'warn')],
    components: [row],
  });

  const click = await msg.awaitMessageComponent({
    componentType: ComponentType.Button,
    filter: (i) => i.user.id === ctx.user.id,
    time: 30_000,
  }).catch(() => null);

  if (!click) {
    return msg.edit(v2({ embeds: [tagged(ctx.user, 'timed out, nothing was deleted', 'warn')] })).catch(() => {});
  }
  if (click.customId === 'purgeall:no') {
    return click.update(v2({ embeds: [tagged(ctx.user, 'cancelled, nothing was deleted', 'warn')] }));
  }

  await click.update(v2({ embeds: [tagged(ctx.user, 'clearing the channel...')] }));
  const fresh = await channel.clone({ reason: `purge all by ${ctx.user.username}` });
  await fresh.setPosition(channel.position).catch(() => {});
  await channel.delete(`purge all by ${ctx.user.username}`);
  require('./honeypot').moved(ctx.guild.id, channel.id, fresh.id);
  await fresh.send(v2({ embeds: [tagged(ctx.user, 'cleared this channel', 'approve')] }));
  modLog(ctx.guild, { action: `purge all in #${fresh.name}`, moderator: ctx.user });
}

// ------------------------------------------------------------------ help

const V2 = MessageFlags.IsComponentsV2;
const emojiOf = (name) => parseEmoji(icon(name)) || undefined;
const MODULES = [
  { id: 'information', label: 'Information' },
  { id: 'moderation', label: 'Moderation' },
  { id: 'server', label: 'Server' },
  { id: 'utility', label: 'Utility' },
  { id: 'social', label: 'Social' },
  { id: 'security', label: 'Security' },
  { id: 'fun', label: 'Fun' },
  { id: 'economy', label: 'Economy' },
  { id: 'voice', label: 'Voice' },
  { id: 'manipulation', label: 'Manipulation' },
];
const pfx = (ctx, prefix) => prefix ?? (ctx.isSlash ? '/' : ctx.prefix || require('./settings').prefixFor(ctx.guild?.id));

function helpButton(cmd) {
  return new ButtonBuilder().setCustomId(`help:cmd:${cmd.name}`).setLabel('Help')
    .setStyle(ButtonStyle.Secondary).setEmoji(emojiOf('help'));
}

/**
 * Wrong usage, e.g. ",mute" on its own:
 *   ⚠️ @you: You need to provide `user`.
 *   Usage `,mute (user) [time] [reason]`
 *   Example: `,mute @tom 1h spamming`
 *   ───────
 *   [ ❔ Help ]
 */
function usageCard(ctx, cmd, prefix, err) {
  const p = pfx(ctx, prefix);
  const why = !err?.arg ? "That's not how this command works."
    : err.missing ? `You need to provide \`${err.arg}\`.`
    : `That's not a valid \`${err.arg}\`.`;
  const lines = [`${icon('warn')} ${ctx.user}: ${why}`, `Usage \`${usageOf(cmd, p)}\``];
  if (cmd.example) lines.push(`Example: \`${p}${cmd.example}\``);
  const box = new ContainerBuilder()
    .addTextDisplayComponents(textBox(lines.join('\n')))
    .addSeparatorComponents(line())
    .addActionRowComponents(new ActionRowBuilder().addComponents(helpButton(cmd)));
  return { components: [box], flags: V2, allowedMentions: { parse: [] } };
}

/** Full page for ",help ban" (and the Help button). */
function helpFor(ctx, cmd) {
  const p = pfx(ctx);
  const info = [];
  const need = require('./access').permOf(cmd);
  if (need) info.push(`Permissions: ${sentence(permName(need))}`);
  info.push(`Module: ${cmd.category}`);
  return withAuthor(embed(sentence(cmd.info), `Command: ${cmd.name}`), ctx.user)
    .addFields(
      { name: '**Aliases**', value: cmd.aliases?.length ? cmd.aliases.join(', ') : 'N/A', inline: true },
      { name: '**Parameters**', value: cmd.args.length ? cmd.args.map((x) => x.name).join(', ') : 'N/A', inline: true },
      { name: '**Information**', value: info.join('\n'), inline: true },
    )
    .addFields({ name: '**Usage**', value: `\`\`\`\nSyntax: ${usageOf(cmd, p)}${cmd.example ? `\nExample: ${p}${cmd.example}` : ''}\n\`\`\`` })
    .setFooter({ text: '() = required, [] = optional' });
}

// The bot's banner (set it in the Developer Portal -> Bot), or config.helpBanner.
// Checked again every 5 minutes, so a new banner shows up without a restart.
let bannerCache = { url: null, at: 0 };
async function bannerURL(client) {
  if (config.helpBanner) return config.helpBanner;
  if (Date.now() - bannerCache.at > 5 * 60_000) {
    const me = await client.user.fetch(true).catch(() => null);
    if (me) bannerCache = { url: me.bannerURL({ size: 1024 }) || null, at: Date.now() };
  }
  return bannerCache.url;
}

/**
 * ",help" on its own:
 *   [banner]
 *   ## nexus help                         [avatar]
 *   -# what the bot does
 *   ───────
 *   Prefix `,` / Commands `24` / Modules `2`   (or a module's command list)
 *   ───────
 *   [ Home  v ]  menu to switch modules
 *   -# Use `,help (command)` for details on a specific command
 */
async function helpHome(ctx, page = 'home', ownerId = ctx.user.id) {
  const p = pfx(ctx);
  const me = ctx.client.user;
  const box = new ContainerBuilder().setAccentColor(require('./ui').color());

  const banner = await bannerURL(ctx.client);
  if (banner) box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(banner)));

  const about = config.description ||
    `I help out in the ${config.projectName} server, answer questions about the app and give the mods a few tools to keep things tidy.`;
  box.addSectionComponents(new SectionBuilder()
    .addTextDisplayComponents(textBox(`## ${me.username.toLowerCase()} help\n-# ${about}`))
    .setThumbnailAccessory(new ThumbnailBuilder().setURL(me.displayAvatarURL({ size: 256 }))));
  box.addSeparatorComponents(line());

  const mod = MODULES.find((m) => m.id === page);
  if (mod) {
    // command names as a row of tags, A-Z (use ,help <name> for what each one does)
    const names = commands.filter((c) => c.category === mod.id).map((c) => c.name).sort();
    box.addTextDisplayComponents(textBox(`### ${icon(mod.id)} ${mod.label}\n${names.map((n) => `\`${n}\``).join(' ')}`));
  } else {
    box.addTextDisplayComponents(textBox([
      `${icon('prefix')} Prefix \`${p}\``,
      `${icon('commands')} Commands \`${commands.length}\``,
      `${icon('modules')} Modules \`${MODULES.length}\``,
    ].join('\n')));
  }
  box.addSeparatorComponents(line());

  const menu = new StringSelectMenuBuilder().setCustomId(`help:home:${ownerId}`).setPlaceholder('Home').addOptions(
    { label: 'Home', value: 'home', emoji: emojiOf('home'), default: !mod },
    ...MODULES.map((m) => ({
      label: m.label, value: m.id, emoji: emojiOf(m.id), default: mod?.id === m.id,
      description: `${commands.filter((c) => c.category === m.id).length} commands`,
    })),
  );
  box.addActionRowComponents(new ActionRowBuilder().addComponents(menu));
  box.addTextDisplayComponents(textBox(`-# ${icon('info')} Use \`${p}help (command)\` for details on a specific command`));
  return { components: [box], flags: V2, allowedMentions: { parse: [] } };
}

/** Help button + module menu. Works after restarts too since everything is in the custom id. */
async function handleHelpComponent(i) {
  if (!i.customId?.startsWith('help:')) return false;
  const [, kind, arg] = i.customId.split(':');
  const ctx = { client: i.client, user: i.user, isSlash: false };
  try {
    if (kind === 'cmd' && i.isButton()) {
      const cmd = findCommand(arg);
      if (cmd) await i.reply(v2({ embeds: [helpFor(ctx, cmd)], flags: MessageFlags.Ephemeral }));
    } else if (kind === 'home' && i.isStringSelectMenu()) {
      const page = i.values[0];
      if (i.user.id === arg) await i.update(await helpHome(ctx, page, arg));
      else {
        // someone else's menu: show them their own copy instead of changing it
        const own = await helpHome(ctx, page);
        await i.reply({ ...own, flags: own.flags | MessageFlags.Ephemeral });
      }
    }
  } catch (err) {
    console.error('[help] menu failed:', err.message);
  }
  return true;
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
      await ctx.ok(`unbanned ${who(a.user.user)}${a.reason ? ` (${a.reason})` : ""}`);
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
      a.user.user.send(v2({ embeds: [embed(`You got a warning in **${ctx.guild.name}** for ${a.reason}`)] })).catch(() => {});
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
      if (!list.length) return ctx.warn(`${who(a.user.user)} has no warnings`);
      const lines = list.map((w, n) => `\`${n + 1}\` ${w.reason} - by <@${w.modId}> <t:${Math.floor(w.at / 1000)}:R>`);
      return ctx.reply({ embeds: [withAuthor(embed(lines.join('\n').slice(0, 4000), `Warnings for ${a.user.user.username}`), ctx.user)
        .setFooter({ text: `${list.length} ${list.length === 1 ? 'entry' : 'entries'}` })] });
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
      if (ctx.isSlash) await ctx.interaction.editReply(v2({ embeds: [tagged(ctx.user, text, 'approve')] }));
      else {
        const note = await ctx.channel.send(v2({ embeds: [tagged(ctx.user, text, 'approve')] }));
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
    name: 'help', aliases: ['commands', 'h'], category: 'information',
    short: 'see how a command works',
    info: 'shows how a command works: what it does, its aliases, what you need to give it and who can use it.',
    args: [{ name: 'command', type: 'word', description: 'jump straight to one command' }], example: 'help ban',
    async run(ctx, a) {
      if (!a.command) return ctx.reply(await helpHome(ctx));
      const cmd = findCommand(a.command.replace(/^[/,]/, ''));
      if (!cmd) throw new ArgError(`command \`${a.command}\` does not exist`);
      return ctx.reply({ embeds: [helpFor(ctx, cmd)] });
    },
  },
  {
    name: 'ping', aliases: ['latency'], category: 'information',
    short: "check if i'm awake",
    info: 'shows how fast i can talk to discord right now.',
    args: [], example: 'ping',
    async run(ctx) {
      const ms = Math.round(ctx.client.ws.ping);
      const host = config.hostName || (require('./failover').role === 'backup' ? 'the backup phone' : 'the main phone');
      const health = ms < 0 ? 'still starting up' : ms < 200 ? 'healthy' : ms < 500 ? 'a little slow right now' : 'struggling right now';
      const box = new ContainerBuilder().addTextDisplayComponents(textBox(
        `${ctx.user}: Latency: \`${ms < 0 ? '...' : `${ms}ms`}\`\n-# This bot runs on ${host}, which is ${health}.`));
      if (config.statusUrl) {
        box.addActionRowComponents(new ActionRowBuilder().addComponents(
          new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(config.statusUrl).setLabel('Status').setEmoji(emojiOf('status'))));
      }
      await ctx.reply({ components: [box], flags: V2 });
    },
  },
  {
    name: 'ver', aliases: ['version', 'v'], category: 'information',
    short: "see which version i'm running",
    info: 'shows my version, when i was last updated and what changed.',
    args: [], example: 'ver',
    async run(ctx) {
      const v = versionInfo();
      const lines = [
        `**Version:** \`${v.version}\``,
        `**Updated:** <t:${v.updated}:R> (<t:${v.updated}:f>)`,
      ];
      if (v.change) lines.push(`**Change:** ${v.change}`);
      if (v.commit) lines.push(`**Commit:** \`${v.commit}\``);
      lines.push(`**Online since:** <t:${Math.floor(ctx.client.readyTimestamp / 1000)}:R>`);
      const box = embed(lines.join('\n'), `${ctx.client.user.username.toLowerCase()} version`)
        .setThumbnail(ctx.client.user.displayAvatarURL?.() || null);
      await ctx.reply({ embeds: [box] });
    },
  },
  {
    name: 'imagine', aliases: ['nanobanana', 'nb', 'img'], category: 'utility', perms: P.ManageGuild, freeChatOk: true,
    short: 'make a picture with nano banana',
    info: "makes a picture from your description with google's nano banana. send or reply to a picture to have it edit that one instead. " +
      'locked to manage server by default (each picture costs ai quota): open it to a role with `,whitelist imagine @role`.',
    args: [{ name: 'prompt', type: 'text', required: true, description: 'what to draw, or how to change the picture' }],
    example: 'imagine a cat astronaut floating over a neon city',
    async run(ctx, a) {
      const { generateImage, imagePayload, ImageError } = require('./imagegen');
      const last = imageCooldown.get(ctx.user.id) || 0;
      if (Date.now() - last < 15_000) throw new ArgError(`slow down, you can make another <t:${Math.ceil((last + 15_000) / 1000)}:R>`);
      imageCooldown.set(ctx.user.id, Date.now());
      const pics = [];
      if (!ctx.isSlash) {
        const isPic = (x) => x.contentType?.startsWith('image/');
        pics.push(...ctx.message.attachments.filter(isPic).map((x) => x.url));
        if (ctx.message.reference) {
          const ref = await ctx.message.fetchReference().catch(() => null);
          if (ref) pics.push(...ref.attachments.filter(isPic).map((x) => x.url));
        }
        ctx.channel.sendTyping().catch(() => {});
      } else await ctx.interaction.deferReply();
      try {
        const result = await generateImage(a.prompt, pics);
        const payload = imagePayload(result, a.prompt, ctx.user);
        return ctx.isSlash ? ctx.interaction.editReply(payload) : ctx.channel.send(payload);
      } catch (err) {
        if (err instanceof ImageError) throw new ArgError(err.message);
        throw err;
      }
    },
  },
  {
    name: 'ask', category: 'utility',
    short: `ask me something about ${config.projectName.toLowerCase()}`,
    info: `ask anything about ${config.projectName.toLowerCase()} and i'll answer from what i know about the app.`,
    args: [{ name: 'question', type: 'text', required: true, description: 'your question' }], example: 'ask how do i export to roblox',
    async run(ctx, a) {
      const last = askCooldown.get(ctx.user.id) || 0;
      if (Date.now() - last < 20_000) throw new ArgError(`slow down, you can ask again <t:${Math.ceil((last + 20_000) / 1000)}:R>`);
      askCooldown.set(ctx.user.id, Date.now());
      if (ctx.isSlash) await ctx.interaction.deferReply();
      const free = isFreeChatUser(ctx.user);
      const answer = await getHelpReply(`${ctx.user.username}: ${a.question}`, [], free ? { freeChat: true } : { direct: true, noFallback: true });
      const text = answer || "i'm not sure about that one. a helper or mod will get back to you";
      const payload = v2({ embeds: [tagged(ctx.user, text)] });
      return ctx.isSlash ? ctx.interaction.editReply(payload) : ctx.reply(payload);
    },
  },
  {
    name: 'say', category: 'utility', perms: P.ManageMessages,
    short: 'make me post a message',
    info: "posts a message as me. with a prefix your command gets deleted so it looks clean. pings won't go off.",
    args: [channelArg, { name: 'message', type: 'text', required: true, description: 'what to say' }], example: 'say #announcements update is out',
    async run(ctx, a) {
      const ch = a.channel || ctx.channel;
      await ch.send(v2({ embeds: [require('./ui').box(a.message)], allowedMentions: { parse: [] } }));
      if (ctx.isSlash) await ctx.interaction.reply(v2({ embeds: [tagged(ctx.user, `sent in ${ch}`, 'approve')], flags: MessageFlags.Ephemeral }));
      else ctx.message.delete().catch(() => {});
    },
  },
  {
    name: 'triggers', category: 'server', perms: P.ManageMessages,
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
      await ctx.reply({ embeds: [withAuthor(embed(lines.join('\n\n').slice(0, 4000) || 'No triggers set up', 'Auto replies'), ctx.user)] });
    },
  },
];

// the other modules live in src/cmds/
for (const file of ['info', 'moderation', 'server', 'utility', 'social', 'security', 'fun', 'economy', 'voice', 'manipulation']) {
  commands.push(...require(`./cmds/${file}`));
}

// ------------------------------------------------------------------ lookup, usage, slash builders

function findCommand(name) {
  const n = String(name).toLowerCase();
  return commands.find((c) => c.name === n || c.aliases?.includes(n));
}

function usageOf(cmd, prefix) {
  const parts = cmd.args.map((s) => (s.required ? `(${s.name})` : `[${s.name}]`));
  return [`${prefix}${cmd.name}`, ...parts].join(' ');
}

function toSlash(cmd) {
  const b = new SlashCommandBuilder().setName(cmd.name).setDescription(cmd.short.slice(0, 100)).setDMPermission(false);
  const need = require('./access').permOf(cmd);
  if (need) b.setDefaultMemberPermissions(need);
  // discord wants required options first
  const ordered = [...cmd.args.filter((s) => s.required), ...cmd.args.filter((s) => !s.required)];
  for (const s of ordered) {
    const opt = (o) => o.setName(s.name).setDescription(s.description.slice(0, 100)).setRequired(Boolean(s.required));
    switch (s.type) {
      case 'user': case 'member': b.addUserOption(opt); break;
      case 'integer': b.addIntegerOption((o) => { opt(o); if (s.min !== undefined) o.setMinValue(s.min); if (s.max !== undefined) o.setMaxValue(s.max); return o; }); break;
      case 'channel': b.addChannelOption((o) => opt(o).addChannelTypes(...(s.channelTypes || [ChannelType.GuildText, ChannelType.GuildAnnouncement]))); break;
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

// Discord allows 100 slash commands per bot, so these modules are prefix only (,hug ,bal ,invert ...)
const PREFIX_ONLY = new Set(['social', 'fun', 'economy', 'manipulation']);
function slashData() {
  const list = commands.filter((c) => c.slash !== false && !PREFIX_ONLY.has(c.category));
  if (list.length > 100) console.warn(`[slash] ${list.length} slash commands, only the first 100 get registered`);
  return list.slice(0, 100).map((c) => toSlash(c).toJSON());
}

module.exports = { commands, findCommand, usageOf, slashData, helpFor, usageCard, handleHelpComponent };
