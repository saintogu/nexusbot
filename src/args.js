const { PermissionFlagsBits } = require('discord.js');
// Reads command arguments, both from prefix messages (",ban @tom spam") and slash commands.
//
// Arg types:
//   user      any discord user (mention or id). gives { user, member }; member is null if they're not in the server
//   member    someone in this server. gives { user, member }
//   duration  optional time like 10m / 2h / 1d (prefix: only taken if the word looks like a time)
//   integer   a whole number (min / max)
//   word      one word
//   text      the rest of the message
//   channel   a channel mention or id (prefix: optional, only taken if it looks like a channel)
//   role      a role mention, id, or name (prefix: takes the rest of the message)
const { parseDuration } = require('./ui');

class UsageError extends Error {
  /** arg = the argument's name, missing = true if it wasn't given at all (false = given but not valid) */
  constructor(arg, missing = false) {
    super(arg ? `${missing ? 'missing' : 'invalid'} ${arg}` : 'invalid usage');
    this.arg = arg;
    this.missing = missing;
  }
}
class ArgError extends Error {}

/** People can only point commands at channels they can see themselves (no peeking into staff channels). */
function canSee(ctx, ch) {
  if (!ctx.member || typeof ch.permissionsFor !== 'function') return true;
  return Boolean(ch.permissionsFor(ctx.member)?.has(PermissionFlagsBits.ViewChannel));
}

const USER_RE = /^<@!?(\d{15,25})>$|^(\d{15,25})$/;
const CHANNEL_RE = /^<#(\d{15,25})>$|^(\d{15,25})$/;
const ROLE_RE = /^<@&(\d{15,25})>$|^(\d{15,25})$/;

async function resolveUser(ctx, id, needMember) {
  const user = await ctx.client.users.fetch(id).catch(() => null);
  if (!user) throw new ArgError("couldn't find that user");
  const member = await ctx.guild.members.fetch(id).catch(() => null);
  if (needMember && !member) throw new ArgError(`${user.username} isn't in this server`);
  return { user, member };
}

/** Prefix commands: turn the words after the command name into named values. */
async function parsePrefix(ctx, specs, tokens) {
  const out = {};
  let i = 0;
  for (const spec of specs) {
    const tok = tokens[i];
    const missing = tok === undefined;

    switch (spec.type) {
      case 'user':
      case 'member': {
        if (missing) { if (spec.required) throw new UsageError(spec.name, true); break; }
        const m = USER_RE.exec(tok);
        if (!m) throw new UsageError(spec.name);
        out[spec.name] = await resolveUser(ctx, m[1] || m[2], spec.type === 'member');
        i++;
        break;
      }
      case 'duration': {
        const ms = missing ? null : parseDuration(tok);
        if (ms) { out[spec.name] = ms; i++; } else if (spec.required) throw new UsageError(spec.name, true);
        break;
      }
      case 'integer': {
        if (missing) { if (spec.required) throw new UsageError(spec.name, true); break; }
        const n = Number(tok);
        if (!Number.isInteger(n)) throw new UsageError(spec.name);
        if (spec.min !== undefined && n < spec.min) throw new ArgError(`${spec.name} has to be at least ${spec.min}`);
        if (spec.max !== undefined && n > spec.max) throw new ArgError(`${spec.name} can't be more than ${spec.max}`);
        out[spec.name] = n;
        i++;
        break;
      }
      case 'word': {
        if (missing) { if (spec.required) throw new UsageError(spec.name, true); break; }
        out[spec.name] = tok;
        i++;
        break;
      }
      case 'channel': {
        const m = missing ? null : CHANNEL_RE.exec(tok);
        if (m) {
          const ch = ctx.guild.channels.cache.get(m[1] || m[2]);
          if (!ch || !canSee(ctx, ch)) throw new ArgError("couldn't find that channel");
          out[spec.name] = ch;
          i++;
        } else if (spec.required) throw new UsageError(spec.name, true);
        break;
      }
      case 'role': {
        const rest = tokens.slice(i).join(' ').trim();
        if (!rest) { if (spec.required) throw new UsageError(spec.name, true); break; }
        const m = ROLE_RE.exec(rest);
        const role = m
          ? ctx.guild.roles.cache.get(m[1] || m[2])
          : ctx.guild.roles.cache.find((r) => r.name.toLowerCase() === rest.toLowerCase());
        if (!role) throw new ArgError(`couldn't find a role called ${rest}`);
        out[spec.name] = role;
        i = tokens.length;
        break;
      }
      case 'text': {
        const rest = tokens.slice(i).join(' ').trim();
        if (!rest) { if (spec.required) throw new UsageError(spec.name, true); break; }
        out[spec.name] = rest.slice(0, 1000);
        i = tokens.length;
        break;
      }
      default:
        throw new Error(`unknown arg type ${spec.type}`);
    }
  }
  return out;
}

/** Slash commands: read the options Discord already parsed. */
async function parseSlash(ctx, specs, interaction) {
  const o = interaction.options;
  const out = {};
  for (const spec of specs) {
    switch (spec.type) {
      case 'user':
      case 'member': {
        const user = o.getUser(spec.name);
        if (!user) break;
        out[spec.name] = await resolveUser(ctx, user.id, spec.type === 'member');
        break;
      }
      case 'duration': {
        const raw = o.getString(spec.name);
        if (!raw) break;
        const ms = parseDuration(raw);
        if (!ms) throw new ArgError(`"${raw}" isn't a time. try something like 10m, 2h or 1d`);
        out[spec.name] = ms;
        break;
      }
      case 'integer': {
        const n = o.getInteger(spec.name);
        if (n !== null) out[spec.name] = n;
        break;
      }
      case 'word':
      case 'text': {
        const s = o.getString(spec.name);
        if (s) out[spec.name] = s.trim().slice(0, 1000);
        break;
      }
      case 'channel': {
        const ch = o.getChannel(spec.name);
        if (ch && !canSee(ctx, ctx.guild.channels.cache.get(ch.id) || ch)) throw new ArgError("couldn't find that channel");
        if (ch) out[spec.name] = ctx.guild.channels.cache.get(ch.id) || ch;
        break;
      }
      case 'role': {
        const r = o.getRole(spec.name);
        if (r) out[spec.name] = ctx.guild.roles.cache.get(r.id) || r;
        break;
      }
      default:
        throw new Error(`unknown arg type ${spec.type}`);
    }
  }
  return out;
}

module.exports = { parsePrefix, parseSlash, UsageError, ArgError };
