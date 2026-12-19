// Security: turn automod parts on and off per server, blocked words, log channel, new-account kicks.
const { PermissionFlagsBits: P } = require('discord.js');
const { embed, withAuthor } = require('../ui');
const { ArgError, UsageError } = require('../args');
const settings = require('../settings');
const { config } = require('../config');

const onOff = { name: 'state', type: 'word', required: true, description: 'on or off' };
function readOnOff(v) {
  const s = String(v).toLowerCase();
  if (['on', 'enable', 'yes', 'true'].includes(s)) return true;
  if (['off', 'disable', 'no', 'false'].includes(s)) return false;
  throw new UsageError('state');
}

function toggle(name, field, what, aliases = []) {
  return {
    name, aliases, category: 'security', perms: P.ManageGuild,
    short: `turn ${what} blocking on or off`,
    info: `turns ${what} blocking on or off for this server. staff with manage messages are never blocked.`,
    args: [onOff], example: `${name} on`,
    async run(ctx, a) {
      const on = readOnOff(a.state);
      settings.set(ctx.guild.id, { [field]: on });
      await ctx.ok(`${what} blocking is now **${on ? 'on' : 'off'}**`);
    },
  };
}

module.exports = [
  {
    name: 'security', aliases: ['automod', 'protection'], category: 'security', perms: P.ManageGuild,
    short: 'see what protection is on',
    info: 'shows which automod and security settings are on in this server.',
    args: [], example: 'security',
    async run(ctx) {
      const s = settings.get(ctx.guild.id);
      const mod = config.moderation;
      const yes = (v) => (v ? 'on' : 'off');
      const words = [...mod.blockedWords, ...s.blockedWords].filter(Boolean);
      await ctx.reply({ embeds: [withAuthor(embed([
        `**Invite links:** ${yes(s.antiInvite ?? mod.blockInvites)}`,
        `**All links:** ${yes(s.antiLink)}`,
        `**Spam:** ${yes(s.antiSpam ?? mod.antiSpam.enabled)}`,
        `**Blocked words:** ${words.length}`,
        `**New account kick:** ${s.minAccountAgeDays ? `accounts under ${s.minAccountAgeDays} days` : 'off'}`,
        `**Log channel:** ${s.logChannelId || mod.logChannelId ? `<#${s.logChannelId || mod.logChannelId}>` : 'none'}`,
      ].join('\n'), 'Security'), ctx.user)] });
    },
  },
  toggle('antiinvite', 'antiInvite', 'invite link', ['antiinv']),
  toggle('antilink', 'antiLink', 'link'),
  toggle('antispam', 'antiSpam', 'spam'),
  {
    name: 'blockword', aliases: ['filter', 'badword'], category: 'security', perms: P.ManageGuild,
    short: 'block a word from being said',
    info: 'adds or removes a word that gets deleted when someone says it. `blockword list` shows them.',
    args: [{ name: 'action', type: 'word', required: true, description: 'add, remove or list' }, { name: 'word', type: 'text', description: 'the word' }],
    example: 'blockword add badword',
    async run(ctx, a) {
      const list = settings.get(ctx.guild.id).blockedWords;
      const action = a.action.toLowerCase();
      if (action === 'list') {
        if (!list.length) return ctx.warn('no words are blocked here');
        return ctx.reply({ embeds: [withAuthor(embed(list.map((w, i) => `\`${i + 1}\` ||${w}||`).join('\n'), 'Blocked words'), ctx.user)] });
      }
      if (!a.word) throw new UsageError('word', true);
      const word = a.word.toLowerCase();
      if (action === 'add') {
        if (list.includes(word)) throw new ArgError('that word is already blocked');
        settings.set(ctx.guild.id, { blockedWords: [...list, word] });
        if (!ctx.isSlash) ctx.message.delete().catch(() => {});
        return ctx.ok(`blocked ||${word}||`);
      }
      if (action === 'remove' || action === 'delete') {
        if (!list.includes(word)) throw new ArgError("that word isn't blocked");
        settings.set(ctx.guild.id, { blockedWords: list.filter((w) => w !== word) });
        return ctx.ok(`unblocked ||${word}||`);
      }
      throw new UsageError('action');
    },
  },
  {
    name: 'setlog', aliases: ['logchannel', 'modlog'], category: 'security', perms: P.ManageGuild,
    short: 'pick where mod actions get logged',
    info: 'sets the channel where i post bans, kicks, mutes and automod actions. use `setlog off` to stop.',
    args: [{ name: 'channel', type: 'channel', description: 'the channel' }, { name: 'off', type: 'word', description: '"off" to stop logging' }],
    example: 'setlog #mod-log',
    async run(ctx, a) {
      if (!a.channel) {
        if (a.off?.toLowerCase() !== 'off') throw new UsageError('channel', true);
        settings.set(ctx.guild.id, { logChannelId: null });
        return ctx.ok('stopped logging here');
      }
      settings.set(ctx.guild.id, { logChannelId: a.channel.id });
      await ctx.ok(`mod actions will be logged in ${a.channel}`);
    },
  },
  {
    name: 'minage', aliases: ['accountage', 'antialt'], category: 'security', perms: P.ManageGuild,
    short: 'kick brand new accounts',
    info: 'kicks people whose discord account is younger than this many days when they join. good against alts and raids. use 0 to turn it off.',
    args: [{ name: 'days', type: 'integer', required: true, min: 0, max: 365, description: 'minimum account age in days (0 = off)' }], example: 'minage 7',
    async run(ctx, a) {
      settings.set(ctx.guild.id, { minAccountAgeDays: a.days });
      await ctx.ok(a.days ? `accounts younger than **${a.days} day${a.days === 1 ? '' : 's'}** get kicked when they join` : 'new account kicking is off');
    },
  },
];
