// What the AI knows: knowledge.md (from GitHub) plus facts staff add with ,knowledge add.
// Added facts live in data/knowledge.json, so the auto-updater never wipes them.
const { db } = require('./db');
const { loadKnowledge } = require('./config');

const store = db('knowledge');
const MAX = 200;

const list = () => store.get('entries', []);

function add(text, user) {
  const entries = list();
  if (entries.length >= MAX) throw new Error(`there are already ${MAX} added facts, remove some first`);
  store.set('entries', [...entries, { text: text.trim().slice(0, 1000), by: user.id, at: Date.now() }]);
  return entries.length + 1;
}

/** Removes fact number n (1-based). Returns the removed entry or null. */
function remove(n) {
  const entries = list();
  if (!Number.isInteger(n) || n < 1 || n > entries.length) return null;
  const [gone] = entries.splice(n - 1, 1);
  store.set('entries', entries);
  return gone;
}

function clear() {
  const n = list().length;
  store.set('entries', []);
  return n;
}

/** Everything the AI gets as its knowledge base. */
function all() {
  const base = loadKnowledge();
  const extra = list();
  if (!extra.length) return base;
  return `${base}\n\n## More facts (added by staff, these are up to date)\n${extra.map((e) => `- ${e.text}`).join('\n')}`;
}

module.exports = { list, add, remove, clear, all };
