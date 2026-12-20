// Who can use which command.
//
// 1. The server owner and anyone with Administrator can use everything.
// 2. A blacklisted role (for the command or its whole module) blocks it, even if you have the permission.
// 3. A whitelisted role lets you use it, even without the permission.
// 4. Otherwise you need the command's permission. Commands without one in the moderation, server,
//    security and voice modules use that module's default below, so regular members can't use them.
const { PermissionFlagsBits: P } = require('discord.js');
const settings = require('./settings');

const MODULE_PERMS = {
  moderation: P.ManageMessages,
  server: P.ManageGuild,
  security: P.ManageGuild,
  voice: P.MoveMembers,
};

/** The permission a command needs (its own, or its module's default). */
const permOf = (cmd) => cmd.perms ?? MODULE_PERMS[cmd.category] ?? null;

/** Rules for a command and its module, from data/settings.json. */
function rulesFor(guildId, cmd) {
  const all = settings.get(guildId).cmdRules || {};
  const mine = all[cmd.name] || {};
  const mod = all[`module:${cmd.category}`] || {};
  return { allow: [...(mine.allow || []), ...(mod.allow || [])], deny: [...(mine.deny || []), ...(mod.deny || [])] };
}

/** Role ids of a member (works for cached members and the raw member data slash commands sometimes give). */
const roleIds = (member) => (member?.roles?.cache ? [...member.roles.cache.keys()] : member?.roles || []);

/**
 * @returns {{ ok: true } | { ok: false, why: 'blacklisted' | 'permission', perm?: bigint }}
 */
function check({ guild, member, permissions, userId, username }, cmd) {
  if (userId === guild.ownerId || permissions?.has(P.Administrator)) return { ok: true };
  if (cmd.freeChatOk && require('./ai').isFreeChatUser({ id: userId, username })) return { ok: true };
  const rules = rulesFor(guild.id, cmd);
  const roles = new Set(roleIds(member));
  if (rules.deny.some((id) => roles.has(id))) return { ok: false, why: 'blacklisted' };
  if (rules.allow.some((id) => roles.has(id) || id === guild.id)) return { ok: true }; // guild.id = @everyone
  const need = permOf(cmd);
  if (need && !permissions?.has(need)) return { ok: false, why: 'permission', perm: need };
  return { ok: true };
}

/** Add or remove a role from a command's (or module's) whitelist / blacklist. Returns false if nothing changed. */
function setRule(guildId, target, list, roleId, add) {
  const all = { ...(settings.get(guildId).cmdRules || {}) };
  const entry = { allow: [], deny: [], ...(all[target] || {}) };
  const has = entry[list].includes(roleId);
  if (add === has) return false;
  entry[list] = add ? [...entry[list], roleId] : entry[list].filter((id) => id !== roleId);
  // a role can't be on both lists for the same thing
  if (add) {
    const other = list === 'allow' ? 'deny' : 'allow';
    entry[other] = entry[other].filter((id) => id !== roleId);
  }
  if (!entry.allow.length && !entry.deny.length) delete all[target];
  else all[target] = entry;
  settings.set(guildId, { cmdRules: all });
  return true;
}

const allRules = (guildId) => settings.get(guildId).cmdRules || {};

module.exports = { MODULE_PERMS, permOf, check, setRule, allRules };
