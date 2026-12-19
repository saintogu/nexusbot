// Shared look for every command reply (styled like the bleed bot):
// green = done, yellow = warning/error, purple = info. Sentence case, small icon in front.
const { EmbedBuilder, PermissionsBitField } = require('discord.js');
const { config } = require('./config');

function color() {
  const c = String(config.embedColor || '#8b5cf6').replace('#', '');
  return parseInt(c, 16) || 0x8b5cf6;
}

/** A purple embed. `desc` is the main text, `title` is optional. */
function embed(desc, title) {
  const e = new EmbedBuilder().setColor(color());
  if (title) e.setTitle(title);
  if (desc) e.setDescription(desc);
  return e;
}

const KINDS = {
  approve: { color: 0xa4eb78, icon: '\u2705' },
  warn: { color: 0xffd04f, icon: '\u26a0\ufe0f' },
  deny: { color: 0xff6464, icon: '\u274c' },
};

/** "you can't ban yourself. i tried" -> "You can't ban yourself. I tried" */
function sentence(text) {
  return String(text)
    .replace(/\bi(?=('m|'ll|'d|'ve)?\b)(?![-.])/g, 'I')
    .replace(/(^|[.!?]\s+|\n)([a-z])/g, (_, a, b) => a + b.toUpperCase());
}

/** One-line reply that tags the person: "✅ @mod: Banned **tom**". kind = approve | warn | deny | neutral */
function tagged(user, text, kind = 'neutral') {
  const k = KINDS[kind];
  const e = embed(`${k ? `${k.icon} ` : ''}${user}: ${sentence(text)}`);
  if (k) e.setColor(k.color);
  return e;
}

/** Embed with the person's name and avatar on top (for lists and help pages). */
function withAuthor(e, user) {
  return e.setAuthor({ name: user.displayName || user.username, iconURL: user.displayAvatarURL?.() });
}

/** "BanMembers" -> "ban members" */
function permName(flag) {
  const names = new PermissionsBitField(flag).toArray();
  return names.map((n) => n.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()).join(', ');
}

const UNITS = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 };

/** "10m", "2h", "1d", "30s", "1w" -> milliseconds, or null */
function parseDuration(str) {
  const m = /^(\d+)\s*(s|sec|secs|seconds?|m|min|mins|minutes?|h|hr|hrs|hours?|d|days?|w|wk|wks|weeks?)$/i.exec(String(str || '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!n) return null;
  return n * UNITS[m[2][0].toLowerCase()];
}

/** milliseconds -> "10 minutes" */
function formatDuration(ms) {
  const parts = [['week', 6048e5], ['day', 864e5], ['hour', 36e5], ['minute', 6e4], ['second', 1e3]];
  for (const [name, size] of parts) {
    if (ms >= size && ms % size === 0) {
      const n = ms / size;
      return `${n} ${name}${n === 1 ? '' : 's'}`;
    }
  }
  return `${Math.round(ms / 1000)} seconds`;
}

module.exports = { embed, tagged, sentence, withAuthor, color, permName, parseDuration, formatDuration };
