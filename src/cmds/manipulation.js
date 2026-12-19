// Manipulation: image effects on an avatar or an uploaded picture. Uses jimp (plain JavaScript, works on phones).
const { Jimp } = require('jimp');
const { embed } = require('../ui');
const { ArgError } = require('../args');

const MAX = 512;

/** The image to work on: an upload, the message you replied to, someone's avatar, or yours. */
async function sourceOf(ctx, a) {
  if (a.user) return a.user.user.displayAvatarURL({ extension: 'png', size: MAX });
  const msg = ctx.message;
  const pic = (m) => m?.attachments.find((x) => x.contentType?.startsWith('image/'))?.url;
  if (pic(msg)) return pic(msg);
  if (msg?.reference) {
    const replied = await msg.fetchReference().catch(() => null);
    if (pic(replied)) return pic(replied);
  }
  return ctx.user.displayAvatarURL({ extension: 'png', size: MAX });
}

async function load(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(String(res.status));
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 8 * 1024 * 1024) throw new ArgError('that image is too big, keep it under 8 MB');
    const img = await Jimp.read(buf);
    if (img.width > MAX || img.height > MAX) img.scaleToFit({ w: MAX, h: MAX });
    return img;
  } catch (err) {
    if (err instanceof ArgError) throw err;
    throw new ArgError("couldn't open that image");
  }
}

/** One effect command. `apply(img, a)` changes the image; jpeg = save as a crunchy jpeg. */
function effect(name, aliases, short, apply, { extra, jpeg } = {}) {
  return {
    name, aliases, category: 'manipulation',
    short,
    info: `${short}. works on someone's avatar, a picture you upload with the command, or the message you reply to. no picture = your avatar.`,
    args: [{ name: 'user', type: 'user', description: "whose avatar (default: yours or the picture you send)" }, ...(extra ? [extra] : [])],
    example: `${name} @tom`,
    async run(ctx, a) {
      if (!ctx.isSlash) ctx.channel.sendTyping().catch(() => {});
      const img = await load(await sourceOf(ctx, a));
      apply(img, a);
      const ext = jpeg ? 'jpg' : 'png';
      const buf = await img.getBuffer(jpeg ? 'image/jpeg' : 'image/png', jpeg ? { quality: 8 } : undefined);
      const file = `${name}.${ext}`;
      await ctx.reply({ embeds: [embed(null).setImage(`attachment://${file}`)], files: [{ attachment: buf, name: file }] });
    },
  };
}

const amount = (name, description) => ({ name, type: 'integer', min: 1, max: 100, description });

module.exports = [
  effect('invert', ['negative'], 'flip the colors of a picture', (img) => img.invert()),
  effect('grayscale', ['greyscale', 'bw'], 'make a picture black and white', (img) => img.greyscale()),
  effect('sepia', ['old'], 'give a picture an old photo look', (img) => img.sepia()),
  effect('blur', [], 'blur a picture', (img, a) => img.blur(Math.max(1, Math.round((a.amount || 20) / 5))), { extra: amount('amount', 'how much, 1-100 (default 20)') }),
  effect('pixelate', ['pixel'], 'make a picture blocky', (img, a) => img.pixelate(Math.max(2, Math.round((a.amount || 30) / 3))), { extra: amount('amount', 'how much, 1-100 (default 30)') }),
  effect('flip', [], 'flip a picture upside down', (img) => img.flip({ horizontal: false, vertical: true })),
  effect('mirror', [], 'mirror a picture left to right', (img) => img.flip({ horizontal: true, vertical: false })),
  effect('rotate', [], 'turn a picture', (img, a) => img.rotate(a.degrees ?? 90), { extra: { name: 'degrees', type: 'integer', min: -360, max: 360, description: 'how far (default 90)' } }),
  effect('circle', ['round'], 'cut a picture into a circle', (img) => img.circle()),
  effect('posterize', ['poster'], 'cut a picture down to a few colors', (img) => img.posterize(4)),
  effect('brighten', ['bright'], 'make a picture brighter', (img, a) => img.brightness(1 + (a.amount || 40) / 100), { extra: amount('amount', 'how much, 1-100 (default 40)') }),
  effect('contrast', [], 'crank up the contrast', (img) => img.contrast(0.6)),
  effect('deepfry', ['fry'], 'deep fry a picture', (img) => img.contrast(0.9).posterize(6).brightness(1.2), { jpeg: true }),
];
