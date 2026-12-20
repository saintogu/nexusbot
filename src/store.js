// Tiny JSON file store for warnings (no database needed).
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./config');

const DIR = path.join(ROOT, 'data');
const FILE = path.join(DIR, 'warnings.json');

function read() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; }
}
function write(data) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

function key(guildId, userId) { return `${guildId}:${userId}`; }

module.exports = {
  addWarning(guildId, userId, modId, reason) {
    const data = read();
    const k = key(guildId, userId);
    data[k] = data[k] || [];
    data[k].push({ modId, reason, at: Date.now() });
    write(data);
    return data[k].length;
  },
  getWarnings(guildId, userId) {
    return read()[key(guildId, userId)] || [];
  },
  /** Remove warning number `n` (1 = oldest). Returns the removed warning, or null. */
  removeWarning(guildId, userId, n) {
    const data = read();
    const k = key(guildId, userId);
    const list = data[k] || [];
    if (n < 1 || n > list.length) return null;
    const [removed] = list.splice(n - 1, 1);
    if (list.length) data[k] = list; else delete data[k];
    write(data);
    return removed;
  },
  /** Every warning in a server newer than `sinceMs`: [{ userId, n, modId, reason, at }]. */
  recentWarnings(guildId, sinceMs) {
    const out = [];
    for (const [k, list] of Object.entries(read())) {
      const [g, userId] = k.split(':');
      if (g !== guildId) continue;
      list.forEach((w, i) => { if (w.at >= sinceMs) out.push({ userId, n: i + 1, ...w }); });
    }
    return out.sort((a, b) => a.at - b.at);
  },
  clearWarnings(guildId, userId) {
    const data = read();
    const n = (data[key(guildId, userId)] || []).length;
    delete data[key(guildId, userId)];
    write(data);
    return n;
  },
};
