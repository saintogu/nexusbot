// Runs commands from both prefix messages (",ban @tom") and slash commands (/ban).
const { DiscordAPIError, MessageFlags } = require('discord.js');
const { config } = require('./config');
const { findCommand, usageOf } = require('./commands');
const { parsePrefix, parseSlash, UsageError, ArgError } = require('./args');
const { embed, permName } = require('./ui');

/** The same message as plain text, for channels where the bot can't post embeds. */
function asText(payload) {
  const parts = [];
  for (const e of payload.embeds || []) {
    const d = e.data || e;
    if (d.title) parts.push(`**${d.title}**`);
    if (d.description) parts.push(d.description);
    for (const f of d.fields || []) parts.push(`**${f.name}**\n${f.value}`);
  }
  return { content: parts.join('\n').slice(0, 2000) || '...', allowedMentions: payload.allowedMentions, components: payload.components };
}

function errorEmbed(err, cmd, prefix) {
  if (err instanceof UsageError) {
    const e = embed('```' + usageOf(cmd, prefix) + '```', 'invalid usage');
    if (cmd.example) e.addFields({ name: 'example', value: '```' + prefix + cmd.example + '```' });
    return e.setFooter({ text: '<> means you have to fill it in, [] means you can leave it out' });
  }
  if (err instanceof ArgError) return embed(err.message);
  if (err instanceof DiscordAPIError) {
    if (err.code === 50013) return embed("i don't have permission to do that. check my role is high enough and has the right permissions");
    if (err.code === 10007 || err.code === 10013) return embed("couldn't find that user");
    if (err.code === 50007) return embed("couldn't dm them, they probably have dms off");
  }
  console.error(`[command] ${cmd.name} failed:`, err);
  return embed('something went wrong running that, try again in a bit');
}

/** Prefix commands. Returns true if the message was a command (so nothing else should handle it). */
async function handlePrefix(message) {
  const prefix = config.prefix || ',';
  if (!message.guild || message.author.bot || !message.content.startsWith(prefix)) return false;

  const tokens = message.content.slice(prefix.length).trim().split(/\s+/).filter(Boolean);
  const name = tokens.shift();
  if (!name) return false;
  const cmd = findCommand(name);
  if (!cmd) return false;

  const ctx = {
    client: message.client,
    guild: message.guild,
    channel: message.channel,
    member: message.member,
    user: message.author,
    message,
    isSlash: false,
    async reply(payload) {
      const body = { allowedMentions: { repliedUser: false, parse: [] }, ...payload };
      try {
        return await message.reply(body);
      } catch (err) {
        if (err.code === 50035 || err.code === 10008 || err.code === 160002) return message.channel.send(body); // command message is gone
        if (err.code === 50013 && body.embeds) {
          console.warn(`[command] no permission to send embeds in #${message.channel.name}. give my role "Embed Links". sending plain text`);
          return message.channel.send(asText(body));
        }
        throw err;
      }
    },
  };

  try {
    if (cmd.perms && !message.member.permissions.has(cmd.perms)) {
      throw new ArgError(`you need the ${permName(cmd.perms)} permission to use ${prefix}${cmd.name}`);
    }
    const args = await parsePrefix(ctx, cmd.args, tokens);
    await cmd.run(ctx, args);
  } catch (err) {
    await ctx.reply({ embeds: [errorEmbed(err, cmd, prefix)] }).catch((e) => {
      console.error(`[command] couldn't reply in #${message.channel.name}:`, e.code || '', e.message);
    });
  }
  return true;
}

/** Slash commands. */
async function handleSlash(interaction) {
  const cmd = findCommand(interaction.commandName);
  if (!cmd || !interaction.inGuild()) return;

  const ctx = {
    client: interaction.client,
    guild: interaction.guild,
    channel: interaction.channel,
    member: interaction.member,
    user: interaction.user,
    interaction,
    isSlash: true,
    async reply(payload) {
      const body = { allowedMentions: { parse: [] }, ...payload };
      if (interaction.deferred || interaction.replied) return interaction.editReply(body);
      await interaction.reply(body);
      return interaction.fetchReply();
    },
  };

  try {
    if (cmd.perms && !interaction.memberPermissions?.has(cmd.perms)) {
      throw new ArgError(`you need the ${permName(cmd.perms)} permission to use /${cmd.name}`);
    }
    const args = await parseSlash(ctx, cmd.args, interaction);
    await cmd.run(ctx, args);
  } catch (err) {
    const body = { embeds: [errorEmbed(err, cmd, '/')] };
    if (interaction.deferred || interaction.replied) await interaction.editReply(body).catch(() => {});
    else await interaction.reply({ ...body, flags: MessageFlags.Ephemeral }).catch(() => {});
  }
}

module.exports = { handlePrefix, handleSlash };
