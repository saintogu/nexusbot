// Lets a second phone run the bot as a backup without double replies.
//
// Off unless STATUS_CHANNEL_ID is set in .env on BOTH phones: the id of a channel the bot can post in,
// ideally in a private server of your own (players never need to see it). The bot never makes channels.
//
// BOT_ROLE=main   (default) logs in normally and, every 30s, writes "main alive <time>" in that channel.
// BOT_ROLE=backup stays offline and only reads that channel. If main hasn't written
//                 for 3 minutes, backup logs in and takes over. When main is back,
//                 backup exits and pm2 restarts it in standby again.
const { REST, Routes, ChannelType } = require('discord.js');

const STATUS_CHANNEL_ID = (process.env.STATUS_CHANNEL_ID || '').trim();
const OLD_CHANNEL_NAME = 'nexusbot-status';
const OLD_TOPIC_START = 'nexusbot uses this to tell the backup phone';
const BEAT_MS = 30_000;
const STALE_MS = 3 * 60_000;
const role = (process.env.BOT_ROLE || 'main').toLowerCase() === 'backup' ? 'backup' : 'main';

const rest = new REST().setToken(process.env.DISCORD_TOKEN || '');

/** Time of main's last heartbeat, or 0 if there is none. */
async function lastBeat(channelId) {
  const [msg] = await rest.get(Routes.channelMessages(channelId), { query: new URLSearchParams({ limit: '1' }) });
  const m = /^main alive (\d+)/.exec(msg?.content || '');
  return m ? Number(m[1]) : 0;
}

/** Main: make the status channel if needed and keep writing heartbeats. */
/** Older versions made a #nexusbot-status channel by themselves. Delete those (only ones the bot made). */
async function removeOldStatusChannels(client) {
  for (const guild of client.guilds.cache.values()) {
    const old = guild.channels.cache.filter((c) => c.name === OLD_CHANNEL_NAME && c.type === ChannelType.GuildText && c.topic?.startsWith(OLD_TOPIC_START) && c.id !== STATUS_CHANNEL_ID);
    for (const ch of old.values()) {
      await ch.delete('nexusbot no longer uses this channel').then(() => console.log(`[failover] deleted old #${OLD_CHANNEL_NAME} in ${guild.name}`)).catch(() => {});
    }
  }
}

/** Main: keep writing heartbeats into STATUS_CHANNEL_ID (if set). */
async function startHeartbeat(client) {
  await removeOldStatusChannels(client).catch(() => {});
  if (!STATUS_CHANNEL_ID) return;
  const channel = await client.channels.fetch(STATUS_CHANNEL_ID).catch(() => null);
  if (!channel?.isTextBased()) {
    console.error(`[failover] can't use STATUS_CHANNEL_ID ${STATUS_CHANNEL_ID}: channel not found or not a text channel`);
    return;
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
  if (!STATUS_CHANNEL_ID) {
    console.error('[failover] backup mode needs STATUS_CHANNEL_ID in .env (same channel as the main phone). staying offline');
    return;
  }
  console.log('[failover] backup mode: waiting, main phone has the bot');
  const channelId = STATUS_CHANNEL_ID;
  let running = false;
  let startedAt = 0;
  const check = async () => {
    try {
      const beat = await lastBeat(channelId);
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
