const { Client, GatewayIntentBits, Partials, Events } = require('discord.js');
require('./config');
const { slashData, handleHelpComponent } = require('./commands');
const { handlePrefix, handleSlash } = require('./runner');
const { handleAutoMod } = require('./automod');
const { handleAutoRespond } = require('./autorespond');
const failover = require('./failover');
const events = require('./events');
const honeypot = require('./honeypot');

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
    GatewayIntentBits.GuildVoiceStates, // voice commands (not a privileged intent)
  ],
  partials: [Partials.Channel],
});

client.once(Events.ClientReady, async (c) => {
  console.log(`✅ Logged in as ${c.user.tag} (${failover.role})`);
  events.startReminders(c);
  await require('./owners').load(c);
  if (failover.role === 'main') failover.startHeartbeat(c).catch((err) => console.error('[failover]', err.message));
  else return; // backup: main already registered the slash commands

  // Register slash commands on startup, so hosts without a shell (bot-hosting.net etc.) need no extra step.
  // Set AUTO_DEPLOY_COMMANDS=false in .env to turn this off.
  if (process.env.AUTO_DEPLOY_COMMANDS === 'false') return;
  const body = slashData();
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
  if (interaction.isChatInputCommand()) await handleSlash(interaction);
  else if (interaction.isButton() && await require('./delbuttons').handleButton(interaction)) return;
  else if (interaction.isButton() && await honeypot.handleButton(interaction)) return;
  else if (interaction.isButton() && await require('./aiactions').handleButton(interaction)) return;
  else if (interaction.isButton() || interaction.isStringSelectMenu()) await handleHelpComponent(interaction);
});

client.on(Events.MessageCreate, async (message) => {
  if (!message.guild || message.author.id === client.user.id) return;
  try {
    if (await honeypot.check(message)) return; // trap channel: wipe their recent messages
    const removed = await handleAutoMod(message);
    if (removed) return;
    events.onMessage(message).catch(() => {});
    if (await handlePrefix(message)) return;
    await handleAutoRespond(message);
  } catch (err) {
    console.error('message handler error:', err);
  }
});

client.on(Events.MessageDelete, (m) => events.onDelete(m));
client.on(Events.MessageUpdate, (before, after) => events.onEdit(before, after));
client.on(Events.GuildMemberAdd, (m) => events.onJoin(m).catch((err) => console.error('[join]', err.message)));
client.on(Events.GuildMemberRemove, (m) => events.onLeave(m).catch(() => {}));

const start = () => client.login(process.env.DISCORD_TOKEN).catch((err) => {
  if (err.code === 'TokenInvalid') console.error('❌ Discord rejected DISCORD_TOKEN. Reset it in the Developer Portal (Bot tab) and update .env.');
  else if (String(err.message).includes('disallowed intents'))
    console.error('❌ Turn on "Server Members Intent" and "Message Content Intent" in the Developer Portal → Bot tab, then Save.');
  else console.error('❌ Login failed:', err.message);
  process.exit(1);
});

if (failover.role === 'backup') failover.runAsBackup(start);
else start();
