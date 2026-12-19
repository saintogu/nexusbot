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
  clearWarnings(guildId, userId) {
    const data = read();
    const n = (data[key(guildId, userId)] || []).length;
    delete data[key(guildId, userId)];
    write(data);
    return n;
  },
};
