// Fun: 8ball, dice, rps, ship, jokes, text toys, trivia.
const { ButtonBuilder, ButtonStyle, ActionRowBuilder, ComponentType } = require('discord.js');
const { embed, tagged, v2, icon } = require('../ui');
const { ArgError, UsageError } = require('../args');
const { pick, rand, getJSON } = require('../cmdutil');

const BALL = [
  'yes', 'no', 'maybe', 'definitely', 'not a chance', 'ask again later', 'i would not count on it',
  'probably', 'without a doubt', "doesn't look good", 'yeah for sure', "i'd say no", "can't tell right now", 'most likely',
];
const JOKES = [
  "i told my wife she was drawing her eyebrows too high. she looked surprised.",
  "why don't skeletons fight each other? they don't have the guts.",
  "i'm reading a book about anti-gravity. it's impossible to put down.",
  "why did the scarecrow win an award? he was outstanding in his field.",
  "i would tell you a udp joke, but you might not get it.",
  "there are 10 kinds of people: those who understand binary and those who don't.",
  "why do programmers prefer dark mode? because light attracts bugs.",
  "i used to play piano by ear, now i use my hands.",
  "what do you call a fake noodle? an impasta.",
  "why did the 3d model go to therapy? too many unresolved faces.",
  "my game has no bugs. it has surprise features.",
  "what's a computer's favorite snack? microchips.",
  "why was the math book sad? it had too many problems.",
  "i asked the gym instructor if he could teach me to do the splits. he said how flexible are you? i said i can't make tuesdays.",
  "parallel lines have so much in common. it's a shame they'll never meet.",
  "what do you call a bear with no teeth? a gummy bear.",
  "how does a penguin build its house? igloos it together.",
  "i only know 25 letters of the alphabet. i don't know y.",
  "why can't you trust atoms? they make up everything.",
  "a sql query walks into a bar, walks up to two tables and asks: can i join you?",
];
const WYR = [
  'be able to fly or be invisible?', 'always be 10 minutes late or 20 minutes early?', 'have no internet or no music?',
  'only play one game forever or never replay a game?', 'live in a city or the countryside?', 'be the best player on a bad team or the worst on a great team?',
  'have unlimited robux or unlimited pizza?', 'never use your phone again or never use a computer again?', 'talk to animals or speak every language?',
  'build games or play games for a living?', 'fight one horse sized duck or 100 duck sized horses?', 'have a pause button or a rewind button for life?',
];
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&eacute;/g, 'é');
const text = { name: 'text', type: 'text', required: true, description: 'the text' };

