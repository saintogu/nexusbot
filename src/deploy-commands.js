// Registers the slash commands with Discord. Run once (and again after adding/changing commands):
//   npm run deploy
const { REST, Routes } = require('discord.js');
require('./config');
const { commands } = require('./commands');

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !CLIENT_ID) {
  console.error('Set DISCORD_TOKEN and CLIENT_ID in .env');
  process.exit(1);
}

const rest = new REST().setToken(DISCORD_TOKEN);
const body = commands.map((c) => c.data.toJSON());

(async () => {
  // GUILD_ID set = instant update in that server. Empty = global (can take up to an hour).
  const route = GUILD_ID ? Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID) : Routes.applicationCommands(CLIENT_ID);
  await rest.put(route, { body });
  console.log(`Registered ${body.length} commands ${GUILD_ID ? `in guild ${GUILD_ID}` : 'globally'}.`);
})().catch((e) => { console.error(e); process.exit(1); });
