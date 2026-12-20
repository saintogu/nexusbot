// Helpers shared by the command files.
const { ArgError } = require('./args');

/** Can the person running the command (and the bot) act on this member? Throws a friendly error if not. */
function canActOn(ctx, member, verb) {
  if (!member) return;
  if (member.id === ctx.user.id) throw new ArgError(`you can't ${verb} yourself`);
  if (member.id === ctx.client.user.id) throw new ArgError(`i can't ${verb} myself`);
  if (member.id === ctx.guild.ownerId) throw new ArgError(`you can't ${verb} the server owner`);
  const isOwner = ctx.user.id === ctx.guild.ownerId || require('./owners').isBotOwner(ctx.user.id);
  if (!isOwner && ctx.member.roles.highest.position <= member.roles.highest.position) {
    throw new ArgError(`you can't ${verb} ${member.user.username}, their role is the same or higher than yours`);
  }
  if (ctx.guild.members.me.roles.highest.position <= member.roles.highest.position) {
    throw new ArgError(`i can't ${verb} ${member.user.username}, their role is higher than mine. move my role up in server settings`);
  }
}

function canUseRole(ctx, role) {
  if (role.managed || role.id === ctx.guild.id) throw new ArgError(`${role.name} can't be given out by hand`);
  const isOwner = ctx.user.id === ctx.guild.ownerId || require('./owners').isBotOwner(ctx.user.id);
  if (!isOwner && ctx.member.roles.highest.position <= role.position) throw new ArgError(`${role.name} is the same or higher than your top role`);
  if (ctx.guild.members.me.roles.highest.position <= role.position) throw new ArgError(`${role.name} is higher than my role, so i can't manage it`);
}

const reasonText = (r) => r || 'no reason given';
const forReason = (r) => (r ? ` for ${r}` : '');
const who = (user) => `**${user.username}**`;
const ts = (ms, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const fmt = (n) => Number(n).toLocaleString('en-US');

/** fetch() JSON with a timeout. Throws ArgError with `failText` if it doesn't work. */
async function getJSON(url, failText = "couldn't reach that site right now, try again in a bit") {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': 'nexusbot' } });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch {
    throw new ArgError(failText);
  }
}

/** Person an "optional user" arg points at, or the one who ran the command. */
const targetOf = (ctx, a, key = 'user') => a[key]?.user || ctx.user;
const memberOf = (ctx, a, key = 'user') => (a[key] ? a[key].member : ctx.member);

module.exports = { canActOn, canUseRole, reasonText, forReason, who, ts, pick, rand, fmt, getJSON, targetOf, memberOf };
