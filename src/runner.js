// Runs commands from both prefix messages (",ban @tom") and slash commands (/ban).
const { DiscordAPIError, MessageFlags } = require('discord.js');
const { config } = require('./config');
const { findCommand, usageCard } = require('./commands');
const { parsePrefix, parseSlash, UsageError, ArgError } = require('./args');
const { tagged, permName, v2 } = require('./ui');
const access = require('./access');

/** The same message as plain text, for channels where the bot can't post its normal replies. */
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

function denyIfNotAllowed(result, name) {
  if (result.ok) return;
  if (result.why === 'blacklisted') throw new ArgError(`you're not allowed to use ${name} here`);
  throw new ArgError(`you need the ${permName(result.perm)} permission to use ${name}`);
}

/** What to send when a command fails: the usage card, or one line saying what went wrong. */
function errorReply(err, cmd, prefix, ctx) {
  if (err instanceof UsageError) return usageCard(ctx, cmd, prefix, err);
  return { embeds: [errorEmbed(err, cmd, ctx)] };
}

function errorEmbed(err, cmd, ctx) {
  const say = (text) => tagged(ctx.user, text, 'warn');
  if (err instanceof ArgError) return say(err.message);
  if (err instanceof DiscordAPIError) {
    if (err.code === 50013) return say("i don't have permission to do that, check my role is high enough and has the right permissions");
    if (err.code === 10007 || err.code === 10013) return say("couldn't find that user");
    if (err.code === 50007) return say("couldn't dm them, they probably have dms off");
  }
  console.error(`[command] ${cmd.name} failed:`, err);
  return say('something went wrong running that, try again in a bit');
}

/** Prefix commands. Returns true if the message was a command (so nothing else should handle it). */
async function handlePrefix(message) {
  const prefix = require('./settings').prefixFor(message.guild?.id);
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
    prefix,
    isSlash: false,
    ok(text) { return this.reply({ embeds: [tagged(message.author, text, 'approve')] }); },
    warn(text) { return this.reply({ embeds: [tagged(message.author, text, 'warn')] }); },
    // like greed: answers go in the channel, not as a reply to your message
    async reply(payload) {
      const plain = { allowedMentions: { parse: [] }, ...payload };
      try {
        return await message.channel.send(require('./delbuttons').attach(v2(plain), message.author.id));
      } catch (err) {
        if (err.code === 50013 && plain.embeds) {
          console.warn(`[command] no permission to reply in #${message.channel.name}. give my role "Embed Links". trying plain text`);
          return message.channel.send(asText(plain));
        }
        throw err;
      }
    },
  };

  try {
    denyIfNotAllowed(access.check({ guild: message.guild, member: message.member, permissions: message.member.permissions, userId: message.author.id, username: message.author.username }, cmd), `${prefix}${cmd.name}`);
    const args = await parsePrefix(ctx, cmd.args, tokens);
    await cmd.run(ctx, args);
  } catch (err) {
    await ctx.reply(errorReply(err, cmd, prefix, ctx)).catch((e) => {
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
    ok(text) { return this.reply({ embeds: [tagged(interaction.user, text, 'approve')] }); },
    warn(text) { return this.reply({ embeds: [tagged(interaction.user, text, 'warn')] }); },
    async reply(payload) {
      const body = require('./delbuttons').attach(v2({ allowedMentions: { parse: [] }, ...payload }), interaction.user.id);
      if (interaction.deferred || interaction.replied) return interaction.editReply(body);
      await interaction.reply(body);
      return interaction.fetchReply();
    },
  };

  try {
    denyIfNotAllowed(access.check({ guild: interaction.guild, member: interaction.member, permissions: interaction.memberPermissions, userId: interaction.user.id, username: interaction.user.username }, cmd), `/${cmd.name}`);
    const args = await parseSlash(ctx, cmd.args, interaction);
    await cmd.run(ctx, args);
  } catch (err) {
    const body = v2(errorReply(err, cmd, '/', ctx));
    if (interaction.deferred || interaction.replied) await interaction.editReply(body).catch(() => {});
    else await interaction.reply({ ...body, flags: Number(body.flags || 0) | MessageFlags.Ephemeral }).catch(() => {});
  }
}

module.exports = { handlePrefix, handleSlash };
