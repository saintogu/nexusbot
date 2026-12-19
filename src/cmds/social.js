// Social: hugs and pats with gifs, marriage, rep, profiles.
const { ButtonBuilder, ButtonStyle, ActionRowBuilder, ComponentType } = require('discord.js');
const { embed, withAuthor, v2 } = require('../ui');
const { ArgError } = require('../args');
const { db } = require('../db');
const { ts, fmt } = require('../cmdutil');

const social = db('social'); // "guildId:userId" -> { partnerId, marriedAt, rep, lastRep, bio }
const key = (ctx, id) => `${ctx.guild.id}:${id}`;
const getP = (ctx, id) => social.get(key(ctx, id), { rep: 0 });
const setP = (ctx, id, patch) => social.set(key(ctx, id), { ...getP(ctx, id), ...patch });

/** A gif from nekos.best, or null if the site can't be reached. */
async function gif(kind) {
  try {
    const res = await fetch(`https://nekos.best/api/v2/${kind}`, { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'nexusbot' } });
    if (!res.ok) return null;
    return (await res.json()).results?.[0]?.url || null;
  } catch {
    return null;
  }
}

/** ,hug @tom -> "**you** hugs **tom**" with a gif. `solo` actions don't need anyone. */
function action(name, kind, verb, { solo = false, aliases = [] } = {}) {
  return {
    name, aliases, category: 'social',
    short: solo ? `${verb}` : `${verb} someone`,
    info: solo ? `posts a gif of you ${verb.replace(/s$/, 'ing')}.` : `${verb} someone, with a gif.`,
    args: [{ name: 'user', type: 'user', required: !solo, description: 'who' }],
    example: solo ? name : `${name} @tom`,
    async run(ctx, a) {
      const them = a.user?.user;
      if (them && them.id === ctx.user.id) throw new ArgError(`you can't ${name} yourself, find a friend`);
      const text = them ? `**${ctx.user.username}** ${verb} **${them.username}**` : `**${ctx.user.username}** ${verb}`;
      const url = await gif(kind);
      const box = embed(text);
      if (url) box.setImage(url);
      await ctx.reply({ embeds: [box] });
    },
  };
}

