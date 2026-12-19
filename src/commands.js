// All slash commands live here.
const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder } = require('discord.js');
const store = require('./store');
const { modLog } = require('./modlog');
const { config } = require('./config');
const { getHelpReply } = require('./ai');

const P = PermissionFlagsBits;
const reasonOpt = (o) => o.setName('reason').setDescription('Reason').setRequired(false);
const userOpt = (o) => o.setName('user').setDescription('Target user').setRequired(true);

/** Can the moderator act on this member? (role hierarchy check) */
function canActOn(interaction, member) {
  if (!member) return true;
  if (member.id === interaction.user.id) return 'You can\'t do that to yourself.';
  if (member.id === interaction.guild.ownerId) return 'You can\'t do that to the server owner.';
  if (interaction.member.roles.highest.position <= member.roles.highest.position && interaction.user.id !== interaction.guild.ownerId)
    return 'That user has an equal or higher role than you.';
  return true;
}

const commands = [
  {
    data: new SlashCommandBuilder().setName('ban').setDescription('Ban a user')
      .addUserOption(userOpt).addStringOption(reasonOpt)
      .addIntegerOption((o) => o.setName('delete_days').setDescription('Delete their messages from the last N days (0-7)').setMinValue(0).setMaxValue(7))
      .setDefaultMemberPermissions(P.BanMembers),
    async run(i) {
      const user = i.options.getUser('user');
      const reason = i.options.getString('reason') || 'No reason given';
      const member = await i.guild.members.fetch(user.id).catch(() => null);
      const ok = canActOn(i, member); if (ok !== true) return i.reply({ content: ok, ephemeral: true });
      await i.guild.members.ban(user.id, { reason, deleteMessageSeconds: (i.options.getInteger('delete_days') || 0) * 86400 });
      await i.reply(`🔨 Banned **${user.tag}** — ${reason}`);
      modLog(i.guild, { action: 'Ban', target: user, moderator: i.user, reason, color: 0xe74c3c });
    },
  },
  {
    data: new SlashCommandBuilder().setName('unban').setDescription('Unban a user by ID')
      .addStringOption((o) => o.setName('user_id').setDescription('User ID').setRequired(true)).addStringOption(reasonOpt)
      .setDefaultMemberPermissions(P.BanMembers),
    async run(i) {
      const id = i.options.getString('user_id');
      const reason = i.options.getString('reason') || 'No reason given';
      await i.guild.members.unban(id, reason).catch(() => null);
      await i.reply(`✅ Unbanned <@${id}>`);
      modLog(i.guild, { action: 'Unban', target: { id, toString: () => `<@${id}>` }, moderator: i.user, reason, color: 0x2ecc71 });
    },
  },
  {
    data: new SlashCommandBuilder().setName('kick').setDescription('Kick a user')
      .addUserOption(userOpt).addStringOption(reasonOpt)
      .setDefaultMemberPermissions(P.KickMembers),
    async run(i) {
      const member = i.options.getMember('user');
      const reason = i.options.getString('reason') || 'No reason given';
      if (!member) return i.reply({ content: 'User is not in this server.', ephemeral: true });
      const ok = canActOn(i, member); if (ok !== true) return i.reply({ content: ok, ephemeral: true });
      await member.kick(reason);
      await i.reply(`👢 Kicked **${member.user.tag}** — ${reason}`);
      modLog(i.guild, { action: 'Kick', target: member.user, moderator: i.user, reason, color: 0xe67e22 });
    },
  },
  {
    data: new SlashCommandBuilder().setName('timeout').setDescription('Timeout (mute) a user')
      .addUserOption(userOpt)
      .addIntegerOption((o) => o.setName('minutes').setDescription('Minutes (max 40320 = 28 days)').setRequired(true).setMinValue(1).setMaxValue(40320))
      .addStringOption(reasonOpt)
      .setDefaultMemberPermissions(P.ModerateMembers),
    async run(i) {
      const member = i.options.getMember('user');
      const mins = i.options.getInteger('minutes');
      const reason = i.options.getString('reason') || 'No reason given';
      if (!member) return i.reply({ content: 'User is not in this server.', ephemeral: true });
      const ok = canActOn(i, member); if (ok !== true) return i.reply({ content: ok, ephemeral: true });
      await member.timeout(mins * 60_000, reason);
      await i.reply(`🔇 Timed out **${member.user.tag}** for ${mins} min — ${reason}`);
      modLog(i.guild, { action: `Timeout (${mins}m)`, target: member.user, moderator: i.user, reason });
    },
  },
  {
    data: new SlashCommandBuilder().setName('untimeout').setDescription('Remove a timeout')
      .addUserOption(userOpt).setDefaultMemberPermissions(P.ModerateMembers),
    async run(i) {
      const member = i.options.getMember('user');
      if (!member) return i.reply({ content: 'User is not in this server.', ephemeral: true });
      await member.timeout(null);
      await i.reply(`🔊 Removed timeout for **${member.user.tag}**`);
      modLog(i.guild, { action: 'Untimeout', target: member.user, moderator: i.user, color: 0x2ecc71 });
    },
  },
  {
    data: new SlashCommandBuilder().setName('warn').setDescription('Warn a user')
      .addUserOption(userOpt)
      .addStringOption((o) => o.setName('reason').setDescription('Reason').setRequired(true))
      .setDefaultMemberPermissions(P.ModerateMembers),
    async run(i) {
      const user = i.options.getUser('user');
      const reason = i.options.getString('reason');
      const count = store.addWarning(i.guild.id, user.id, i.user.id, reason);
      await i.reply(`⚠️ Warned **${user.tag}** (warning #${count}) — ${reason}`);
      user.send(`You were warned in **${i.guild.name}**: ${reason}`).catch(() => {});
      modLog(i.guild, { action: `Warn #${count}`, target: user, moderator: i.user, reason });
    },
  },
  {
    data: new SlashCommandBuilder().setName('warnings').setDescription('List a user\'s warnings')
      .addUserOption(userOpt).setDefaultMemberPermissions(P.ModerateMembers),
    async run(i) {
      const user = i.options.getUser('user');
      const list = store.getWarnings(i.guild.id, user.id);
      if (!list.length) return i.reply({ content: `${user.tag} has no warnings.`, ephemeral: true });
      const lines = list.map((w, n) => `**${n + 1}.** ${w.reason} — <@${w.modId}> <t:${Math.floor(w.at / 1000)}:R>`);
      const embed = new EmbedBuilder().setTitle(`Warnings for ${user.tag}`).setDescription(lines.join('\n').slice(0, 4000)).setColor(0xf1c40f);
      await i.reply({ embeds: [embed], ephemeral: true });
    },
  },
  {
    data: new SlashCommandBuilder().setName('clearwarnings').setDescription('Clear a user\'s warnings')
      .addUserOption(userOpt).setDefaultMemberPermissions(P.ModerateMembers),
    async run(i) {
      const user = i.options.getUser('user');
      const n = store.clearWarnings(i.guild.id, user.id);
      await i.reply({ content: `Cleared ${n} warning(s) for ${user.tag}.`, ephemeral: true });
      modLog(i.guild, { action: 'Clear warnings', target: user, moderator: i.user, color: 0x2ecc71 });
    },
  },
  {
    data: new SlashCommandBuilder().setName('purge').setDescription('Bulk delete messages')
      .addIntegerOption((o) => o.setName('amount').setDescription('1-100').setRequired(true).setMinValue(1).setMaxValue(100))
      .addUserOption((o) => o.setName('user').setDescription('Only delete messages from this user'))
      .setDefaultMemberPermissions(P.ManageMessages),
    async run(i) {
      const amount = i.options.getInteger('amount');
      const user = i.options.getUser('user');
      let msgs = await i.channel.messages.fetch({ limit: 100 });
      if (user) msgs = msgs.filter((m) => m.author.id === user.id);
      const deleted = await i.channel.bulkDelete([...msgs.values()].slice(0, amount), true);
      await i.reply({ content: `🧹 Deleted ${deleted.size} message(s).`, ephemeral: true });
      modLog(i.guild, { action: `Purge ${deleted.size} in #${i.channel.name}`, target: user, moderator: i.user });
    },
  },
  {
    data: new SlashCommandBuilder().setName('slowmode').setDescription('Set channel slowmode')
      .addIntegerOption((o) => o.setName('seconds').setDescription('0 to turn off (max 21600)').setRequired(true).setMinValue(0).setMaxValue(21600))
      .setDefaultMemberPermissions(P.ManageChannels),
    async run(i) {
      const s = i.options.getInteger('seconds');
      await i.channel.setRateLimitPerUser(s);
      await i.reply(s ? `🐢 Slowmode set to ${s}s.` : 'Slowmode off.');
    },
  },
  {
    data: new SlashCommandBuilder().setName('lock').setDescription('Lock this channel (@everyone can\'t talk)')
      .setDefaultMemberPermissions(P.ManageChannels),
    async run(i) {
      await i.channel.permissionOverwrites.edit(i.guild.roles.everyone, { SendMessages: false });
      await i.reply('🔒 Channel locked.');
      modLog(i.guild, { action: `Lock #${i.channel.name}`, moderator: i.user });
    },
  },
  {
    data: new SlashCommandBuilder().setName('unlock').setDescription('Unlock this channel')
      .setDefaultMemberPermissions(P.ManageChannels),
    async run(i) {
      await i.channel.permissionOverwrites.edit(i.guild.roles.everyone, { SendMessages: null });
      await i.reply('🔓 Channel unlocked.');
      modLog(i.guild, { action: `Unlock #${i.channel.name}`, moderator: i.user, color: 0x2ecc71 });
    },
  },
  {
    data: new SlashCommandBuilder().setName('say').setDescription('Make the bot say something')
      .addStringOption((o) => o.setName('message').setDescription('Text').setRequired(true))
      .addChannelOption((o) => o.setName('channel').setDescription('Where').addChannelTypes(ChannelType.GuildText))
      .setDefaultMemberPermissions(P.ManageMessages),
    async run(i) {
      const ch = i.options.getChannel('channel') || i.channel;
      await ch.send({ content: i.options.getString('message'), allowedMentions: { parse: [] } });
      await i.reply({ content: 'Sent.', ephemeral: true });
    },
  },
  {
    data: new SlashCommandBuilder().setName('ask').setDescription(`Ask ${config.botName} a question about ${config.projectName}`)
      .addStringOption((o) => o.setName('question').setDescription('Your question').setRequired(true)),
    async run(i) {
      await i.deferReply();
      const q = i.options.getString('question');
      const answer = await getHelpReply(`${i.user.username}: ${q}`);
      await i.editReply({
        content: answer || 'I don\'t have an answer for that yet — please ask in the support channel and a helper will jump in!',
        allowedMentions: { parse: [] },
      });
    },
  },
  {
    data: new SlashCommandBuilder().setName('triggers').setDescription('List the auto-response triggers')
      .setDefaultMemberPermissions(P.ManageMessages),
    async run(i) {
      const lines = config.triggers.map((t) => `**${t.name}** — all: \`${(t.all || []).join(', ')}\` · any: \`${(t.any || []).join(', ')}\``);
      await i.reply({ content: lines.join('\n') || 'No triggers set.', ephemeral: true });
    },
  },
];

module.exports = { commands };
