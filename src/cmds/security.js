// Security: turn automod parts on and off per server, blocked words, log channel, new-account kicks.
const { PermissionFlagsBits: P } = require('discord.js');
const { embed, withAuthor } = require('../ui');
const { ArgError, UsageError } = require('../args');
const settings = require('../settings');
const { config } = require('../config');
const access = require('../access');
const { permName, sentence } = require('../ui');

const MODULE_IDS = ['information', 'moderation', 'server', 'utility', 'social', 'security', 'fun', 'economy', 'voice', 'manipulation'];

/** "ban" -> { key: 'ban', label: '`ban`', cmds: [ban] }, "fun" -> the whole fun module. */
function targetOf(raw) {
  const name = raw.toLowerCase().replace(/^[,/]/, '');
  const { commands, findCommand } = require('../commands');
  if (MODULE_IDS.includes(name)) {
    return { key: `module:${name}`, label: `the **${name}** module`, cmds: commands.filter((c) => c.category === name) };
  }
  const cmd = findCommand(name);
  if (!cmd) throw new ArgError(`there's no command or module called \`${raw}\``);
  return { key: cmd.name, label: `\`${cmd.name}\``, cmds: [cmd] };
}

const isBoss = (ctx) => ctx.user.id === ctx.guild.ownerId || ctx.member.permissions.has(P.Administrator) || require('../owners').isBotOwner(ctx.user.id);

/** Whitelisting hands out access, so you can only do it for commands you could use yourself. */
function mustHoldPerms(ctx, target) {
  if (isBoss(ctx)) return;
  const needs = [...new Set(target.cmds.map(access.permOf).filter(Boolean))];
  const missing = needs.filter((perm) => !ctx.member.permissions.has(perm));
  if (missing.length) throw new ArgError(`you need ${missing.map(permName).join(', ')} yourself to whitelist ${target.label}`);
}

const targetArg = { name: 'command', type: 'word', required: true, description: 'a command or a whole module, like ban or fun' };
const roleArg = { name: 'role', type: 'role', required: true, description: 'which role' };

function ruleCommand(name, aliases, list, add) {
  const word = list === 'allow' ? 'whitelist' : 'blacklist';
  const short = add
    ? (list === 'allow' ? 'let a role use a command' : 'stop a role from using a command')
    : `take a role off a command's ${word}`;
  const info = add
    ? (list === 'allow'
      ? 'lets everyone with a role use a command (or a whole module) even if they don\'t have the permission for it. you can only whitelist commands you could use yourself.'
      : 'stops everyone with a role from using a command (or a whole module), even if they have the permission. the owner and admins can always use everything.')
    : `removes a role from a command's ${word}.`;
  return {
    name, aliases, category: 'security', perms: P.ManageGuild,
    short, info, args: [targetArg, roleArg],
    example: `${name} ${list === 'allow' ? 'warn helpers' : 'fun muted'}`,
    async run(ctx, a) {
      const target = targetOf(a.command);
      if (add && list === 'allow') mustHoldPerms(ctx, target);
      const changed = access.setRule(ctx.guild.id, target.key, list, a.role.id, add);
      const roleName = a.role.id === ctx.guild.id ? '@everyone' : `${a.role}`;
      if (!changed) throw new ArgError(`${roleName} ${add ? 'is already' : "isn't"} on the ${word} for ${target.label}`);
      if (add && list === 'allow') return ctx.ok(`${roleName} can now use ${target.label}`);
      if (add) return ctx.ok(`${roleName} can no longer use ${target.label}`);
      return ctx.ok(`took ${roleName} off the ${word} for ${target.label}`);
    },
  };
}

const onOff = { name: 'state', type: 'word', required: true, description: 'on or off' };
function readOnOff(v) {
  const s = String(v).toLowerCase();
  if (['on', 'enable', 'yes', 'true'].includes(s)) return true;
  if (['off', 'disable', 'no', 'false'].includes(s)) return false;
  throw new UsageError('state');
}

