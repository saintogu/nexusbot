const { EmbedBuilder } = require('discord.js');
const { config } = require('./config');

async function modLog(guild, { action, target, moderator, reason, color = 0xf1c40f }) {
  const id = config.moderation.logChannelId;
  if (!id) return;
  const channel = guild.channels.cache.get(id) || (await guild.channels.fetch(id).catch(() => null));
  if (!channel?.isTextBased()) return;
  const embed = new EmbedBuilder()
    .setTitle(action)
    .setColor(color)
    .addFields(
      { name: 'User', value: target ? `${target} (${target.id})` : 'n/a', inline: true },
      { name: 'Moderator', value: moderator ? `${moderator}` : 'AutoMod', inline: true },
      { name: 'Reason', value: reason || 'No reason given' },
    )
    .setTimestamp();
  await channel.send({ embeds: [embed] }).catch(() => {});
}

module.exports = { modLog };
