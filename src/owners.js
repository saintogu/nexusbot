// The bot's owner(s): whoever owns the app in the Developer Portal (or its team), plus config.json "botOwners" (user ids).
// They can use every command anywhere, like the server owner, without needing any permission.
const { config } = require('./config');

const ids = new Set((config.botOwners || []).map(String));

/** Called once on startup: reads the app owner from Discord. */
async function load(client) {
  try {
    const app = await client.application.fetch();
    const owner = app.owner;
    if (owner?.members) for (const id of owner.members.keys()) ids.add(id); // a team
    else if (owner?.id) ids.add(owner.id);
    console.log(`👑 Bot owner${ids.size === 1 ? '' : 's'}: ${[...ids].join(', ') || 'none found'}`);
  } catch (err) {
    console.error('[owners] could not read the app owner:', err.message);
  }
}

const isBotOwner = (id) => ids.has(String(id));

module.exports = { load, isBotOwner };
