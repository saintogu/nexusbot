// Economy: coins per server. Wallet + bank, daily / work / beg, pay, rob, gambling, leaderboard.
const { PermissionFlagsBits: P } = require('discord.js');
const { embed, withAuthor, icon, formatDuration } = require('../ui');
const { ArgError, UsageError } = require('../args');
const { db } = require('../db');
const { ts, fmt, rand, pick } = require('../cmdutil');

const eco = db('economy'); // "guildId:userId" -> { wallet, bank, cd: { daily, weekly, work, beg, rob } }
const key = (ctx, id) => `${ctx.guild.id}:${id}`;
const get = (ctx, id) => ({ wallet: 0, bank: 0, cd: {}, ...eco.get(key(ctx, id), {}) });
const save = (ctx, id, acc) => eco.set(key(ctx, id), acc);
const coins = (n) => `${icon('coin')} **${fmt(n)}**`;

/** "500", "all", "half", "1k" -> a number (max = what you have). */
function amountOf(raw, max) {
  const s = String(raw).toLowerCase();
  let n;
  if (s === 'all' || s === 'max') n = max;
  else if (s === 'half') n = Math.floor(max / 2);
  else {
    const m = /^(\d+(?:\.\d+)?)(k|m)?$/.exec(s.replace(/,/g, ''));
    if (!m) throw new UsageError('amount');
    n = Math.floor(Number(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1));
  }
  if (n <= 0) throw new ArgError(max <= 0 ? "you don't have any coins for that" : 'the amount has to be more than 0');
  if (n > max) throw new ArgError(`you only have ${coins(max)}`);
  return n;
}

/** Throws if the cooldown is still running, otherwise starts it. */
function cooldown(acc, name, ms) {
  const next = (acc.cd[name] || 0) + ms;
  if (Date.now() < next) throw new ArgError(`you can do that again ${ts(next)}`);
  acc.cd[name] = Date.now();
}

const amount = { name: 'amount', type: 'word', required: true, description: 'a number, "half" or "all"' };
const JOBS = ['fixed some bugs', 'modeled a car', 'made a game trailer', 'moderated a server', 'built a map', 'rigged a character', 'wrote some scripts', 'tested a build', 'made thumbnails', 'delivered pizza'];

function payday(name, aliases, short, ms, min, max, lines) {
  return {
    name, aliases, category: 'economy',
    short, info: `${short}. you can do it every ${formatDuration(ms)}.`,
    args: [], example: name,
    async run(ctx) {
      const acc = get(ctx, ctx.user.id);
      cooldown(acc, name, ms);
      const n = rand(min, max);
      acc.wallet += n;
      save(ctx, ctx.user.id, acc);
      await ctx.ok(lines(n));
    },
  };
}

