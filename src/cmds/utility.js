// Utility: snipe, afk, reminders, polls, calculator, timestamps, colors, dictionary, weather.
const { PermissionFlagsBits: P, EmbedBuilder } = require('discord.js');
const { embed, withAuthor } = require('../ui');
const { ArgError } = require('../args');
const { db } = require('../db');
const { ts, getJSON } = require('../cmdutil');
const events = require('../events');

const NUMBERS = ['1\ufe0f\u20e3', '2\ufe0f\u20e3', '3\ufe0f\u20e3', '4\ufe0f\u20e3', '5\ufe0f\u20e3', '6\ufe0f\u20e3', '7\ufe0f\u20e3', '8\ufe0f\u20e3', '9\ufe0f\u20e3', '\ud83d\udd1f'];

/** Small calculator: + - * / % ^, brackets, decimals. No eval. */
function calculate(input) {
  const src = input.replace(/\s+/g, '').replace(/[x×]/gi, '*').replace(/÷/g, '/').replace(/\*\*/g, '^');
  let i = 0;
  const peek = () => src[i];
  const fail = () => { throw new ArgError("i can't work that out, use numbers and + - * / % ^ ( )"); };
  function number() {
    const m = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(src.slice(i));
    if (!m) fail();
    i += m[0].length;
    return parseFloat(m[0]);
  }
  function factor() {
    if (peek() === '-') { i++; return -factor(); }
    if (peek() === '+') { i++; return factor(); }
    let v;
    if (peek() === '(') { i++; v = expr(); if (peek() !== ')') fail(); i++; } else v = number();
    if (peek() === '^') { i++; v = v ** factor(); }
    return v;
  }
  function term() {
    let v = factor();
    while (['*', '/', '%'].includes(peek())) {
      const op = src[i++];
      const r = factor();
      v = op === '*' ? v * r : op === '/' ? v / r : v % r;
    }
    return v;
  }
  function expr() {
    let v = term();
    while (peek() === '+' || peek() === '-') v = src[i++] === '+' ? v + term() : v - term();
    return v;
  }
  if (!src) fail();
  const out = expr();
  if (i !== src.length || !Number.isFinite(out)) fail();
  return Math.round(out * 1e10) / 1e10;
}

const reminders = db('reminders');

