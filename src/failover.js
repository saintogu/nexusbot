// Lets a second phone run the bot as a backup without double replies.
//
// BOT_ROLE=main   (default) logs in normally and, every 30s, writes "main alive <time>"
//                 into a private #nexusbot-status channel it creates itself.
// BOT_ROLE=backup stays offline and only reads that channel. If main hasn't written
//                 for 3 minutes, backup logs in and takes over. When main is back,
//                 backup exits and pm2 restarts it in standby again.
const { REST, Routes, ChannelType, PermissionFlagsBits } = require('discord.js');

const CHANNEL_NAME = 'nexusbot-status';
const BEAT_MS = 30_000;
const STALE_MS = 3 * 60_000;
const role = (process.env.BOT_ROLE || 'main').toLowerCase() === 'backup' ? 'backup' : 'main';

const rest = new REST().setToken(process.env.DISCORD_TOKEN || '');

async function guildIds() {
  if (process.env.GUILD_ID) return [process.env.GUILD_ID];
  const guilds = await rest.get(Routes.userGuilds());
  return guilds.map((g) => g.id);
}

async function findStatusChannel() {
  for (const id of await guildIds()) {
    const channels = await rest.get(Routes.guildChannels(id)).catch(() => []);
    const ch = channels.find((c) => c.name === CHANNEL_NAME && c.type === ChannelType.GuildText);
    if (ch) return ch.id;
  }
  return null;
}

/** Time of main's last heartbeat, or 0 if there is none. */
async function lastBeat(channelId) {
  const [msg] = await rest.get(Routes.channelMessages(channelId), { query: new URLSearchParams({ limit: '1' }) });
  const m = /^main alive (\d+)/.exec(msg?.content || '');
  return m ? Number(m[1]) : 0;
}

/** Main: make the status channel if needed and keep writing heartbeats. */
async function startHeartbeat(client) {
  const guild = process.env.GUILD_ID ? await client.guilds.fetch(process.env.GUILD_ID).catch(() => null) : client.guilds.cache.first();
  if (!guild) return;
  let channel = guild.channels.cache.find((c) => c.name === CHANNEL_NAME && c.type === ChannelType.GuildText);
  if (!channel) {
    channel = await guild.channels.create({
      name: CHANNEL_NAME,
      type: ChannelType.GuildText,
      topic: 'nexusbot uses this to tell the backup phone it is online. you can mute it, just don\'t delete it.',
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      ],
    }).catch((err) => { console.error(`[failover] couldn't create #${CHANNEL_NAME}:`, err.message); return null; });
    if (!channel) return;
    console.log(`[failover] made #${CHANNEL_NAME} in ${guild.name}`);
  }
  let msg = (await channel.messages.fetch({ limit: 1 }).catch(() => null))?.first();
  if (msg?.author.id !== client.user.id) msg = null;
  const beat = async () => {
    const text = `main alive ${Date.now()}`;
    try {
      if (msg) await msg.edit(text);
      else msg = await channel.send(text);
    } catch {
      msg = null; // message got deleted, send a new one next time
    }
  };
  await beat();
  setInterval(beat, BEAT_MS).unref();
}

/** Backup: wait until main is gone, then call start(). Once running, exit when main comes back. */
async function runAsBackup(start) {
  console.log('[failover] backup mode: waiting, main phone has the bot');
  let channelId = null;
  let running = false;
  let startedAt = 0;
  const check = async () => {
    try {
      channelId = channelId || (await findStatusChannel());
      const beat = channelId ? await lastBeat(channelId) : 0;
      const mainUp = Date.now() - beat < STALE_MS;
      if (!running && !mainUp) {
        console.log(`[failover] main hasn't checked in${beat ? ` since ${new Date(beat).toLocaleTimeString()}` : ''}, taking over`);
        running = true;
        startedAt = Date.now();
        start();
      } else if (running && mainUp && beat > startedAt) {
        console.log('[failover] main is back, going back to standby');
        process.exit(0); // pm2 restarts us in standby
      }
    } catch (err) {
      console.error('[failover] check failed:', err.message);
    }
  };
  await check();
  setInterval(check, BEAT_MS);
}

module.exports = { role, startHeartbeat, runAsBackup };