function toggle(name, field, what, aliases = []) {
  return {
    name, aliases, category: 'security', perms: P.ManageGuild,
    short: `turn ${what} blocking on or off`,
    info: `turns ${what} blocking on or off for this server. staff with manage messages are never blocked.`,
    args: [onOff], example: `${name} on`,
    async run(ctx, a) {
      const on = readOnOff(a.state);
      settings.set(ctx.guild.id, { [field]: on });
      await ctx.ok(`${what} blocking is now **${on ? 'on' : 'off'}**`);
    },
  };
}

module.exports = [
  {
    name: 'security', aliases: ['automod', 'protection'], category: 'security', perms: P.ManageGuild,
    short: 'see what protection is on',
    info: 'shows which automod and security settings are on in this server.',
    args: [], example: 'security',
    async run(ctx) {
      const s = settings.get(ctx.guild.id);
      const mod = config.moderation;
      const yes = (v) => (v ? 'on' : 'off');
      const words = [...mod.blockedWords, ...s.blockedWords].filter(Boolean);
      await ctx.reply({ embeds: [withAuthor(embed([
        `**Invite links:** ${yes(s.antiInvite ?? mod.blockInvites)}`,
        `**All links:** ${yes(s.antiLink)}`,
        `**Spam:** ${yes(s.antiSpam ?? mod.antiSpam.enabled)}`,
        `**Blocked words:** ${words.length}`,
        `**New account kick:** ${s.minAccountAgeDays ? `accounts under ${s.minAccountAgeDays} days` : 'off'}`,
        `**Log channel:** ${s.logChannelId || mod.logChannelId ? `<#${s.logChannelId || mod.logChannelId}>` : 'none'}`,
      ].join('\n'), 'Security'), ctx.user)] });
    },
  },
  toggle('antiinvite', 'antiInvite', 'invite link', ['antiinv']),
  toggle('antilink', 'antiLink', 'link'),
  toggle('antispam', 'antiSpam', 'spam'),
  {
    name: 'blockword', aliases: ['filter', 'badword'], category: 'security', perms: P.ManageGuild,
    short: 'block a word from being said',
    info: 'adds or removes a word that gets deleted when someone says it. `blockword list` shows them.',
    args: [{ name: 'action', type: 'word', required: true, description: 'add, remove or list' }, { name: 'word', type: 'text', description: 'the word' }],
    example: 'blockword add badword',
    async run(ctx, a) {
      const list = settings.get(ctx.guild.id).blockedWords;
      const action = a.action.toLowerCase();
      if (action === 'list') {
        if (!list.length) return ctx.warn('no words are blocked here');
        return ctx.reply({ embeds: [withAuthor(embed(list.map((w, i) => `\`${i + 1}\` ||${w}||`).join('\n'), 'Blocked words'), ctx.user)] });
      }
      if (!a.word) throw new UsageError('word', true);
      const word = a.word.toLowerCase();
      if (action === 'add') {
        if (list.includes(word)) throw new ArgError('that word is already blocked');
        settings.set(ctx.guild.id, { blockedWords: [...list, word] });
        if (!ctx.isSlash) ctx.message.delete().catch(() => {});
        return ctx.ok(`blocked ||${word}||`);
      }
      if (action === 'remove' || action === 'delete') {
        if (!list.includes(word)) throw new ArgError("that word isn't blocked");
        settings.set(ctx.guild.id, { blockedWords: list.filter((w) => w !== word) });
        return ctx.ok(`unblocked ||${word}||`);
      }
      throw new UsageError('action');
    },
  },
  {
    name: 'setlog', aliases: ['logchannel', 'modlog'], category: 'security', perms: P.ManageGuild,
    short: 'pick where mod actions get logged',
    info: 'sets the channel where i post bans, kicks, mutes and automod actions. use `setlog off` to stop.',
    args: [{ name: 'channel', type: 'channel', description: 'the channel' }, { name: 'off', type: 'word', description: '"off" to stop logging' }],
    example: 'setlog #mod-log',
    async run(ctx, a) {
      if (!a.channel) {
        if (a.off?.toLowerCase() !== 'off') throw new UsageError('channel', true);
        settings.set(ctx.guild.id, { logChannelId: null });
        return ctx.ok('stopped logging here');
      }
      settings.set(ctx.guild.id, { logChannelId: a.channel.id });
      await ctx.ok(`mod actions will be logged in ${a.channel}`);
    },
  },
  {
    name: 'minage', aliases: ['accountage', 'antialt'], category: 'security', perms: P.ManageGuild,
    short: 'kick brand new accounts',
    info: 'kicks people whose discord account is younger than this many days when they join. good against alts and raids. use 0 to turn it off.',
    args: [{ name: 'days', type: 'integer', required: true, min: 0, max: 365, description: 'minimum account age in days (0 = off)' }], example: 'minage 7',
    async run(ctx, a) {
      settings.set(ctx.guild.id, { minAccountAgeDays: a.days });
      await ctx.ok(a.days ? `accounts younger than **${a.days} day${a.days === 1 ? '' : 's'}** get kicked when they join` : 'new account kicking is off');
    },
  },
  ruleCommand('whitelist', ['wl', 'allow'], 'allow', true),
  ruleCommand('unwhitelist', ['unwl'], 'allow', false),
  ruleCommand('blacklist', ['bl', 'deny'], 'deny', true),
  ruleCommand('unblacklist', ['unbl'], 'deny', false),
  {
    name: 'cmdperms', aliases: ['commandperms', 'perms'], category: 'security', perms: P.ManageGuild,
    short: 'see who can use a command',
    info: 'shows what a command needs and which roles are whitelisted or blacklisted for it. leave it out to see every rule in the server.',
    args: [{ name: 'command', type: 'word', description: 'a command or module (default: show all rules)' }], example: 'cmdperms ban',
    async run(ctx, a) {
      const rules = access.allRules(ctx.guild.id);
      const roles = (ids) => (ids?.length ? ids.map((id) => (id === ctx.guild.id ? '@everyone' : `<@&${id}>`)).join(' ') : 'none');
      if (a.command) {
        const target = targetOf(a.command);
        const r = rules[target.key] || {};
        const lines = [];
        if (target.cmds.length === 1) {
          const need = access.permOf(target.cmds[0]);
          lines.push(`**Needs:** ${need ? sentence(permName(need)) : 'nothing, anyone can use it'}`);
          const mod = rules[`module:${target.cmds[0].category}`];
          if (mod) lines.push(`**Module rules (${target.cmds[0].category}):** whitelist ${roles(mod.allow)}, blacklist ${roles(mod.deny)}`);
        }
        lines.push(`**Whitelist:** ${roles(r.allow)}`, `**Blacklist:** ${roles(r.deny)}`);
        return ctx.reply({ embeds: [withAuthor(embed(lines.join('\n'), `Permissions: ${target.key.replace('module:', '')}`), ctx.user).setFooter({ text: 'the owner and admins can always use everything' })], allowedMentions: { parse: [] } });
      }
      const entries = Object.entries(rules);
      if (!entries.length) return ctx.warn('there are no whitelist or blacklist rules yet');
      const lines = entries.map(([k, r], i) => `\`${i + 1}\` **${k.replace('module:', 'module ')}**: whitelist ${roles(r.allow)}, blacklist ${roles(r.deny)}`);
      await ctx.reply({ embeds: [withAuthor(embed(lines.join('\n').slice(0, 3500), 'Command permissions'), ctx.user).setFooter({ text: `${entries.length} entries` })], allowedMentions: { parse: [] } });
    },
  },
  {
    name: 'honeypot', aliases: ['trap'], category: 'security', perms: P.ManageGuild,
    short: 'a trap channel that catches spam bots',
    info: 'turns this channel into a trap for spam bots. `create` wipes the channel (it asks first) and posts a warning not to chat there. ' +
      'anyone who talks in it gets that message and their last 50 messages in the whole server deleted. the owner and admins are never caught. ' +
      'run `create` again in a trap channel to repost the warning. `remove` turns it back into a normal channel, `list` shows every trap channel.',
    args: [{ name: 'action', type: 'word', required: true, description: 'create, remove or list' }],
    example: 'honeypot create',
    async run(ctx, a) {
      const honeypot = require('../honeypot');
      const action = a.action.toLowerCase();
      if (action === 'list') {
        const ids = honeypot.list(ctx.guild.id).filter((id) => ctx.guild.channels.cache.has(id));
        return ctx.reply({ embeds: [withAuthor(embed(ids.map((id) => `<#${id}>`).join('\n') || 'No honeypot channels yet', 'Honeypots'), ctx.user)] });
      }
      if (action === 'remove' || action === 'delete' || action === 'off') {
        if (!honeypot.remove(ctx.guild.id, ctx.channel.id)) throw new ArgError("this channel isn't a honeypot");
        return ctx.ok(`${ctx.channel} is a normal channel again`);
      }
      if (action !== 'create') throw new UsageError('action', false);
      if (honeypot.isHoneypot(ctx.guild.id, ctx.channel.id)) {
        // already a trap: just post the warning again (e.g. after a design update)
        await honeypot.postCard(ctx.channel);
        if (ctx.isSlash) await ctx.interaction.reply({ content: 'posted the warning again', flags: require('discord.js').MessageFlags.Ephemeral });
        else ctx.message.delete().catch(() => {});
        return;
      }

      // the buttons are handled in honeypot.js, so they still work if the bot restarts in between
      const { tagged, v2 } = require('../ui');
      const msg = await ctx.reply({
        embeds: [tagged(ctx.user, `this deletes **every** message in ${ctx.channel} and turns it into a trap. anyone who talks here ` +
          'loses their last 50 messages in the whole server. you have 60 seconds to confirm.', 'warn')],
        components: [honeypot.confirmRow(ctx.user.id)],
      });
      setTimeout(() => {
        if (!honeypot.wasAnswered(msg.id)) {
          msg.edit(v2({ embeds: [tagged(ctx.user, 'timed out, nothing changed', 'warn')] })).catch(() => {});
        }
      }, honeypot.CONFIRM_MS);
    },
  },
  {
    name: 'autorespond', aliases: ['ar', 'autoreply'], category: 'server', perms: P.ManageGuild,
    short: 'pause or resume the auto replies',
    info: 'turns the automatic replies (the ai answers and keyword replies in chat) on or off for this server. `,ask` still works while they are off.',
    args: [onOff], example: 'autorespond off',
    async run(ctx, a) {
      const on = readOnOff(a.state);
      settings.set(ctx.guild.id, { autoRespond: on });
      await ctx.ok(`auto replies are now **${on ? 'on' : 'paused'}**`);
    },
  },
  {
    name: 'knowledge', aliases: ['kb', 'facts'], category: 'server', perms: P.ManageGuild,
    short: 'teach the ai new facts',
    info: 'adds facts the ai uses when it answers questions (on top of knowledge.md). ' +
      '`add <fact>` teaches it something, `list` shows what was added, `remove <number>` deletes one, `clear` deletes all added facts. ' +
      'write each fact as a full sentence, like "the windows version needs at least 4gb of ram".',
    args: [
      { name: 'action', type: 'word', required: true, description: 'add, list, remove or clear' },
      { name: 'fact', type: 'text', description: 'the fact to add, or the number to remove' },
    ],
    example: 'knowledge add nexusworks 0.14 comes out in january',
    async run(ctx, a) {
      const kb = require('../knowledge');
      const action = a.action.toLowerCase();
      if (action === 'add' || action === 'learn') {
        if (!a.fact) throw new UsageError('fact', true);
        const n = kb.add(a.fact, ctx.user);
        return ctx.ok(`got it, i'll use that when i answer (fact #${n})`);
      }
      if (action === 'list' || action === 'show') {
        const entries = kb.list();
        if (!entries.length) return ctx.reply({ embeds: [withAuthor(embed('No added facts yet. Add one with `knowledge add <fact>`', 'Knowledge'), ctx.user)] });
        const lines = entries.map((e, i) => `\`${i + 1}\` ${e.text.replace(/\n/g, ' ').slice(0, 180)}`);
        let body = '';
        for (const l of lines) { if (body.length + l.length > 3500) { body += '\n...'; break; } body += `${l}\n`; }
        return ctx.reply({ embeds: [withAuthor(embed(body.trim(), 'Knowledge'), ctx.user).setFooter({ text: `${entries.length} added fact${entries.length === 1 ? '' : 's'}` })], allowedMentions: { parse: [] } });
      }
      if (action === 'remove' || action === 'delete' || action === 'del') {
        const gone = kb.remove(Number(a.fact));
        if (!gone) throw new ArgError('give the number of the fact to remove (see `knowledge list`)');
        return ctx.ok(`removed: ${gone.text.slice(0, 150)}`);
      }
      if (action === 'clear') {
        const n = kb.clear();
        return ctx.ok(`removed all ${n} added fact${n === 1 ? '' : 's'}. the facts from github are still there`);
      }
      throw new UsageError('action', false);
    },
  },
  {
    name: 'aiwhitelist', aliases: ['aiwl', 'aiallow'], category: 'server', perms: P.ManageGuild,
    short: 'let people chat with the full ai',
    info: 'whitelisted people (or everyone with a whitelisted role) can ping me or reply to me and chat about anything, ' +
      `not just ${config.projectName.toLowerCase()}. everyone else only gets ${config.projectName.toLowerCase()} answers. ` +
      '`add @user/@role`, `remove @user/@role`, `list`.',
    args: [
      { name: 'action', type: 'word', required: true, description: 'add, remove or list' },
      { name: 'target', type: 'text', description: 'a user or role (mention or id)' },
    ],
    example: 'aiwhitelist add @tom',
    async run(ctx, a) {
      const action = a.action.toLowerCase();
      const s = settings.get(ctx.guild.id);
      if (action === 'list' || action === 'show') {
        const lines = [...s.aiUsers.map((id) => `<@${id}>`), ...s.aiRoles.map((id) => `<@&${id}>`)];
        return ctx.reply({
          embeds: [withAuthor(embed(lines.join('\n') || 'Nobody yet. Add someone with `aiwhitelist add @user`', 'AI whitelist'), ctx.user)
            .setFooter({ text: 'the bot owner can always use it' })],
          allowedMentions: { parse: [] },
        });
      }
      const adding = ['add', 'allow'].includes(action);
      if (!adding && !['remove', 'delete', 'del', 'deny'].includes(action)) throw new UsageError('action', false);
      if (!a.target) throw new UsageError('target', true);

      const id = (a.target.match(/\d{15,21}/) || [])[0];
      if (!id) throw new UsageError('target', false);
      const role = ctx.guild.roles.cache.get(id);
      const user = role ? null : await ctx.client.users.fetch(id).catch(() => null);
      if (!role && !user) throw new ArgError("couldn't find that user or role");
      const key = role ? 'aiRoles' : 'aiUsers';
      const list = s[key].filter((x) => x !== id);
      if (adding) list.push(id);
      else if (list.length === s[key].length) throw new ArgError(`${role ? role : user} isn't on the ai whitelist`);
      settings.set(ctx.guild.id, { [key]: list });
      const name = role ? `everyone with ${role}` : `${user}`;
      return ctx.ok(adding ? `${name} can now chat with the full ai (ping me or reply to me)` : `${name} is off the ai whitelist`);
    },
  },
];
