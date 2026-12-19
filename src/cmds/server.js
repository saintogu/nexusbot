// Server: info about the server, emojis, prefix, welcome / goodbye messages, autorole.
const { PermissionFlagsBits: P, ChannelType } = require('discord.js');
const { embed, withAuthor } = require('../ui');
const { ArgError } = require('../args');
const settings = require('../settings');
const { ts, fmt, canUseRole } = require('../cmdutil');

const EMOJI_RE = /^<(a?):(\w{2,32}):(\d{15,25})>$/;
const PLACEHOLDERS = '`{user}` mentions them, `{name}` is their name, `{server}` the server name and `{count}` the member count';

/** ",welcome #channel hi {user}" / ",welcome off" / ",welcome" (show) */
function greetingCommand(kind, verb, example) {
  return {
    name: kind, category: 'server', perms: P.ManageGuild,
    short: `set up a ${kind} message`,
    info: `posts a message in a channel when someone ${verb}. ${PLACEHOLDERS}. use \`${kind} off\` to turn it off, or leave everything out to see the current one.`,
    args: [{ name: 'channel', type: 'channel', description: `where to post it, or leave it out with "off"` },
      { name: 'message', type: 'text', description: `what to say, or "off" to turn it off` }],
    example,
    async run(ctx, a) {
      const current = settings.get(ctx.guild.id)[kind];
      if (!a.channel && !a.message) {
        if (!current) return ctx.warn(`there's no ${kind} message set up`);
        return ctx.ok(`${kind} messages go to <#${current.channelId}>: ${current.message}`);
      }
      if (!a.channel && a.message?.toLowerCase() === 'off') {
        settings.set(ctx.guild.id, { [kind]: null });
        return ctx.ok(`turned ${kind} messages off`);
      }
      if (!a.channel || !a.message) throw new ArgError(`give me a channel and a message, like \`${ctx.prefix || ','}${example}\``);
      settings.set(ctx.guild.id, { [kind]: { channelId: a.channel.id, message: a.message } });
      await ctx.ok(`${kind} messages will go to ${a.channel}`);
    },
  };
}

