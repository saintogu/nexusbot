// Voice: move, kick, mute and deafen people in voice, and control the voice channel you're in.
const { PermissionFlagsBits: P, ChannelType } = require('discord.js');
const { ArgError } = require('../args');
const { canActOn, who } = require('../cmdutil');

const VOICE = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];
const member = { name: 'user', type: 'member', required: true, description: 'who' };
const voiceArg = (required = true, description = 'which voice channel') => ({ name: 'channel', type: 'channel', required, description, channelTypes: VOICE });

function inVoice(m) {
  if (!m.voice?.channel) throw new ArgError(`${m.user.username} isn't in a voice channel`);
  return m.voice.channel;
}
function myVoice(ctx) {
  const ch = ctx.member.voice?.channel;
  if (!ch) throw new ArgError('join a voice channel first');
  return ch;
}
function mustBeVoice(ch) {
  if (!VOICE.includes(ch.type)) throw new ArgError(`${ch} isn't a voice channel`);
  return ch;
}

/** vcmute / vcunmute / vcdeafen / vcundeafen */
function serverToggle(name, aliases, field, value, done, short) {
  return {
    name, aliases, category: 'voice', perms: field === 'mute' ? P.MuteMembers : P.DeafenMembers,
    short, info: `${short}. it stays until someone undoes it, even if they leave and come back.`,
    args: [member], example: `${name} @tom`,
    async run(ctx, a) {
      const m = a.user.member;
      if (value) canActOn(ctx, m, name.replace('vc', ''));
      inVoice(m);
      await (field === 'mute' ? m.voice.setMute(value, `by ${ctx.user.username}`) : m.voice.setDeaf(value, `by ${ctx.user.username}`));
      await ctx.ok(`${done} ${who(m.user)}`);
    },
  };
}

module.exports = [
  {
    name: 'vcmove', aliases: ['move', 'drag'], category: 'voice', perms: P.MoveMembers,
    short: 'move someone to another voice channel',
    info: 'moves someone who is in voice to another voice channel. leave out the channel to pull them into yours.',
    args: [member, voiceArg(false, 'where to (default: your channel)')], example: 'vcmove @tom #gaming',
    async run(ctx, a) {
      const m = a.user.member;
      inVoice(m);
      const to = a.channel ? mustBeVoice(a.channel) : myVoice(ctx);
      await m.voice.setChannel(to, `moved by ${ctx.user.username}`);
      await ctx.ok(`moved ${who(m.user)} to ${to}`);
    },
  },
  {
    name: 'vcmoveall', aliases: ['moveall'], category: 'voice', perms: P.MoveMembers,
    short: 'move everyone in your voice channel',
    info: 'moves everyone in the voice channel you are in to another one.',
    args: [voiceArg(true, 'where to')], example: 'vcmoveall #stage',
    async run(ctx, a) {
      const from = myVoice(ctx);
      const to = mustBeVoice(a.channel);
      if (from.id === to.id) throw new ArgError("you're already in that channel");
      let n = 0;
      for (const m of from.members.values()) if (await m.voice.setChannel(to).then(() => true).catch(() => false)) n++;
      await ctx.ok(`moved **${n}** ${n === 1 ? 'person' : 'people'} to ${to}`);
    },
  },
  {
    name: 'vckick', aliases: ['disconnect', 'dc'], category: 'voice', perms: P.MoveMembers,
    short: 'kick someone out of voice',
    info: 'disconnects someone from the voice channel they are in. they can join again.',
    args: [member], example: 'vckick @tom',
    async run(ctx, a) {
      const m = a.user.member;
      canActOn(ctx, m, 'disconnect');
      inVoice(m);
      await m.voice.disconnect(`by ${ctx.user.username}`);
      await ctx.ok(`disconnected ${who(m.user)}`);
    },
  },
  serverToggle('vcmute', ['servermute'], 'mute', true, 'server muted', 'server mute someone in voice'),
  serverToggle('vcunmute', ['serverunmute'], 'mute', false, 'unmuted', 'undo a server mute'),
  serverToggle('vcdeafen', ['deafen', 'deaf'], 'deaf', true, 'deafened', 'server deafen someone in voice'),
  serverToggle('vcundeafen', ['undeafen', 'undeaf'], 'deaf', false, 'undeafened', 'undo a server deafen'),
  {
    name: 'vclimit', aliases: ['limit'], category: 'voice', perms: P.ManageChannels,
    short: 'set how many people fit in your voice channel',
    info: 'sets the user limit of the voice channel you are in. 0 removes the limit.',
    args: [{ name: 'number', type: 'integer', required: true, min: 0, max: 99, description: '0 to 99 (0 = no limit)' }], example: 'vclimit 5',
    async run(ctx, a) {
      const ch = myVoice(ctx);
      await ch.setUserLimit(a.number, `by ${ctx.user.username}`);
      await ctx.ok(a.number ? `${ch} now fits **${a.number}** people` : `removed the limit on ${ch}`);
    },
  },
  {
    name: 'vclock', category: 'voice', perms: P.ManageChannels,
    short: 'stop people joining your voice channel',
    info: 'locks the voice channel you are in so nobody else can join. people already in can stay.',
    args: [], example: 'vclock',
    async run(ctx) {
      const ch = myVoice(ctx);
      await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { Connect: false }, { reason: `by ${ctx.user.username}` });
      await ctx.ok(`locked ${ch}`);
    },
  },
  {
    name: 'vcunlock', category: 'voice', perms: P.ManageChannels,
    short: 'let people join your voice channel again',
    info: 'unlocks the voice channel you are in.',
    args: [], example: 'vcunlock',
    async run(ctx) {
      const ch = myVoice(ctx);
      await ch.permissionOverwrites.edit(ctx.guild.roles.everyone, { Connect: null }, { reason: `by ${ctx.user.username}` });
      await ctx.ok(`unlocked ${ch}`);
    },
  },
  {
    name: 'vcrename', category: 'voice', perms: P.ManageChannels,
    short: 'rename your voice channel',
    info: 'renames the voice channel you are in. discord only lets bots rename a channel twice every 10 minutes.',
    args: [{ name: 'name', type: 'text', required: true, description: 'the new name' }], example: 'vcrename chill zone',
    async run(ctx, a) {
      const ch = myVoice(ctx);
      await ch.setName(a.name.slice(0, 100), `by ${ctx.user.username}`);
      await ctx.ok(`renamed it to ${ch}`);
    },
  },
  {
    name: 'vcinfo', aliases: ['voiceinfo'], category: 'voice',
    short: "see who's in a voice channel",
    info: 'lists who is in a voice channel (yours if you leave it out) and whether they are muted.',
    args: [voiceArg(false)], example: 'vcinfo',
    async run(ctx, a) {
      const ch = a.channel ? mustBeVoice(a.channel) : myVoice(ctx);
      const list = [...ch.members.values()].map((m, i) => `\`${i + 1}\` **${m.user.username}**${m.voice.serverMute || m.voice.selfMute ? ' (muted)' : ''}${m.voice.serverDeaf || m.voice.selfDeaf ? ' (deafened)' : ''}`);
      await ctx.reply({ embeds: [require('../ui').embed(list.join('\n') || 'nobody is in here', `${ch.name}${ch.userLimit ? ` (${ch.members.size}/${ch.userLimit})` : ''}`)] });
    },
  },
];