module.exports = [
  {
    name: 'snipe', aliases: ['s'], category: 'utility',
    short: 'see the last deleted message',
    info: 'shows the last message someone deleted in this channel. add a number to go further back.',
    args: [{ name: 'number', type: 'integer', min: 1, max: 20, description: '1 = the latest one' }], example: 'snipe 2',
    async run(ctx, a) {
      const list = events.snipes.get(ctx.channel.id) || [];
      const n = a.number || 1;
      const s = list[n - 1];
      if (!s) return ctx.warn(n === 1 ? 'nothing to snipe here' : `there ${list.length === 1 ? 'is only 1 deleted message' : `are only ${list.length} deleted messages`} saved here`);
      const box = new EmbedBuilder().setAuthor({ name: s.author, iconURL: s.avatar || undefined }).setDescription(s.content || '*no text*')
        .setFooter({ text: `deleted ${n} of ${list.length}` }).setTimestamp(s.at).setColor(require('../ui').color());
      if (s.image) box.setImage(s.image);
      await ctx.reply({ embeds: [box] });
    },
  },
  {
    name: 'editsnipe', aliases: ['es'], category: 'utility',
    short: 'see the last edited message',
    info: 'shows what the last edited message in this channel said before it was changed.',
    args: [], example: 'editsnipe',
    async run(ctx) {
      const s = events.editSnipes.get(ctx.channel.id);
      if (!s) return ctx.warn('nothing to snipe here');
      const box = new EmbedBuilder().setAuthor({ name: s.author, iconURL: s.avatar || undefined }).setColor(require('../ui').color())
        .addFields({ name: 'Before', value: s.before.slice(0, 1000) || '*no text*' }, { name: 'After', value: s.after.slice(0, 1000) || '*no text*' })
        .setTimestamp(s.at);
      await ctx.reply({ embeds: [box] });
    },
  },
  {
    name: 'clearsnipe', aliases: ['cs'], category: 'utility', perms: P.ManageMessages,
    short: 'forget the sniped messages here',
    info: 'clears the saved deleted and edited messages for this channel so nobody can snipe them.',
    args: [], example: 'clearsnipe',
    async run(ctx) {
      events.snipes.delete(ctx.channel.id);
      events.editSnipes.delete(ctx.channel.id);
      await ctx.ok('cleared the snipes for this channel');
    },
  },
  {
    name: 'afk', category: 'utility',
    short: "let people know you're away",
    info: "sets you as away. when someone pings you they'll see your message. it turns off when you talk again.",
    args: [{ name: 'reason', type: 'text', description: "what you're doing" }], example: 'afk eating',
    async run(ctx, a) {
      events.afk.set(`${ctx.guild.id}:${ctx.user.id}`, { reason: a.reason || 'AFK', at: Date.now() });
      await ctx.ok(`you're now afk: **${a.reason || 'AFK'}**`);
    },
  },
  {
    name: 'remind', aliases: ['remindme', 'reminder'], category: 'utility',
    short: 'get reminded about something later',
    info: "pings you about something after a while. works with times like 10m, 2h or 3d (max 30 days). it still works if i restart.",
    args: [{ name: 'time', type: 'duration', required: true, description: 'when, like 10m, 2h or 1d' }, { name: 'text', type: 'text', required: true, description: 'what to remind you about' }],
    example: 'remind 2h check the oven',
    async run(ctx, a) {
      if (a.time > 30 * 864e5) throw new ArgError("i can only remind you up to 30 days ahead");
      if (reminders.entries().filter(([, r]) => r.userId === ctx.user.id).length >= 25) throw new ArgError('you already have 25 reminders, wait for some to go off first');
      const at = Date.now() + a.time;
      const id = `${ctx.user.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      reminders.set(id, { userId: ctx.user.id, channelId: ctx.channel.id, text: a.text, at, made: Date.now() });
      await ctx.ok(`i'll remind you ${ts(at)}: **${a.text}**`);
    },
  },
  {
    name: 'reminders', category: 'utility',
    short: 'see your reminders',
    info: 'lists the reminders you have coming up.',
    args: [], example: 'reminders',
    async run(ctx) {
      const mine = reminders.entries().filter(([, r]) => r.userId === ctx.user.id).sort((x, y) => x[1].at - y[1].at);
      if (!mine.length) return ctx.warn("you don't have any reminders");
      const lines = mine.map(([, r], i) => `\`${i + 1}\` ${r.text} - ${ts(r.at)}`);
      await ctx.reply({ embeds: [withAuthor(embed(lines.join('\n').slice(0, 3500), 'Your reminders'), ctx.user).setFooter({ text: `${mine.length} entries` })] });
    },
  },
  {
    name: 'poll', category: 'utility',
    short: 'start a quick poll',
    info: 'starts a poll people vote on with reactions. split the question and choices with `|`. leave out the choices for a yes/no poll.',
    args: [{ name: 'question', type: 'text', required: true, description: 'question | choice 1 | choice 2 ...' }], example: 'poll best map? | city | desert | island',
    async run(ctx, a) {
      const [question, ...choices] = a.question.split('|').map((x) => x.trim()).filter(Boolean);
      if (choices.length > 10) throw new ArgError('10 choices max');
      if (choices.length === 1) throw new ArgError('give at least 2 choices, or none for a yes/no poll');
      const body = choices.length ? choices.map((c, i) => `${NUMBERS[i]} ${c}`).join('\n') : '';
      const msg = await ctx.reply({ embeds: [withAuthor(embed(body || null, question), ctx.user).setFooter({ text: 'vote with the reactions below' })] });
      const reacts = choices.length ? NUMBERS.slice(0, choices.length) : ['\ud83d\udc4d', '\ud83d\udc4e'];
      for (const r of reacts) await msg?.react?.(r).catch(() => {});
      if (!ctx.isSlash) ctx.message.delete().catch(() => {});
    },
  },
  {
    name: 'calc', aliases: ['math', 'calculate'], category: 'utility',
    short: 'do some quick math',
    info: 'works out a sum for you. supports + - * / % ^ and brackets.',
    args: [{ name: 'sum', type: 'text', required: true, description: 'like (5 + 3) * 2' }], example: 'calc (5 + 3) * 2',
    async run(ctx, a) {
      await ctx.ok(`\`${a.sum}\` = **${calculate(a.sum).toLocaleString('en-US', { maximumFractionDigits: 10 })}**`);
    },
  },
  {
    name: 'timestamp', aliases: ['time', 'ts'], category: 'utility',
    short: 'make a discord timestamp',
    info: "turns a time from now (like 2h or 3d) into discord timestamps that show in everyone's own time zone. copy the code you want.",
    args: [{ name: 'time', type: 'duration', description: 'how far from now, like 2h (default: now)' }], example: 'timestamp 2h',
    async run(ctx, a) {
      const t = Math.floor((Date.now() + (a.time || 0)) / 1000);
      const lines = ['t', 'T', 'd', 'D', 'f', 'F', 'R'].map((s) => `<t:${t}:${s}> \`<t:${t}:${s}>\``);
      await ctx.reply({ embeds: [withAuthor(embed(lines.join('\n'), 'Timestamps'), ctx.user)] });
    },
  },
  {
    name: 'color', aliases: ['colour', 'hex'], category: 'utility',
    short: 'look up a color',
    info: 'shows a hex color as rgb and decimal, with the color itself on the side of the box.',
    args: [{ name: 'hex', type: 'word', required: true, description: 'like #8b5cf6' }], example: 'color #8b5cf6',
    async run(ctx, a) {
      const hex = a.hex.replace('#', '').toLowerCase();
      if (!/^[0-9a-f]{6}$|^[0-9a-f]{3}$/.test(hex)) throw new ArgError('give me a hex color like #8b5cf6');
      const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
      const n = parseInt(full, 16);
      const box = embed([`**Hex:** \`#${full}\``, `**RGB:** \`${n >> 16}, ${(n >> 8) & 255}, ${n & 255}\``, `**Decimal:** \`${n}\``].join('\n'), `#${full}`).setColor(n);
      await ctx.reply({ embeds: [box] });
    },
  },
  {
    name: 'define', aliases: ['dictionary', 'dict'], category: 'utility',
    short: 'look up what a word means',
    info: 'looks up an english word in the dictionary.',
    args: [{ name: 'word', type: 'word', required: true, description: 'the word' }], example: 'define serendipity',
    async run(ctx, a) {
      const data = await getJSON(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(a.word)}`, `couldn't find **${a.word}** in the dictionary`);
      const entry = data[0];
      const lines = [];
      for (const m of entry.meanings.slice(0, 3)) {
        lines.push(`**${m.partOfSpeech}**`);
        m.definitions.slice(0, 2).forEach((d, i) => lines.push(`\`${i + 1}\` ${d.definition}${d.example ? `\n-# "${d.example}"` : ''}`));
      }
      await ctx.reply({ embeds: [withAuthor(embed(lines.join('\n').slice(0, 3500), `${entry.word}${entry.phonetic ? `  ${entry.phonetic}` : ''}`), ctx.user)] });
    },
  },
  {
    name: 'weather', aliases: ['w'], category: 'utility',
    short: 'check the weather somewhere',
    info: 'shows the weather right now in a city.',
    args: [{ name: 'place', type: 'text', required: true, description: 'a city' }], example: 'weather london',
    async run(ctx, a) {
      const data = await getJSON(`https://wttr.in/${encodeURIComponent(a.place)}?format=j1`, `couldn't get the weather for **${a.place}**`);
      const now = data.current_condition?.[0];
      const area = data.nearest_area?.[0];
      if (!now) throw new ArgError(`couldn't get the weather for **${a.place}**`);
      const where = area ? `${area.areaName[0].value}, ${area.country[0].value}` : a.place;
      await ctx.reply({ embeds: [withAuthor(embed([
        `**${now.weatherDesc[0].value}**`,
        `**Temperature:** ${now.temp_C}°C / ${now.temp_F}°F (feels like ${now.FeelsLikeC}°C)`,
        `**Humidity:** ${now.humidity}%`,
        `**Wind:** ${now.windspeedKmph} km/h ${now.winddir16Point}`,
      ].join('\n'), where), ctx.user)] });
    },
  },
];

module.exports.calculate = calculate;
