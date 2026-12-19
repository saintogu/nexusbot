const { config } = require('./config');
const { embed } = require('./ui');

/** Posts a purple log embed to moderation.logChannelId (if set). */
async function modLog(guild, { action, target, moderator, reason }) {
  const id = config.moderation.logChannelId;
  if (!id) return;
  const channel = guild.channels.cache.get(id) || (await guild.channels.fetch(id).catch(() => null));
  if (!channel?.isTextBased()) return;
  const e = embed(null, action.toLowerCase())
    .addFields(
      { name: 'user', value: target ? `${target} (${target.id})` : 'none', inline: true },
      { name: 'by', value: moderator ? `${moderator}` : 'automod', inline: true },
      { name: 'reason', value: reason || 'no reason given' },
    )
    .setTimestamp();
  await channel.send({ embeds: [e], allowedMentions: { parse: [] } }).catch(() => {});
}

module.exports = { modLog };
