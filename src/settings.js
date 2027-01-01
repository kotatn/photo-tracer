'use strict';
// A small JSON file in the user's app data. Anything missing or odd falls back to the defaults.
const fs = require('node:fs');
const path = require('node:path');
const brand = require('../brand.json');

const ALLOWED = { theme: ['dark', 'light', 'system'], accent: Object.keys(brand.accents) };

function sane(input, base) {
  const out = { ...base };
  for (const [key, allowed] of Object.entries(ALLOWED)) if (input && allowed.includes(input[key])) out[key] = input[key];
  return out;
}

function open(dir) {
  const file = path.join(dir, 'settings.json');
  let current = brand.defaults;
  try { current = sane(JSON.parse(fs.readFileSync(file, 'utf8')), current); } catch { /* first run, or an unreadable file */ }
  return {
    get: () => current,
    set(patch) {
      current = sane(patch, current);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(current, null, 2));
      fs.renameSync(`${file}.tmp`, file);
      return current;
    },
  };
}

module.exports = { open };
