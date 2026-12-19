// Information: details about the bot, people, roles and channels.
const { ChannelType, PermissionFlagsBits: P, version: djsVersion } = require('discord.js');
const { embed, withAuthor, sentence, permName, formatDuration } = require('../ui');
const { ArgError } = require('../args');
const { ts, fmt, targetOf } = require('../cmdutil');

const user = (description = 'who (default: you)') => ({ name: 'user', type: 'user', description });
const info = (title, lines, ctx) => withAuthor(embed(lines.filter(Boolean).join('\n'), title), ctx.user);
const CHANNEL_KIND = {
  [ChannelType.GuildText]: 'text', [ChannelType.GuildVoice]: 'voice', [ChannelType.GuildCategory]: 'category',
  [ChannelType.GuildAnnouncement]: 'announcement', [ChannelType.GuildStageVoice]: 'stage', [ChannelType.GuildForum]: 'forum',
};

module.exports = [
  {
    name: 'botinfo', aliases: ['bi', 'about'], category: 'information',
    short: 'stats about me',
    info: 'shows how many servers and people i look after, how long i have been up and what i run on.',
    args: [], example: 'botinfo',
    async run(ctx) {
      const c = ctx.client;
      const members = c.guilds.cache.reduce((n, g) => n + (g.memberCount || 0), 0);
      const box = info(`${c.user.username.toLowerCase()} info`, [
        `**Servers:** ${fmt(c.guilds.cache.size)}`,
        `**Members:** ${fmt(members)}`,
        `**Commands:** ${require('../commands').commands.length}`,
        `**Online since:** ${ts(c.readyTimestamp)}`,
        `**Memory:** ${Math.round(process.memoryUsage().rss / 1048576)} MB`,
        `**Running on:** Node ${process.version}, discord.js ${djsVersion}`,
        `**Created:** ${ts(c.user.createdTimestamp, 'D')}`,
      ], ctx).setThumbnail(c.user.displayAvatarURL({ size: 256 }));
      await ctx.reply({ embeds: [box] });
    },
  },
  {
    name: 'uptime', aliases: ['up'], category: 'information',
    short: "how long i've been online",
    info: 'shows how long i have been running since my last restart.',
    args: [], example: 'uptime',
    async run(ctx) {
      await ctx.ok(`i've been up for **${formatDuration(Math.floor(ctx.client.uptime / 1000) * 1000 || 1000)}** (since ${ts(ctx.client.readyTimestamp)})`);
    },
  },
  {
    name: 'invite', aliases: ['inv'], category: 'information',
    short: 'get a link to add me to a server',
    info: 'gives you a link to add me to another server.',
    args: [], example: 'invite',
    async run(ctx) {
      const url = `https://discord.com/oauth2/authorize?client_id=${ctx.client.user.id}&scope=bot+applications.commands&permissions=8`;
      await ctx.ok(`[click here to add me](${url})`);
    },
  },
  {
    name: 'userinfo', aliases: ['ui', 'whois', 'user'], category: 'information',
    short: 'info about someone',
    info: 'shows when someone made their account, when they joined, their roles and more.',
    args: [user()], example: 'userinfo @tom',
    async run(ctx, a) {
      const u = await targetOf(ctx, a).fetch(true).catch(() => targetOf(ctx, a));
      const m = a.user ? a.user.member : ctx.member;
      const roles = m ? m.roles.cache.filter((r) => r.id !== ctx.guild.id).sort((x, y) => y.position - x.position) : null;
      const box = info(u.username, [
        `**ID:** \`${u.id}\``,
        `**Account made:** ${ts(u.createdTimestamp, 'D')} (${ts(u.createdTimestamp)})`,
        m && `**Joined:** ${ts(m.joinedTimestamp, 'D')} (${ts(m.joinedTimestamp)})`,
        m?.premiumSinceTimestamp && `**Boosting since:** ${ts(m.premiumSinceTimestamp, 'D')}`,
        u.bot && '**Bot:** yes',
        roles && `**Roles (${roles.size}):** ${roles.size ? [...roles.values()].slice(0, 15).join(' ') + (roles.size > 15 ? ` +${roles.size - 15} more` : '') : 'none'}`,
      ], ctx).setThumbnail(u.displayAvatarURL({ size: 256 }));
      await ctx.reply({ embeds: [box], allowedMentions: { parse: [] } });
    },
  },
  {
    name: 'avatar', aliases: ['av', 'pfp'], category: 'information',
    short: "show someone's profile picture",
    info: "shows someone's profile picture in full size.",
    args: [user()], example: 'avatar @tom',
    async run(ctx, a) {
      const u = targetOf(ctx, a);
      const url = u.displayAvatarURL({ size: 1024 });
      await ctx.reply({ embeds: [embed(`[open in browser](${url})`, `${u.username}'s avatar`).setImage(url)] });
    },
  },
  {
    name: 'banner', category: 'information',
    short: "show someone's profile banner",
    info: "shows someone's profile banner if they have one.",
    args: [user()], example: 'banner @tom',
    async run(ctx, a) {
      const u = await targetOf(ctx, a).fetch(true);
      const url = u.bannerURL({ size: 1024 });
      if (!url) throw new ArgError(`${u.username} doesn't have a banner`);
      await ctx.reply({ embeds: [embed(`[open in browser](${url})`, `${u.username}'s banner`).setImage(url)] });
    },
  },
  {
    name: 'roleinfo', aliases: ['ri'], category: 'information',
    short: 'info about a role',
    info: 'shows a role’s color, how many people have it, where it sits and its key permissions.',
    args: [{ name: 'role', type: 'role', required: true, description: 'which role' }], example: 'roleinfo helpers',
    async run(ctx, a) {
      const r = a.role;
      const key = ['Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'BanMembers', 'KickMembers', 'ModerateMembers', 'ManageMessages', 'MentionEveryone']
        .filter((p) => r.permissions.has(P[p]));
      const box = info(r.name, [
        `**ID:** \`${r.id}\``,
        `**Color:** \`${r.hexColor}\``,
        `**Members:** ${r.members.size}`,
        `**Position:** ${r.position} of ${ctx.guild.roles.cache.size - 1}`,
        `**Shown separately:** ${r.hoist ? 'yes' : 'no'}`,
        `**Anyone can ping it:** ${r.mentionable ? 'yes' : 'no'}`,
        `**Made:** ${ts(r.createdTimestamp, 'D')}`,
        `**Key permissions:** ${key.length ? sentence(key.map((p) => permName(P[p])).join(', ')) : 'none'}`,
      ], ctx);
      if (r.color) box.setColor(r.color);
      await ctx.reply({ embeds: [box] });
    },
  },
  {
    name: 'channelinfo', aliases: ['ci'], category: 'information',
    short: 'info about a channel',
    info: 'shows when a channel was made, what kind it is, its topic and slowmode.',
    args: [{ name: 'channel', type: 'channel', description: 'which channel (default: this one)', channelTypes: Object.keys(CHANNEL_KIND).map(Number) }],
    example: 'channelinfo #general',
    async run(ctx, a) {
      const ch = a.channel || ctx.channel;
      await ctx.reply({ embeds: [info(`#${ch.name}`, [
        `**ID:** \`${ch.id}\``,
        `**Type:** ${CHANNEL_KIND[ch.type] || 'other'}`,
        ch.parent && `**Category:** ${ch.parent.name}`,
        ch.topic && `**Topic:** ${ch.topic}`,
        ch.rateLimitPerUser ? `**Slowmode:** ${formatDuration(ch.rateLimitPerUser * 1000)}` : null,
        ch.nsfw && '**Age restricted:** yes',
        `**Made:** ${ts(ch.createdTimestamp, 'D')} (${ts(ch.createdTimestamp)})`,
      ], ctx)] });
    },
  },
  {
    name: 'membercount', aliases: ['mc', 'members'], category: 'information',
    short: 'how many people are here',
    info: 'shows how many members the server has, split into people and bots.',
    args: [], example: 'membercount',
    async run(ctx) {
      const all = await ctx.guild.members.fetch().catch(() => ctx.guild.members.cache);
      const bots = all.filter((m) => m.user.bot).size;
      await ctx.reply({ embeds: [info(ctx.guild.name, [
        `**Total:** ${fmt(ctx.guild.memberCount)}`,
        `**People:** ${fmt(all.size - bots)}`,
        `**Bots:** ${fmt(bots)}`,
      ], ctx)] });
    },
  },
  {
    name: 'firstmessage', aliases: ['fm', 'first'], category: 'information',
    short: 'jump to the first message in a channel',
    info: 'gives a link to the very first message sent in a channel.',
    args: [{ name: 'channel', type: 'channel', description: 'which channel (default: this one)' }], example: 'firstmessage',
    async run(ctx, a) {
      const ch = a.channel || ctx.channel;
      const first = (await ch.messages.fetch({ after: '0', limit: 1 })).first();
      if (!first) throw new ArgError(`there are no messages in ${ch}`);
      await ctx.ok(`[jump to the first message](${first.url}) in ${ch}, sent by **${first.author.username}** ${ts(first.createdTimestamp)}`);
    },
  },
];