module.exports = [
  {
    name: 'balance', aliases: ['bal', 'money', 'wallet'], category: 'economy',
    short: 'see how many coins you have',
    info: 'shows the coins in your wallet and bank.',
    args: [{ name: 'user', type: 'user', description: 'who (default: you)' }], example: 'balance',
    async run(ctx, a) {
      const u = a.user?.user || ctx.user;
      const acc = get(ctx, u.id);
      await ctx.reply({ embeds: [withAuthor(embed([
        `**Wallet:** ${coins(acc.wallet)}`, `**Bank:** ${coins(acc.bank)}`, `**Total:** ${coins(acc.wallet + acc.bank)}`,
      ].join('\n'), `${u.username}'s balance`), ctx.user)] });
    },
  },
  payday('daily', [], 'collect your daily coins', 864e5, 400, 600, (n) => `you collected ${coins(n)} for today`),
  payday('weekly', [], 'collect your weekly coins', 7 * 864e5, 2500, 3500, (n) => `you collected ${coins(n)} for this week`),
  payday('work', ['job'], 'work for some coins', 36e5, 100, 400, (n) => `you ${pick(JOBS)} and got paid ${coins(n)}`),
  payday('beg', [], 'beg for a few coins', 2 * 6e4, 0, 80, (n) => (n ? `someone felt bad and gave you ${coins(n)}` : 'nobody gave you anything, try again later')),
  {
    name: 'deposit', aliases: ['dep'], category: 'economy',
    short: 'put coins in the bank',
    info: 'moves coins from your wallet to your bank where they can’t be stolen.',
    args: [amount], example: 'deposit all',
    async run(ctx, a) {
      const acc = get(ctx, ctx.user.id);
      const n = amountOf(a.amount, acc.wallet);
      acc.wallet -= n; acc.bank += n;
      save(ctx, ctx.user.id, acc);
      await ctx.ok(`put ${coins(n)} in the bank`);
    },
  },
  {
    name: 'withdraw', aliases: ['with', 'wd'], category: 'economy',
    short: 'take coins out of the bank',
    info: 'moves coins from your bank to your wallet.',
    args: [amount], example: 'withdraw 500',
    async run(ctx, a) {
      const acc = get(ctx, ctx.user.id);
      const n = amountOf(a.amount, acc.bank);
      acc.bank -= n; acc.wallet += n;
      save(ctx, ctx.user.id, acc);
      await ctx.ok(`took ${coins(n)} out of the bank`);
    },
  },
  {
    name: 'pay', aliases: ['give'], category: 'economy',
    short: 'give someone coins',
    info: 'gives someone coins from your wallet.',
    args: [{ name: 'user', type: 'user', required: true, description: 'who' }, amount], example: 'pay @tom 250',
    async run(ctx, a) {
      const them = a.user.user;
      if (them.id === ctx.user.id) throw new ArgError("you can't pay yourself");
      if (them.bot) throw new ArgError("bots don't need coins");
      const me = get(ctx, ctx.user.id);
      const n = amountOf(a.amount, me.wallet);
      const other = get(ctx, them.id);
      me.wallet -= n; other.wallet += n;
      save(ctx, ctx.user.id, me); save(ctx, them.id, other);
      await ctx.ok(`gave **${them.username}** ${coins(n)}`);
    },
  },
  {
    name: 'rob', aliases: ['heist'], category: 'economy',
    short: "try to steal someone's coins",
    info: "tries to steal from someone's wallet. it works about 40% of the time, and if you get caught you pay a fine. you need 200 coins to try. once an hour.",
    args: [{ name: 'user', type: 'user', required: true, description: 'who' }], example: 'rob @tom',
    async run(ctx, a) {
      const them = a.user.user;
      if (them.id === ctx.user.id) throw new ArgError("you can't rob yourself");
      const me = get(ctx, ctx.user.id);
      const other = get(ctx, them.id);
      if (me.wallet < 200) throw new ArgError(`you need at least ${coins(200)} in your wallet to rob someone`);
      if (other.wallet < 100) throw new ArgError(`**${them.username}** doesn't have enough in their wallet to be worth it`);
      cooldown(me, 'rob', 36e5);
      if (Math.random() < 0.4) {
        const n = Math.floor(other.wallet * rand(10, 40) / 100);
        me.wallet += n; other.wallet -= n;
        save(ctx, ctx.user.id, me); save(ctx, them.id, other);
        return ctx.ok(`you stole ${coins(n)} from **${them.username}**`);
      }
      const fine = Math.min(me.wallet, rand(150, 300));
      me.wallet -= fine; other.wallet += fine;
      save(ctx, ctx.user.id, me); save(ctx, them.id, other);
      await ctx.warn(`you got caught and paid **${them.username}** ${coins(fine)}`);
    },
  },
  {
    name: 'gamble', aliases: ['bet'], category: 'economy',
    short: 'double or nothing',
    info: 'bet some coins. 45% chance to double them, otherwise you lose them.',
    args: [amount], example: 'gamble 100',
    async run(ctx, a) {
      const acc = get(ctx, ctx.user.id);
      const n = amountOf(a.amount, acc.wallet);
      const won = Math.random() < 0.45;
      acc.wallet += won ? n : -n;
      save(ctx, ctx.user.id, acc);
      if (won) await ctx.ok(`you won ${coins(n)}, you have ${coins(acc.wallet)} now`);
      else await ctx.warn(`you lost ${coins(n)}, you have ${coins(acc.wallet)} left`);
    },
  },
  {
    name: 'slots', aliases: ['slot'], category: 'economy',
    short: 'spin the slot machine',
    info: 'spin the slots. two matching pays 2x, three matching pays 5x, three sevens pays 10x.',
    args: [amount], example: 'slots 100',
    async run(ctx, a) {
      const acc = get(ctx, ctx.user.id);
      const n = amountOf(a.amount, acc.wallet);
      const reel = ['\ud83c\udf52', '\ud83c\udf4b', '\ud83c\udf47', '\ud83d\udd14', '\u2b50', '7\ufe0f\u20e3'];
      const spin = [pick(reel), pick(reel), pick(reel)];
      const same = new Set(spin).size;
      const mult = same === 1 ? (spin[0] === reel[5] ? 10 : 5) : same === 2 ? 2 : 0;
      acc.wallet += mult ? n * (mult - 1) : -n;
      save(ctx, ctx.user.id, acc);
      const line = `**[ ${spin.join(' ')} ]**\n`;
      if (mult) await ctx.ok(`${line}you won ${coins(n * mult)} (${mult}x)`);
      else await ctx.warn(`${line}no match, you lost ${coins(n)}`);
    },
  },
  {
    name: 'leaderboard', aliases: ['lb', 'rich', 'top'], category: 'economy',
    short: 'see the richest people here',
    info: 'shows the 10 people with the most coins in this server.',
    args: [], example: 'leaderboard',
    async run(ctx) {
      const prefix = `${ctx.guild.id}:`;
      const rows = eco.entries().filter(([k]) => k.startsWith(prefix))
        .map(([k, v]) => [k.slice(prefix.length), (v.wallet || 0) + (v.bank || 0)])
        .filter(([, t]) => t > 0).sort((x, y) => y[1] - x[1]);
      if (!rows.length) return ctx.warn('nobody has any coins yet, try `daily`');
      const lines = rows.slice(0, 10).map(([id, t], i) => `\`${i + 1}\` <@${id}> - ${coins(t)}`);
      await ctx.reply({ embeds: [withAuthor(embed(lines.join('\n'), 'Leaderboard'), ctx.user).setFooter({ text: `${rows.length} entries` })], allowedMentions: { parse: [] } });
    },
  },
  {
    name: 'addmoney', aliases: ['addcoins'], category: 'economy', perms: P.ManageGuild,
    short: 'give someone coins out of thin air',
    info: 'adds coins to someone’s wallet. for giveaways and events.',
    args: [{ name: 'user', type: 'user', required: true, description: 'who' }, { name: 'amount', type: 'integer', required: true, min: 1, max: 1e9, description: 'how many' }],
    example: 'addmoney @tom 1000',
    async run(ctx, a) {
      const acc = get(ctx, a.user.user.id);
      acc.wallet += a.amount;
      save(ctx, a.user.user.id, acc);
      await ctx.ok(`added ${coins(a.amount)} to **${a.user.user.username}**`);
    },
  },
  {
    name: 'removemoney', aliases: ['takecoins'], category: 'economy', perms: P.ManageGuild,
    short: 'take coins away from someone',
    info: 'takes coins from someone’s wallet (and bank if the wallet runs out).',
    args: [{ name: 'user', type: 'user', required: true, description: 'who' }, { name: 'amount', type: 'integer', required: true, min: 1, max: 1e9, description: 'how many' }],
    example: 'removemoney @tom 500',
    async run(ctx, a) {
      const acc = get(ctx, a.user.user.id);
      let left = a.amount;
      const fromWallet = Math.min(acc.wallet, left); acc.wallet -= fromWallet; left -= fromWallet;
      const fromBank = Math.min(acc.bank, left); acc.bank -= fromBank;
      save(ctx, a.user.user.id, acc);
      await ctx.ok(`took ${coins(fromWallet + fromBank)} from **${a.user.user.username}**`);
    },
  },
];