module.exports = [
  action('hug', 'hug', 'hugs'),
  action('pat', 'pat', 'pats', { aliases: ['headpat'] }),
  action('cuddle', 'cuddle', 'cuddles'),
  action('kiss', 'kiss', 'kisses'),
  action('poke', 'poke', 'pokes'),
  action('slap', 'slap', 'slaps'),
  action('tickle', 'tickle', 'tickles'),
  action('highfive', 'highfive', 'high fives', { aliases: ['hi5'] }),
  action('handhold', 'handhold', 'holds hands with'),
  action('feed', 'feed', 'feeds'),
  action('bite', 'bite', 'bites'),
  action('wave', 'wave', 'waves at'),
  action('dance', 'dance', 'dances', { solo: true }),
  action('cry', 'cry', 'cries', { solo: true }),
  action('laugh', 'laugh', 'laughs', { solo: true }),
  action('blush', 'blush', 'blushes', { solo: true }),
  {
    name: 'marry', aliases: ['propose'], category: 'social',
    short: 'ask someone to marry you',
    info: 'asks someone to marry you. they get a minute to say yes or no.',
    args: [{ name: 'user', type: 'user', required: true, description: 'who' }], example: 'marry @tom',
    async run(ctx, a) {
      const them = a.user.user;
      if (them.id === ctx.user.id) throw new ArgError("you can't marry yourself");
      if (them.bot) throw new ArgError("bots can't get married");
      if (getP(ctx, ctx.user.id).partnerId) throw new ArgError("you're already married, divorce first");
      if (getP(ctx, them.id).partnerId) throw new ArgError(`${them.username} is already married`);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('marry:yes').setLabel('Yes').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('marry:no').setLabel('No').setStyle(ButtonStyle.Secondary),
      );
      const msg = await ctx.reply({ embeds: [embed(`${them}, **${ctx.user.username}** wants to marry you. do you say yes?`)], components: [row], allowedMentions: { users: [them.id] } });
      const click = await msg.awaitMessageComponent({ componentType: ComponentType.Button, filter: (i) => i.user.id === them.id, time: 60_000 }).catch(() => null);
      if (!click) return msg.edit(v2({ embeds: [embed(`**${them.username}** didn't answer in time`)] })).catch(() => {});
      if (click.customId === 'marry:no') return click.update(v2({ embeds: [embed(`**${them.username}** said no. ouch`)] }));
      const now = Date.now();
      setP(ctx, ctx.user.id, { partnerId: them.id, marriedAt: now });
      setP(ctx, them.id, { partnerId: ctx.user.id, marriedAt: now });
      await click.update(v2({ embeds: [embed(`**${ctx.user.username}** and **${them.username}** are now married`)] }));
    },
  },
  {
    name: 'divorce', category: 'social',
    short: 'end your marriage',
    info: 'divorces whoever you are married to.',
    args: [], example: 'divorce',
    async run(ctx) {
      const me = getP(ctx, ctx.user.id);
      if (!me.partnerId) throw new ArgError("you're not married");
      setP(ctx, me.partnerId, { partnerId: null, marriedAt: null });
      setP(ctx, ctx.user.id, { partnerId: null, marriedAt: null });
      await ctx.ok(`you divorced <@${me.partnerId}>`);
    },
  },
  {
    name: 'partner', aliases: ['spouse'], category: 'social',
    short: 'see who someone is married to',
    info: 'shows who someone is married to and since when.',
    args: [{ name: 'user', type: 'user', description: 'who (default: you)' }], example: 'partner @tom',
    async run(ctx, a) {
      const u = a.user?.user || ctx.user;
      const p = getP(ctx, u.id);
      if (!p.partnerId) return ctx.warn(`${u.id === ctx.user.id ? "you're" : `**${u.username}** is`} not married`);
      await ctx.ok(`**${u.username}** is married to <@${p.partnerId}> since ${ts(p.marriedAt, 'D')}`);
    },
  },
  {
    name: 'rep', aliases: ['reputation', '+rep'], category: 'social',
    short: 'give someone a rep point',
    info: 'gives someone a reputation point to say thanks. you can give one every 12 hours.',
    args: [{ name: 'user', type: 'user', required: true, description: 'who' }], example: 'rep @tom',
    async run(ctx, a) {
      const them = a.user.user;
      if (them.id === ctx.user.id) throw new ArgError("you can't rep yourself");
      if (them.bot) throw new ArgError("bots don't need rep");
      const me = getP(ctx, ctx.user.id);
      const next = (me.lastRep || 0) + 12 * 36e5;
      if (Date.now() < next) throw new ArgError(`you can give rep again ${ts(next)}`);
      setP(ctx, ctx.user.id, { lastRep: Date.now() });
      const total = setP(ctx, them.id, { rep: (getP(ctx, them.id).rep || 0) + 1 }).rep;
      await ctx.ok(`gave **${them.username}** a rep point, they have **${total}** now`);
    },
  },
  {
    name: 'bio', category: 'social',
    short: 'set the bio on your profile',
    info: 'sets a short bio that shows on your profile. use `bio clear` to remove it.',
    args: [{ name: 'text', type: 'text', required: true, description: 'your bio, or "clear"' }], example: 'bio i make games',
    async run(ctx, a) {
      const bio = a.text.toLowerCase() === 'clear' ? null : a.text.slice(0, 200);
      setP(ctx, ctx.user.id, { bio });
      await ctx.ok(bio ? 'updated your bio' : 'cleared your bio');
    },
  },
  {
    name: 'profile', aliases: ['pr'], category: 'social',
    short: "see someone's profile",
    info: 'shows someone’s bio, rep, partner and coins.',
    args: [{ name: 'user', type: 'user', description: 'who (default: you)' }], example: 'profile @tom',
    async run(ctx, a) {
      const u = a.user?.user || ctx.user;
      const p = getP(ctx, u.id);
      const money = db('economy').get(key(ctx, u.id), { wallet: 0, bank: 0 });
      const box = withAuthor(embed([
        p.bio ? `${p.bio}\n` : null,
        `**Rep:** ${p.rep || 0}`,
        `**Married to:** ${p.partnerId ? `<@${p.partnerId}>` : 'nobody'}`,
        `**Coins:** ${fmt((money.wallet || 0) + (money.bank || 0))}`,
      ].filter(Boolean).join('\n'), `${u.username}'s profile`), ctx.user).setThumbnail(u.displayAvatarURL({ size: 256 }));
      await ctx.reply({ embeds: [box], allowedMentions: { parse: [] } });
    },
  },
];

