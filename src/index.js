const { Client, GatewayIntentBits, Partials, Events, Collection } = require('discord.js');
require('./config');
const { commands } = require('./commands');
const { handleAutoMod } = require('./automod');
const { handleAutoRespond } = require('./autorespond');

if (!process.env.DISCORD_TOKEN) {
  console.error('Missing DISCORD_TOKEN in .env');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // needed to read chat (turn it on in the Developer Portal!)
    GatewayIntentBits.GuildMembers,
  ],
  partials: [Partials.Channel],
});

const byName = new Collection(commands.map((c) => [c.data.name, c]));

client.once(Events.ClientReady, async (c) => {
  console.log(`✅ Logged in as ${c.user.tag}`);

  // Register slash commands on startup, so hosts without a shell (bot-hosting.net etc.) need no extra step.
  // Set AUTO_DEPLOY_COMMANDS=false in .env to turn this off.
  if (process.env.AUTO_DEPLOY_COMMANDS === 'false') return;
  const body = commands.map((cmd) => cmd.data.toJSON());
  const guildId = process.env.GUILD_ID;
  try {
    if (guildId) {
      const guild = await c.guilds.fetch(guildId);
      await guild.commands.set(body);
      console.log(`✅ Registered ${body.length} slash commands in ${guild.name}`);
    } else {
      await c.application.commands.set(body);
      console.log(`✅ Registered ${body.length} slash commands globally (can take up to an hour to show)`);
    }
  } catch (err) {
    console.error('❌ Could not register slash commands:', err.message);
  }
});

client.on(Events.Error, (err) => console.error('Discord client error:', err.message));

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const cmd = byName.get(interaction.commandName);
  if (!cmd) return;
  try {
    await cmd.run(interaction);
  } catch (err) {
    console.error(`/${interaction.commandName} failed:`, err);
    const msg = { content: `Something went wrong: ${err.message}`, ephemeral: true };
    if (interaction.deferred || interaction.replied) interaction.followUp(msg).catch(() => {});
    else interaction.reply(msg).catch(() => {});
  }
});

client.on(Events.MessageCreate, async (message) => {
  if (!message.guild || message.author.id === client.user.id) return;
  try {
    const removed = await handleAutoMod(message);
    if (!removed) await handleAutoRespond(message);
  } catch (err) {
    console.error('message handler error:', err);
  }
});

client.login(process.env.DISCORD_TOKEN).catch((err) => {
  if (err.code === 'TokenInvalid') console.error('❌ Discord rejected DISCORD_TOKEN. Reset it in the Developer Portal (Bot tab) and update .env.');
  else if (String(err.message).includes('disallowed intents'))
    console.error('❌ Turn on "Server Members Intent" and "Message Content Intent" in the Developer Portal → Bot tab, then Save.');
  else console.error('❌ Login failed:', err.message);
  process.exit(1);
});
