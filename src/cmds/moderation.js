// More moderation: softban, lockdown, cleanup and friends. The core ones (ban, mute, purge...) are in commands.js.
const { PermissionFlagsBits: P, ChannelType, MessageFlags } = require('discord.js');
const { embed, withAuthor } = require('../ui');
const { ArgError } = require('../args');
const { modLog } = require('../modlog');
const { canActOn, reasonText, forReason, who, ts } = require('../cmdutil');

const reason = { name: 'reason', type: 'text', description: 'why (shows in the audit log)' };
const textChannels = (guild) => guild.channels.cache.filter((c) => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Delete the messages in the last 100 that match `keep`. Returns how many went. */
async function deleteWhere(ctx, test, max = 100) {
  const fetched = await ctx.channel.messages.fetch({ limit: 100 });
  const cutoff = Date.now() - 14 * 864e5;
  const matches = [...fetched.filter((m) => m.createdTimestamp > cutoff && test(m)).values()].slice(0, max);
  if (!matches.length) return 0;
  const gone = await ctx.channel.bulkDelete(matches, true);
  return gone.size;
}

async function note(ctx, text) {
  if (ctx.isSlash) return ctx.ok(text);
  const msg = await ctx.ok(text);
  setTimeout(() => msg?.delete?.().catch(() => {}), 5000);
}

module.exports = [
  {
    name: 'softban', aliases: ['sb'], category: 'moderation', perms: P.BanMembers,
    short: "kick someone and wipe their last day of messages",
    info: 'bans and right away unbans someone. it works like a kick, but also deletes everything they sent in the last day.',
    args: [{ name: 'user', type: 'member', required: true, description: 'who' }, reason], example: 'softban @tom spam bot',
    async run(ctx, a) {
      canActOn(ctx, a.user.member, 'softban');
      await ctx.guild.members.ban(a.user.user.id, { deleteMessageSeconds: 86400, reason: `softban: ${reasonText(a.reason)} (by ${ctx.user.username})` });
      await ctx.guild.members.unban(a.user.user.id, 'softban').catch(() => {});
      await ctx.ok(`softbanned ${who(a.user.user)}${forReason(a.reason)}`);
      modLog(ctx.guild, { action: 'softban', target: a.user.user, moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'banlist', aliases: ['bans'], category: 'moderation', perms: P.BanMembers,
    short: 'see who is banned',
    info: 'lists the people banned from the server (up to 25) and why.',
    args: [], example: 'banlist',
    async run(ctx) {
      const bans = await ctx.guild.bans.fetch({ limit: 25 });
      if (!bans.size) return ctx.warn('nobody is banned');
      const lines = [...bans.values()].map((b, i) => `\`${i + 1}\` **${b.user.username}** (\`${b.user.id}\`) ${b.reason ? `- ${b.reason}` : ''}`);
      await ctx.reply({ embeds: [withAuthor(embed(lines.join('\n').slice(0, 3500), 'Bans'), ctx.user).setFooter({ text: `${bans.size} entries` })] });
    },
  },
  {
    name: 'lockdown', aliases: ['ld'], category: 'moderation', perms: P.ManageChannels,
    short: 'lock every text channel',
    info: 'stops everyone from talking in every text channel at once. use unlockdown to open them again.',
    args: [reason], example: 'lockdown raid going on',
    async run(ctx, a) {
      if (ctx.isSlash) await ctx.interaction.deferReply();
      let n = 0;
      for (const ch of textChannels(ctx.guild).values()) {
        const ok = await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: false }, { reason: `lockdown: ${reasonText(a.reason)}` }).then(() => true).catch(() => false);
        if (ok) n++;
        await wait(250);
      }
      await ctx.ok(`locked **${n}** channel${n === 1 ? '' : 's'}${forReason(a.reason)}`);
      modLog(ctx.guild, { action: 'lockdown', moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'unlockdown', aliases: ['uld'], category: 'moderation', perms: P.ManageChannels,
    short: 'unlock every text channel',
    info: 'lets everyone talk again in every text channel after a lockdown.',
    args: [reason], example: 'unlockdown',
    async run(ctx, a) {
      if (ctx.isSlash) await ctx.interaction.deferReply();
      let n = 0;
      for (const ch of textChannels(ctx.guild).values()) {
        if (ch.permissionOverwrites.cache.get(ctx.guild.id)?.deny.has(P.SendMessages)) {
          await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { SendMessages: null }, { reason: `unlockdown: ${reasonText(a.reason)}` }).catch(() => {});
          n++;
          await wait(250);
        }
      }
      await ctx.ok(`unlocked **${n}** channel${n === 1 ? '' : 's'}`);
      modLog(ctx.guild, { action: 'unlockdown', moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'botclear', aliases: ['bc'], category: 'moderation', perms: P.ManageMessages,
    short: 'delete messages from bots',
    info: 'deletes bot messages and bot commands from the last 100 messages in this channel.',
    args: [], example: 'botclear',
    async run(ctx) {
      if (ctx.isSlash) await ctx.interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const p = ctx.prefix || ',';
      const n = await deleteWhere(ctx, (m) => m.author.bot || m.content.startsWith(p));
      await note(ctx, `deleted **${n}** bot message${n === 1 ? '' : 's'}`);
    },
  },
  {
    name: 'cleanup', aliases: ['purgeuser'], category: 'moderation', perms: P.ManageMessages,
    short: "delete someone's recent messages",
    info: 'deletes messages from one person in the last 100 messages here. leave out the amount to get all of them.',
    args: [{ name: 'user', type: 'user', required: true, description: 'whose messages' }, { name: 'amount', type: 'integer', min: 1, max: 100, description: 'how many (default all of the last 100)' }],
    example: 'cleanup @tom 20',
    async run(ctx, a) {
      if (ctx.isSlash) await ctx.interaction.deferReply({ flags: MessageFlags.Ephemeral });
      else await ctx.message.delete().catch(() => {});
      const n = await deleteWhere(ctx, (m) => m.author.id === a.user.user.id, a.amount || 100);
      await note(ctx, `deleted **${n}** message${n === 1 ? '' : 's'} from ${who(a.user.user)}`);
    },
  },
  {
    name: 'strip', aliases: ['staffstrip'], category: 'moderation', perms: P.ManageRoles,
    short: 'take every role away from someone',
    info: 'removes all the roles i can remove from someone. handy when a staff member goes rogue.',
    args: [{ name: 'user', type: 'member', required: true, description: 'who' }, reason], example: 'strip @tom',
    async run(ctx, a) {
      canActOn(ctx, a.user.member, 'strip');
      const top = ctx.guild.members.me.roles.highest.position;
      const removable = a.user.member.roles.cache.filter((r) => r.id !== ctx.guild.id && !r.managed && r.position < top);
      if (!removable.size) throw new ArgError(`${a.user.user.username} has no roles i can remove`);
      await a.user.member.roles.remove(removable, `strip: ${reasonText(a.reason)} (by ${ctx.user.username})`);
      await ctx.ok(`took **${removable.size}** role${removable.size === 1 ? '' : 's'} from ${who(a.user.user)}`);
      modLog(ctx.guild, { action: 'strip', target: a.user.user, moderator: ctx.user, reason: a.reason });
    },
  },
  {
    name: 'timeouts', aliases: ['mutes', 'muted'], category: 'moderation', perms: P.ModerateMembers,
    short: 'see who is muted right now',
    info: 'lists everyone who is in timeout right now and when it ends.',
    args: [], example: 'timeouts',
    async run(ctx) {
      const all = await ctx.guild.members.fetch().catch(() => ctx.guild.members.cache);
      const muted = [...all.filter((m) => m.communicationDisabledUntilTimestamp > Date.now()).values()];
      if (!muted.length) return ctx.warn('nobody is muted right now');
      const lines = muted.slice(0, 30).map((m, i) => `\`${i + 1}\` **${m.user.username}** - ends ${ts(m.communicationDisabledUntilTimestamp)}`);
      await ctx.reply({ embeds: [withAuthor(embed(lines.join('\n'), 'Muted right now'), ctx.user).setFooter({ text: `${muted.length} entries` })] });
    },
  },
];