module.exports = [
  {
    name: '8ball', aliases: ['8b', 'eightball'], category: 'fun',
    short: 'ask the magic 8 ball',
    info: 'ask a yes or no question and the 8 ball answers.',
    args: [{ name: 'question', type: 'text', required: true, description: 'a yes or no question' }], example: '8ball will my game blow up?',
    async run(ctx) { await ctx.reply({ embeds: [tagged(ctx.user, pick(BALL))] }); },
  },
  {
    name: 'coinflip', aliases: ['cf', 'coin'], category: 'fun',
    short: 'flip a coin',
    info: 'flips a coin. heads or tails.',
    args: [], example: 'coinflip',
    async run(ctx) { await ctx.reply({ embeds: [tagged(ctx.user, `it landed on **${pick(['heads', 'tails'])}**`)] }); },
  },
  {
    name: 'roll', aliases: ['dice'], category: 'fun',
    short: 'roll some dice',
    info: 'rolls dice. give a number for the sides (like 20) or dice notation like 2d6. default is one 6 sided die.',
    args: [{ name: 'dice', type: 'word', description: 'like 20 or 2d6' }], example: 'roll 2d6',
    async run(ctx, a) {
      const m = /^(\d{0,2})d(\d{1,4})$|^(\d{1,4})$/i.exec(a.dice || '6');
      if (!m) throw new UsageError('dice');
      const count = Math.min(Number(m[1] || 1), 20);
      const sides = Number(m[2] || m[3]);
      if (sides < 2) throw new ArgError('a die needs at least 2 sides');
      const rolls = Array.from({ length: count }, () => rand(1, sides));
      const total = rolls.reduce((x, y) => x + y, 0);
      await ctx.reply({ embeds: [tagged(ctx.user, count > 1 ? `rolled **${total}** (${rolls.join(', ')})` : `rolled **${total}**`)] });
    },
  },
  {
    name: 'rps', aliases: ['rockpaperscissors'], category: 'fun',
    short: 'play rock paper scissors',
    info: 'play rock paper scissors against me.',
    args: [{ name: 'choice', type: 'word', required: true, description: 'rock, paper or scissors' }], example: 'rps rock',
    async run(ctx, a) {
      const opts = ['rock', 'paper', 'scissors'];
      const you = opts.find((o) => o.startsWith(a.choice.toLowerCase()[0]));
      if (!you) throw new UsageError('choice');
      const me = pick(opts);
      const beats = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
      const result = you === me ? "it's a tie" : beats[you] === me ? 'you win' : 'i win';
      await ctx.reply({ embeds: [tagged(ctx.user, `you picked **${you}**, i picked **${me}**. ${result}`)] });
    },
  },
  {
    name: 'rate', category: 'fun',
    short: 'rate anything out of 10',
    info: 'gives anything a rating out of 10. the same thing always gets the same score.',
    args: [{ name: 'thing', type: 'text', required: true, description: 'what to rate' }], example: 'rate my new model',
    async run(ctx, a) {
      const n = [...a.thing.toLowerCase()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 11;
      await ctx.reply({ embeds: [tagged(ctx.user, `i'd give **${a.thing}** a **${n}/10**`)], allowedMentions: { parse: [] } });
    },
  },
  {
    name: 'ship', category: 'fun',
    short: 'see how well two people match',
    info: 'shows how well two people go together. leave out the second person to ship them with you.',
    args: [{ name: 'user', type: 'user', required: true, description: 'first person' }, { name: 'other', type: 'user', description: 'second person (default: you)' }],
    example: 'ship @tom @amy',
    async run(ctx, a) {
      const x = a.user.user;
      const y = a.other?.user || ctx.user;
      const ids = [x.id, y.id].sort().join('');
      const pct = Number(BigInt(ids) % 101n);
      const bar = '\u2588'.repeat(Math.round(pct / 10)) + '\u2591'.repeat(10 - Math.round(pct / 10));
      const name = x.username.slice(0, Math.ceil(x.username.length / 2)) + y.username.slice(Math.floor(y.username.length / 2));
      await ctx.reply({ embeds: [embed(`**${x.username}** + **${y.username}** = **${name}**\n\`${bar}\` **${pct}%**`)] });
    },
  },
  {
    name: 'choose', aliases: ['pick'], category: 'fun',
    short: 'let me pick for you',
    info: 'picks one of the options you give. split them with commas.',
    args: [{ name: 'options', type: 'text', required: true, description: 'a, b, c' }], example: 'choose pizza, burger, tacos',
    async run(ctx, a) {
      const opts = a.options.split(/,|\|/).map((s) => s.trim()).filter(Boolean);
      if (opts.length < 2) throw new ArgError('give me at least 2 options split with commas');
      await ctx.reply({ embeds: [tagged(ctx.user, `i pick **${pick(opts)}**`)], allowedMentions: { parse: [] } });
    },
  },
  {
    name: 'joke', category: 'fun',
    short: 'hear a bad joke',
    info: 'tells you a joke. no promises they are funny.',
    args: [], example: 'joke',
    async run(ctx) { await ctx.reply({ embeds: [embed(pick(JOKES))] }); },
  },
  {
    name: 'wyr', aliases: ['wouldyourather'], category: 'fun',
    short: 'would you rather',
    info: 'asks a would you rather question.',
    args: [], example: 'wyr',
    async run(ctx) { await ctx.reply({ embeds: [embed(`would you rather ${pick(WYR)}`)] }); },
  },
  {
    name: 'reverse', category: 'fun',
    short: 'flip text backwards',
    info: 'writes your text backwards.',
    args: [text], example: 'reverse hello there',
    async run(ctx, a) { await ctx.reply({ embeds: [embed([...a.text].reverse().join(''))], allowedMentions: { parse: [] } }); },
  },
  {
    name: 'mock', aliases: ['spongebob'], category: 'fun',
    short: 'wRiTe LiKe ThIs',
    info: 'turns your text into mocking spongebob case.',
    args: [text], example: 'mock i am very smart',
    async run(ctx, a) {
      let up = false;
      const out = [...a.text.toLowerCase()].map((c) => (/[a-z]/.test(c) ? ((up = !up) ? c : c.toUpperCase()) : c)).join('');
      await ctx.reply({ embeds: [embed(out)], allowedMentions: { parse: [] } });
    },
  },
  {
    name: 'clap', category: 'fun',
    short: 'add claps between words',
    info: 'puts a clap between every word.',
    args: [text], example: 'clap this is important',
    async run(ctx, a) { await ctx.reply({ embeds: [embed(a.text.split(/\s+/).join(' \ud83d\udc4f '))], allowedMentions: { parse: [] } }); },
  },
  {
    name: 'emojify', category: 'fun',
    short: 'write in emoji letters',
    info: 'turns letters and numbers into big emoji letters.',
    args: [text], example: 'emojify nexus',
    async run(ctx, a) {
      const nums = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
      const out = [...a.text.toLowerCase().slice(0, 80)].map((c) => {
        if (/[a-z]/.test(c)) return `:regional_indicator_${c}:`;
        if (/\d/.test(c)) return `:${nums[c]}:`;
        return c === ' ' ? '   ' : c;
      }).join(' ');
      await ctx.reply({ embeds: [embed(out.slice(0, 3500))], allowedMentions: { parse: [] } });
    },
  },
  {
    name: 'trivia', aliases: ['quiz'], category: 'fun',
    short: 'answer a trivia question',
    info: 'asks a multiple choice trivia question. you get 20 seconds to press the right answer.',
    args: [], example: 'trivia',
    async run(ctx) {
      const data = await getJSON('https://opentdb.com/api.php?amount=1&type=multiple', "couldn't get a question right now, try again in a bit");
      const q = data.results?.[0];
      if (!q) throw new ArgError("couldn't get a question right now, try again in a bit");
      const answers = [...q.incorrect_answers, q.correct_answer].map(decode).sort(() => Math.random() - 0.5);
      const right = decode(q.correct_answer);
      const row = new ActionRowBuilder().addComponents(answers.map((ans, i) =>
        new ButtonBuilder().setCustomId(`trivia:${i}`).setLabel(ans.slice(0, 80)).setStyle(ButtonStyle.Secondary)));
      const head = `**${decode(q.question)}**\n-# ${decode(q.category).toLowerCase()} · ${q.difficulty}`;
      const msg = await ctx.reply({ embeds: [embed(head)], components: [row] });
      const click = await msg.awaitMessageComponent({ componentType: ComponentType.Button, filter: (i) => i.user.id === ctx.user.id, time: 20_000 }).catch(() => null);
      const done = new ActionRowBuilder().addComponents(answers.map((ans, i) =>
        new ButtonBuilder().setCustomId(`trivia:${i}`).setLabel(ans.slice(0, 80)).setDisabled(true)
          .setStyle(ans === right ? ButtonStyle.Success : click && Number(click.customId.split(':')[1]) === i ? ButtonStyle.Danger : ButtonStyle.Secondary)));
      if (!click) return msg.edit(v2({ embeds: [embed(`${head}\n\n${icon('warn')} time's up, it was **${right}**`)], components: [done] })).catch(() => {});
      const correct = answers[Number(click.customId.split(':')[1])] === right;
      await click.update(v2({ embeds: [embed(`${head}\n\n${correct ? `${icon('approve')} correct` : `${icon('deny')} wrong, it was **${right}**`}`)], components: [done] }));
    },
  },
];
