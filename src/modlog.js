const { config } = require('./config');
const { embed, v2 } = require('./ui');

/** Posts a purple log embed to moderation.logChannelId (if set). */
async function modLog(guild, { action, target, moderator, reason }) {
  const id = require('./settings').get(guild.id).logChannelId || config.moderation.logChannelId;
  if (!id) return;
  const channel = guild.channels.cache.get(id) || (await guild.channels.fetch(id).catch(() => null));
  if (!channel?.isTextBased()) return;
  const e = embed(null, action.charAt(0).toUpperCase() + action.slice(1))
    .addFields(
      { name: 'User', value: target ? `${target} (${target.id})` : 'N/A', inline: true },
      { name: 'Moderator', value: moderator ? `${moderator}` : 'automod', inline: true },
      { name: 'Reason', value: reason || 'N/A' },
    )
    .setTimestamp();
  await channel.send(v2({ embeds: [e], allowedMentions: { parse: [] } })).catch(() => {});
}

module.exports = { modLog };
