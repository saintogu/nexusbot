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
})().catch((e) => {
  if (e.status === 401) console.error('❌ Discord rejected DISCORD_TOKEN. Check the token in .env (Bot tab → Reset Token).');
  else if (e.status === 404 || e.code === 50035) console.error('❌ CLIENT_ID or GUILD_ID looks wrong. Check them in .env.');
  else if (e.code === 50001) console.error('❌ The bot is not in that server yet. Invite it first (see README).');
  else console.error('❌ Failed to register commands:', e.message);
  console.error('Fix .env (or delete it and run setup.sh again to re-enter everything).');
  process.exit(1);
});
