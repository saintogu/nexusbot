// Small JSON "databases" in data/<name>.json. Kept in memory, written to disk shortly after a change.
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./config');

const DIR = path.join(ROOT, 'data');
const open = {};

function db(name) {
  if (open[name]) return open[name];
  const file = path.join(DIR, `${name}.json`);
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* new file */ }
  let timer = null;
  const flush = () => {
    timer = null;
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
  };
  const save = () => { if (!timer) timer = setTimeout(flush, 500); };
  process.on('exit', () => { if (timer) flush(); });

  const api = {
    get: (key, fallback) => (key in data ? data[key] : fallback),
    set: (key, value) => { data[key] = value; save(); return value; },
    delete: (key) => { delete data[key]; save(); },
    /** Change one entry: fn gets the current value (or fallback) and returns the new one. */
    update: (key, fn, fallback) => api.set(key, fn(key in data ? data[key] : fallback)),
    entries: () => Object.entries(data),
    flush,
  };
  open[name] = api;
  return api;
}

module.exports = { db };
