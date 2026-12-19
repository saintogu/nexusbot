// Shared look for every command reply (styled like the bleed bot):
// green = done, yellow = warning/error, purple = info. Sentence case, small icon in front.
// Everything is built as an embed first, then v2() turns it into a Components V2 container.
const {
  EmbedBuilder, PermissionsBitField, MessageFlags,
  ContainerBuilder, TextDisplayBuilder, SectionBuilder, ThumbnailBuilder, SeparatorBuilder, SeparatorSpacingSize,
} = require('discord.js');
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


// ------------------------------------------------------------------ Components V2

const text = (t) => new TextDisplayBuilder().setContent(t);
const line = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

/** One embed -> one container with a colored bar. */
function toContainer(e) {
  const d = e.data || e;
  const box = new ContainerBuilder();
  if (d.color != null) box.setAccentColor(d.color);

  const head = [];
  if (d.author?.name) head.push(`-# ${d.author.name}`);
  if (d.title) head.push(`### ${d.title}`);
  const top = [];
  if (head.length) top.push(head.join('\n'));
  if (d.description) top.push(String(d.description).slice(0, 3500));

  const icon = d.author?.icon_url || d.thumbnail?.url;
  if (top.length && icon) {
    box.addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(...top.map(text))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(icon)));
  } else if (top.length) {
    box.addTextDisplayComponents(text(top.join('\n')));
  }

  if (d.fields?.length) {
    const parts = d.fields.map((f) => {
      const name = f.name.replace(/\*\*/g, '');
      const short = f.inline && !f.value.includes('\n') && !f.value.includes('```');
      return short ? `**${name}:** ${f.value}` : `**${name}**\n${f.value}`;
    });
    if (top.length) box.addSeparatorComponents(line());
    box.addTextDisplayComponents(text(parts.join('\n').slice(0, 3500)));
  }

  const foot = [d.footer?.text, d.timestamp ? `<t:${Math.floor(Date.parse(d.timestamp) / 1000)}:f>` : null].filter(Boolean);
  if (foot.length) box.addSeparatorComponents(line()).addTextDisplayComponents(text(`-# ${foot.join('  ·  ')}`));
  return box;
}

/**
 * Turns { embeds, components } into a Components V2 message. Buttons go inside the last box.
 * Mentions inside the text don't ping anyone unless allowedMentions says so.
 * Payloads without embeds (plain text) are returned as they are.
 */
function v2(payload) {
  if (!payload?.embeds?.length) return payload;
  const { embeds, components = [], content, flags, ...rest } = payload;
  const boxes = embeds.map(toContainer);
  for (const row of components) boxes[boxes.length - 1].addActionRowComponents(row);
  return {
    allowedMentions: { parse: [] },
    ...rest,
    components: boxes,
    flags: Number(flags || 0) | MessageFlags.IsComponentsV2,
  };
}

module.exports = { v2, embed, tagged, sentence, withAuthor, color, permName, parseDuration, formatDuration };
