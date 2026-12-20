// Shared look for every command reply (styled like the bleed bot):
// status replies are plain boxes with an icon in front, info pages get the purple bar. Sentence case.
// Everything is built as an embed first, then v2() turns it into a Components V2 container.
const {
  EmbedBuilder, PermissionsBitField, MessageFlags,
  ContainerBuilder, TextDisplayBuilder, SectionBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, ThumbnailBuilder, SeparatorBuilder, SeparatorSpacingSize,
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

// Icons used across replies. Swap any of them for a custom emoji in config.json -> "icons",
// e.g. "prefix": "<:prefix:123456789012345678>" (the bot has to be in the server the emoji is from).
const ICONS = {
  approve: '\u2705', warn: '\u26a0\ufe0f', deny: '\u274c',
  prefix: '\ud83d\udcbb', commands: '\ud83e\udde9', modules: '\ud83d\udce6',
  home: '\ud83d\uddc2\ufe0f', info: '\ud83d\udcd6', help: '\u2754', status: '\ud83d\udcc8',
  information: '\u2139\ufe0f', moderation: '\ud83d\udee1\ufe0f', server: '\ud83c\udfe0', utility: '\ud83e\uddf0',
  social: '\ud83d\udcac', security: '\ud83d\udd12', fun: '\ud83c\udfb2', economy: '\ud83e\ude99',
  voice: '\ud83c\udf99\ufe0f', manipulation: '\ud83d\uddbc\ufe0f', coin: '\ud83e\ude99',
};
const icon = (name) => (config.icons && config.icons[name]) || ICONS[name] || '';
const KINDS = { approve: true, warn: true, deny: true };

/** "you can't ban yourself. i tried" -> "You can't ban yourself. I tried" */
function sentence(text) {
  return String(text)
    .replace(/\bi(?=('m|'ll|'d|'ve)?\b)(?![-.])/g, 'I')
    .replace(/(^|[.!?]\s+|\n)([a-z])/g, (_, a, b) => a + b.toUpperCase());
}

/** One-line reply that tags the person: "✅ @mod: Banned **tom**". kind = approve | warn | deny | neutral */
function tagged(user, text, kind = 'neutral') {
  // plain box, no colored bar: the icon says how it went
  return new EmbedBuilder().setDescription(`${KINDS[kind] ? `${icon(kind)} ` : ''}${user}: ${sentence(text)}`);
}

/** Plain box with no colored bar (auto replies, reminders, say). */
const box = (text) => new EmbedBuilder().setDescription(String(text).slice(0, 3900));

/** Embed with the person's name and avatar on top (for lists and help pages). */
function withAuthor(e, user) {
  return e.setAuthor({ name: user.displayName || user.username, iconURL: user.displayAvatarURL?.() });
}

/** "BanMembers" -> "ban members" */
// the names Discord shows in server settings, where they differ from the code names
const PERM_NAMES = { ManageGuild: 'ManageServer', ManageGuildExpressions: 'ManageExpressions', ManageEmojisAndStickers: 'ManageExpressions', ModerateMembers: 'TimeoutMembers', ViewAuditLog: 'ViewAuditLog' };
function permName(flag) {
  const names = [...new Set(new PermissionsBitField(flag).toArray().map((n) => PERM_NAMES[n] || n))];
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

const textBox = (t) => new TextDisplayBuilder().setContent(t);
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
      .addTextDisplayComponents(...top.map(textBox))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(icon)));
  } else if (top.length) {
    box.addTextDisplayComponents(textBox(top.join('\n')));
  }

  if (d.fields?.length) {
    const parts = d.fields.map((f) => {
      const name = f.name.replace(/\*\*/g, '');
      const short = f.inline && !f.value.includes('\n') && !f.value.includes('```');
      return short ? `**${name}:** ${f.value}` : `**${name}**\n${f.value}`;
    });
    if (top.length) box.addSeparatorComponents(line());
    box.addTextDisplayComponents(textBox(parts.join('\n').slice(0, 3500)));
  }

  if (d.image?.url) box.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(d.image.url)));

  const foot = [d.footer?.text, d.timestamp ? `<t:${Math.floor(Date.parse(d.timestamp) / 1000)}:f>` : null].filter(Boolean);
  if (foot.length) box.addSeparatorComponents(line()).addTextDisplayComponents(textBox(`-# ${foot.join('  ·  ')}`));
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

module.exports = { v2, box, icon, textBox, line, embed, tagged, sentence, withAuthor, color, permName, parseDuration, formatDuration };
