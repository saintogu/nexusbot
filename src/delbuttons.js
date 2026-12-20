// "Auto-delete in 60s" + "Delete" buttons under the bot's replies.
// Allowed: the person the bot answered, anyone with Manage Messages in that channel,
// people on the AI whitelist and the bot owner. Everything is in the button id, so it works after restarts.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits: P } = require('discord.js');

const AUTO_MS = 60_000;

const row = (ownerId) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`del:auto:${ownerId}`).setLabel('Auto-delete in 60s').setStyle(ButtonStyle.Secondary),
  new ButtonBuilder().setCustomId(`del:now:${ownerId}`).setLabel('Delete').setStyle(ButtonStyle.Danger),
);

/** True if the payload already has its own buttons or menus (confirm cards, help menu...). */
function hasControls(payload) {
  let found = false;
  const walk = (c) => {
    const j = c?.toJSON ? c.toJSON() : c;
    if (!j || found) return;
    if (j.type === 2 || j.type === 3 || (j.type >= 5 && j.type <= 8)) { found = true; return; }
    for (const k of j.components || []) walk(k);
    if (j.accessory) walk(j.accessory);
  };
  for (const c of payload?.components || []) walk(c);
  return found;
}

/** Adds the two buttons inside the last V2 container of a payload (unless it has controls already). */
function attach(payload, ownerId) {
  if (!ownerId || !payload?.components?.length || hasControls(payload)) return payload;
  const last = payload.components[payload.components.length - 1];
  if (typeof last?.addActionRowComponents !== 'function') return payload;
  last.addActionRowComponents(row(ownerId));
  return payload;
}

async function allowed(i, ownerId) {
  if (i.user.id === ownerId) return true;
  if (require('./owners').isBotOwner(i.user.id)) return true;
  if (i.memberPermissions?.has(P.ManageMessages)) return true;
  const member = i.member?.roles?.cache ? i.member : await i.guild?.members.fetch(i.user.id).catch(() => null);
  return require('./ai').isFreeChatUser(i.user, member);
}

const timers = new Map(); // messageId -> timeout

async function handleButton(i) {
  if (!i.customId?.startsWith('del:')) return false;
  const [, kind, ownerId] = i.customId.split(':');
  try {
    if (!(await allowed(i, ownerId))) {
      const { v2, tagged } = require('./ui');
      await i.reply({ ...v2({ embeds: [tagged(i.user, "only the person i replied to or a mod can do that", 'warn')] }), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return true;
    }
    if (kind === 'now') {
      clearTimeout(timers.get(i.message.id));
      await i.deferUpdate().catch(() => {});
      await i.message.delete().catch(() => {});
      return true;
    }
    // auto: delete in 60 seconds, and show when on the button
    if (!timers.has(i.message.id)) {
      const msg = i.message;
      timers.set(msg.id, setTimeout(() => { timers.delete(msg.id); msg.delete().catch(() => {}); }, AUTO_MS));
    }
    const comps = i.message.components.map((c) => c.toJSON());
    const relabel = (c) => {
      if (c.type === 2 && c.custom_id === i.customId) { c.label = 'Deleting in 60s'; c.disabled = true; }
      for (const k of c.components || []) relabel(k);
    };
    comps.forEach(relabel);
    await i.update({ components: comps }).catch(() => i.deferUpdate().catch(() => {}));
  } catch (err) {
    console.error('[delete button]', err.message);
  }
  return true;
}

module.exports = { attach, handleButton, hasControls };