module.exports = [
  {
    name: 'serverinfo', aliases: ['si', 'guildinfo', 'sinfo'], category: 'server',
    short: 'info about this server',
    info: 'shows who owns the server, when it was made, how many members, channels, roles and boosts it has.',
    args: [], example: 'serverinfo',
    async run(ctx) {
      const g = ctx.guild;
      const ch = g.channels.cache;
      const box = withAuthor(embed([
        `**Owner:** <@${g.ownerId}>`,
        `**ID:** \`${g.id}\``,
        `**Made:** ${ts(g.createdTimestamp, 'D')} (${ts(g.createdTimestamp)})`,
        `**Members:** ${fmt(g.memberCount)}`,
        `**Channels:** ${ch.filter((c) => c.type === ChannelType.GuildText).size} text, ${ch.filter((c) => c.type === ChannelType.GuildVoice).size} voice, ${ch.filter((c) => c.type === ChannelType.GuildCategory).size} categories`,
        `**Roles:** ${g.roles.cache.size - 1}`,
        `**Emojis:** ${g.emojis.cache.size}`,
        `**Boosts:** ${g.premiumSubscriptionCount || 0} (level ${g.premiumTier})`,
      ].join('\n'), g.name), ctx.user);
      if (g.iconURL()) box.setThumbnail(g.iconURL({ size: 256 }));
      await ctx.reply({ embeds: [box], allowedMentions: { parse: [] } });
    },
  },
  {
    name: 'icon', aliases: ['servericon', 'sicon'], category: 'server',
    short: "show the server's icon",
    info: "shows the server's icon in full size.",
    args: [], example: 'icon',
    async run(ctx) {
      const url = ctx.guild.iconURL({ size: 1024 });
      if (!url) throw new ArgError("this server doesn't have an icon");
      await ctx.reply({ embeds: [embed(`[open in browser](${url})`, `${ctx.guild.name}'s icon`).setImage(url)] });
    },
  },
  {
    name: 'serverbanner', aliases: ['sbanner'], category: 'server',
    short: "show the server's banner",
    info: "shows the server's banner if it has one.",
    args: [], example: 'serverbanner',
    async run(ctx) {
      const url = ctx.guild.bannerURL({ size: 1024 }) || ctx.guild.splashURL({ size: 1024 });
      if (!url) throw new ArgError("this server doesn't have a banner");
      await ctx.reply({ embeds: [embed(`[open in browser](${url})`, `${ctx.guild.name}'s banner`).setImage(url)] });
    },
  },
  {
    name: 'roles', category: 'server',
    short: 'list every role',
    info: 'lists the roles in the server from top to bottom with how many people have each one.',
    args: [], example: 'roles',
    async run(ctx) {
      const roles = [...ctx.guild.roles.cache.filter((r) => r.id !== ctx.guild.id).sort((x, y) => y.position - x.position).values()];
      const lines = roles.slice(0, 50).map((r, i) => `\`${i + 1}\` ${r} - ${r.members.size}`);
      await ctx.reply({ embeds: [withAuthor(embed(lines.join('\n') || 'no roles', 'Roles'), ctx.user).setFooter({ text: `${roles.length} entries` })], allowedMentions: { parse: [] } });
    },
  },
  {
    name: 'emojis', aliases: ['emotes'], category: 'server',
    short: "list the server's emojis",
    info: 'shows every custom emoji in the server.',
    args: [], example: 'emojis',
    async run(ctx) {
      const list = [...ctx.guild.emojis.cache.values()];
      if (!list.length) return ctx.warn("this server doesn't have any custom emojis");
      await ctx.reply({ embeds: [withAuthor(embed(list.map(String).join(' ').slice(0, 3500), 'Emojis'), ctx.user).setFooter({ text: `${list.length} entries` })] });
    },
  },
  {
    name: 'addemoji', aliases: ['steal', 'stealemoji'], category: 'server', perms: P.ManageGuildExpressions,
    short: 'add an emoji from another server or a link',
    info: 'adds an emoji to this server. paste an emoji from another server (needs nitro to use it, not to add it) or an image link.',
    args: [{ name: 'emoji', type: 'word', required: true, description: 'the emoji or an image link' }, { name: 'name', type: 'word', description: 'what to call it' }],
    example: 'addemoji :pepe: pepe',
    async run(ctx, a) {
      const m = EMOJI_RE.exec(a.emoji);
      let url = a.emoji;
      let name = a.name;
      if (m) {
        url = `https://cdn.discordapp.com/emojis/${m[3]}.${m[1] ? 'gif' : 'png'}`;
        name = name || m[2];
      } else if (!/^https?:\/\//.test(url)) throw new ArgError('give me a custom emoji or an image link');
      name = (name || 'emoji').replace(/[^\w]/g, '').slice(0, 32) || 'emoji';
      const emoji = await ctx.guild.emojis.create({ attachment: url, name, reason: `added by ${ctx.user.username}` })
        .catch((err) => { throw new ArgError(`couldn't add it (${err.message.toLowerCase()})`); });
      await ctx.ok(`added ${emoji} as \`:${emoji.name}:\``);
    },
  },
  {
    name: 'removeemoji', aliases: ['delemoji'], category: 'server', perms: P.ManageGuildExpressions,
    short: 'delete an emoji from the server',
    info: 'deletes one of this server’s custom emojis.',
    args: [{ name: 'emoji', type: 'word', required: true, description: 'the emoji' }], example: 'removeemoji :pepe:',
    async run(ctx, a) {
      const m = EMOJI_RE.exec(a.emoji);
      const emoji = m ? ctx.guild.emojis.cache.get(m[3]) : ctx.guild.emojis.cache.find((e) => e.name === a.emoji.replace(/:/g, ''));
      if (!emoji) throw new ArgError("that emoji isn't from this server");
      await emoji.delete(`removed by ${ctx.user.username}`);
      await ctx.ok(`deleted \`:${emoji.name}:\``);
    },
  },
  {
    name: 'setprefix', aliases: ['prefix'], category: 'server', perms: P.ManageGuild,
    short: 'change my prefix in this server',
    info: 'changes the symbol you put before my commands in this server. use `reset` to go back to the default.',
    args: [{ name: 'prefix', type: 'word', required: true, description: 'new prefix (max 5 characters), or "reset"' }], example: 'setprefix !',
    async run(ctx, a) {
      if (a.prefix.toLowerCase() === 'reset') {
        settings.set(ctx.guild.id, { prefix: null });
        return ctx.ok(`prefix is back to \`${settings.prefixFor(ctx.guild.id)}\``);
      }
      if (a.prefix.length > 5) throw new ArgError('keep the prefix to 5 characters or less');
      settings.set(ctx.guild.id, { prefix: a.prefix });
      await ctx.ok(`my prefix here is now \`${a.prefix}\``);
    },
  },
  greetingCommand('welcome', 'joins', 'welcome #welcome hey {user}, welcome to {server}!'),
  greetingCommand('goodbye', 'leaves', 'goodbye #general {name} left, we are now at {count}'),
  {
    name: 'autorole', category: 'server', perms: P.ManageRoles,
    short: 'give new members a role',
    info: 'gives everyone who joins a role automatically. use `autorole off` to stop.',
    args: [{ name: 'role', type: 'role', description: 'which role, or leave out to see the current one' }], example: 'autorole members',
    async run(ctx, a) {
      if (!a.role) {
        const id = settings.get(ctx.guild.id).autoroleId;
        return id ? ctx.ok(`new members get <@&${id}>`) : ctx.warn('there is no autorole set up');
      }
      canUseRole(ctx, a.role);
      settings.set(ctx.guild.id, { autoroleId: a.role.id });
      await ctx.ok(`new members will get ${a.role}`);
    },
  },
  {
    name: 'autoroleoff', category: 'server', perms: P.ManageRoles,
    short: 'stop giving new members a role',
    info: 'turns the autorole off.',
    args: [], example: 'autoroleoff',
    async run(ctx) {
      settings.set(ctx.guild.id, { autoroleId: null });
      await ctx.ok('turned autorole off');
    },
  },
  {
    name: 'topic', category: 'server', perms: P.ManageChannels,
    short: "change this channel's topic",
    info: "changes the topic shown at the top of this channel. use `topic clear` to remove it.",
    args: [{ name: 'text', type: 'text', required: true, description: 'the new topic, or "clear"' }], example: 'topic be nice in here',
    async run(ctx, a) {
      const topic = a.text.toLowerCase() === 'clear' ? '' : a.text.slice(0, 1024);
      await ctx.channel.setTopic(topic, `by ${ctx.user.username}`);
      await ctx.ok(topic ? 'changed the topic' : 'cleared the topic');
    },
  },
  {
    name: 'boosters', category: 'server',
    short: 'see who boosts the server',
    info: 'lists everyone boosting the server and since when.',
    args: [], example: 'boosters',
    async run(ctx) {
      const all = await ctx.guild.members.fetch().catch(() => ctx.guild.members.cache);
      const list = [...all.filter((m) => m.premiumSinceTimestamp).sort((x, y) => x.premiumSinceTimestamp - y.premiumSinceTimestamp).values()];
      if (!list.length) return ctx.warn('nobody is boosting right now');
      const lines = list.slice(0, 30).map((m, i) => `\`${i + 1}\` **${m.user.username}** since ${ts(m.premiumSinceTimestamp, 'D')}`);
      await ctx.reply({ embeds: [withAuthor(embed(lines.join('\n'), 'Boosters'), ctx.user).setFooter({ text: `${list.length} entries` })] });
    },
  },
];

