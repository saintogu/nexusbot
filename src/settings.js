// Per-server settings changed with commands (,setprefix, ,welcome, ,antilink ...).
// Anything not set here falls back to config.json.
const { db } = require('./db');
const { config } = require('./config');

const store = db('settings');

const DEFAULTS = {
  prefix: null,           // null = config.prefix
  welcome: null,          // { channelId, message }
  goodbye: null,          // { channelId, message }
  autoroleId: null,
  logChannelId: null,     // null = config.moderation.logChannelId
  antiInvite: null,       // null = config.moderation.blockInvites
  antiLink: false,
  antiSpam: null,         // null = config.moderation.antiSpam.enabled
  blockedWords: [],       // added on top of config.moderation.blockedWords
  minAccountAgeDays: 0,   // kick accounts younger than this (0 = off)
  aiUsers: [],            // ,aiwhitelist: user ids that get the full AI chat
  aiRoles: [],            // ,aiwhitelist: role ids that get the full AI chat
  autoRespond: null,      // null = config.autoRespond.enabled, false = paused (,autorespond off)
  honeypots: [],          // trap channel ids (,honeypot create)
  honeypotStats: {},      // { channelId: { messageId, caught } }
};

const get = (guildId) => ({ ...DEFAULTS, ...store.get(guildId, {}) });
const set = (guildId, patch) => store.set(guildId, { ...store.get(guildId, {}), ...patch });
const prefixFor = (guildId) => (guildId && get(guildId).prefix) || config.prefix || ',';

module.exports = { get, set, prefixFor };
