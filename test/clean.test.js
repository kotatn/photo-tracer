'use strict';
// Cleans every format we claim to support. PHOTO_TRACER_REAL may point to a folder of real camera files.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readMetadata, cleanCopy, CLEANABLE } = require('../src/engine/exiftool');
const { analyzeFile } = require('../src/engine/analyze');
const root = path.join(__dirname, '..');
const exe = path.join(root, 'et', 'exiftool.exe');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-tracer-clean-'));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const et = (args) => execFileSync(exe, ['-config', '', '-@', '-'], { input: ['-charset', 'filename=utf8', ...args].join('\n') + '\n', stdio: ['pipe', 'pipe', 'pipe'] }).toString();
const hashes = (files) => JSON.parse(et(['-json', '-api', 'requestall=3', '-ImageDataHash', '-Orientation', '-n', ...files]));
const ok = (f) => CLEANABLE.includes(path.extname(f).slice(1).toLowerCase());

const real = process.env.PHOTO_TRACER_REAL;
const sources = [path.join(root, 'samples'), ...(real ? [real] : [])].flatMap((d) => fs.readdirSync(d).filter(ok).map((f) => path.join(d, f)));
// Give the bare HEIC, AVIF, WEBP and PNG samples something personal to lose
for (const f of real ? fs.readdirSync(real).filter((n) => /\.(heic|avif|webp|png)$/i.test(n)) : []) {
  const to = path.join(tmp, `tagged-${f}`);
  fs.copyFileSync(path.join(real, f), to);
  try {
    et(['-overwrite_original', '-m', '-Make=Apple', '-Model=iPhone 15', '-Artist=Someone', '-Orientation#=6', '-GPSLatitude=37.9', '-GPSLatitudeRef=N', '-GPSLongitude=23.7', '-GPSLongitudeRef=E', '-XMP-dc:Creator=Someone', to]);
    sources.push(to);
  } catch (e) { console.log('could not tag', f, String(e.stderr).trim()); }
}

test(`clean copies of ${sources.length} files`, async () => {
  const before = sources.map(sha);
  const made = [];
  const refused = [];
  // Four at a time
  const queue = sources.map((s, i) => [s, path.join(tmp, `clean-${i}${path.extname(s)}`)]);
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let job; (job = queue.shift());) {
      try { await cleanCopy(exe, ...job); made.push(job); } catch (e) { refused.push(`${path.basename(job[0])}: ${e.message}`); assert.ok(!fs.existsSync(job[1]), 'no half-written file'); }
    }
  }));
  console.log(`cleaned ${made.length}, refused ${refused.length}`, refused);
  assert.deepEqual(sources.map(sha), before, 'an original changed');
  const rows = await readMetadata(exe, made.map((m) => m[1]));
  const dirty = rows.map((r) => analyzeFile(r, r.SourceFile)).filter((a) => a.gps || a.hidden || a.groups.some((g) => g.id !== 'gFile'))
    .map((a) => `${path.basename(made.find((m) => path.basename(m[1]) === path.basename(a.id))[0])}: ${JSON.stringify(a.groups.filter((g) => g.id !== 'gFile'))} hidden=${a.hidden}`);
  assert.deepEqual(dirty, []);
  const a = hashes(made.map((m) => m[0]));
  const b = hashes(made.map((m) => m[1]));
  const noHash = made.filter((m, i) => !a[i].ImageDataHash).map((m) => path.basename(m[0]));
  console.log(`picture data compared in ${made.length - noHash.length}, not supported for:`, noHash);
  const changed = made.filter((m, i) => a[i].ImageDataHash !== b[i].ImageDataHash).map((m) => path.basename(m[0]));
  assert.deepEqual(changed, [], 'picture data changed');
  const turned = made.filter((m, i) => (a[i].Orientation || 1) !== (b[i].Orientation || 1)).map((m, i) => path.basename(m[0]));
  assert.deepEqual(turned, [], 'rotation lost');
});
test('never writes over the original', async () => {
  await assert.rejects(cleanCopy(exe, sources[0], sources[0]));
});
