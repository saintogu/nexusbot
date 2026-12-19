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

client.once(Events.ClientReady, (c) => {
  console.log(`✅ Logged in as ${c.user.tag}`);
});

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

client.login(process.env.DISCORD_TOKEN);
