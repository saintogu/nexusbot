// Image generation with Google's "Nano Banana" (Gemini image model).
// Key: GEMINI_API_KEY in .env, or AI_API_KEY when ai.provider is "gemini". Groq can't make images.
// Change the model in config.json -> ai.imageModel (e.g. "gemini-3-pro-image-preview" for Nano Banana Pro).
const { config } = require('./config');

const DEFAULT_MODEL = 'gemini-2.5-flash-image';
const MAX_INPUT_BYTES = 7 * 1024 * 1024;

let imagesToday = 0;
let day = new Date().toDateString();

class ImageError extends Error {}

/** "use nanobanana to make a cat in space" -> true */
const wantsNanoBanana = (text) => /nano[\s_-]*banana/i.test(text);

/** Strip the bot ping and the "use nano banana" words, keep the actual prompt. */
function cleanPrompt(text, botId) {
  return String(text)
    .replace(new RegExp(`<@!?${botId}>`, 'g'), '')
    .replace(/\b(use|using|with|via|ask|on|through)?\s*(the\s+)?nano[\s_-]*banana(\s+pro)?\b\s*(to|and|,|:)?/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Downloads image attachments so Nano Banana can edit / use them. */
async function loadImages(urls) {
  const out = [];
  for (const url of urls.slice(0, 3)) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!res?.ok) continue;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_INPUT_BYTES) continue;
    out.push({ mimeType: res.headers.get('content-type')?.split(';')[0] || 'image/png', data: buf.toString('base64') });
  }
  return out;
}

/**
 * @param {string} prompt what to draw (or how to change the given pictures)
 * @param {string[]} imageUrls optional pictures to edit / use as reference
 * @returns {Promise<{ buffer: Buffer, ext: string, text: string }>}
 */
async function generateImage(prompt, imageUrls = []) {
  // GEMINI_API_KEY if set (so the chat AI can use groq etc.), otherwise AI_API_KEY when that is a gemini key
  const key = process.env.GEMINI_API_KEY || ((config.ai.provider || 'gemini') === 'gemini' ? process.env.AI_API_KEY : null);
  if (!key) throw new ImageError('nano banana needs a gemini key. put one in .env as GEMINI_API_KEY');
  const today = new Date().toDateString();
  if (today !== day) { day = today; imagesToday = 0; }
  if (imagesToday >= (config.ai.maxDailyImages ?? 50)) throw new ImageError("that's the image limit for today, try again tomorrow");
  imagesToday++;

  const model = config.ai.imageModel || DEFAULT_MODEL;
  const parts = [{ text: prompt }];
  for (const img of await loadImages(imageUrls)) parts.push({ inlineData: img });

  let res;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (err) {
    console.error('[image] request failed:', err.message);
    throw new ImageError('nano banana took too long, try again');
  }

  if (!res.ok) {
    const body = (await res.text()).slice(0, 400);
    console.error('[image] API error', res.status, body);
    if (res.status === 429) {
      throw new ImageError(/limit:\s*0|free_tier/i.test(body)
        ? "your gemini key's free plan can't make images. turn on billing for it in google ai studio to use nano banana"
        : 'nano banana is busy (rate limit), try again in a minute');
    }
    if (res.status === 400 && /safety|blocked/i.test(body)) throw new ImageError("google blocked that prompt, try something else");
    if (res.status === 404) throw new ImageError(`the image model "${model}" wasn't found. change ai.imageModel in config.json`);
    if (res.status === 401 || res.status === 403) throw new ImageError('google rejected the AI key');
    throw new ImageError("nano banana couldn't make that one, try again");
  }

  const data = await res.json();
  const outParts = data.candidates?.[0]?.content?.parts || [];
  const image = outParts.find((p) => p.inlineData?.data || p.inline_data?.data);
  const text = outParts.filter((p) => p.text).map((p) => p.text).join('\n').trim();
  if (!image) {
    const why = data.candidates?.[0]?.finishReason || data.promptFeedback?.blockReason;
    console.warn('[image] no image returned', why || '', text.slice(0, 200));
    throw new ImageError(why && /SAFETY|PROHIBITED|BLOCK/i.test(why) ? 'google blocked that prompt, try something else'
      : "nano banana didn't send a picture back, try wording it differently");
  }
  const inline = image.inlineData || image.inline_data;
  const mime = inline.mimeType || inline.mime_type || 'image/png';
  return { buffer: Buffer.from(inline.data, 'base64'), ext: mime.includes('jpeg') ? 'jpg' : 'png', text };
}

/** The finished picture as a V2 message: the image, plus a small line with the prompt. */
function imagePayload(result, prompt, user) {
  const { MessageFlags, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, TextDisplayBuilder } = require('discord.js');
  const file = `nanobanana.${result.ext}`;
  const box = new ContainerBuilder()
    .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${file}`)))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${user ? `${user} · ` : ''}${prompt.slice(0, 300).replace(/\n/g, ' ')}`));
  return { components: [box], files: [{ attachment: result.buffer, name: file }], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

module.exports = { generateImage, imagePayload, wantsNanoBanana, cleanPrompt, ImageError };
