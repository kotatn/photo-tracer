'use strict';
// Puts ExifTool in et/. Downloads the official Windows package, or takes a zip you already have:
//   npm run setup
//   npm run setup -- C:\path\to\exiftool-13.72_64.zip
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const NAME = 'exiftool-13.72_64';
const URL = `https://sourceforge.net/projects/exiftool/files/${NAME}.zip/download`;
const SHA256 = 'fdc7da1f6e26cac7bffbc3caf25dd75edb6d08c00054ea497036de585f2a9b77'; // from https://exiftool.org/checksums.txt
const target = path.resolve(process.env.EXIFTOOL_DIR || path.join(__dirname, '..', 'et'));

(async () => {
  if (process.platform !== 'win32') throw new Error('Photo Tracer runs on Windows only for now.');
  if (fs.existsSync(path.join(target, 'exiftool.exe'))) { console.log('ExifTool is already in', target); return; }
  let zip;
  if (process.argv[2]) zip = fs.readFileSync(process.argv[2]);
  else {
    console.log('Downloading', URL);
    const res = await fetch(URL);
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
    zip = Buffer.from(await res.arrayBuffer());
  }
  const sum = crypto.createHash('sha256').update(zip).digest('hex');
  if (sum !== SHA256) throw new Error(`Checksum does not match, nothing was unpacked.\n  expected ${SHA256}\n  got      ${sum}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'exiftool-'));
  try {
    fs.writeFileSync(path.join(tmp, 'et.zip'), zip);
    execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', 'et.zip'], { cwd: tmp });
    fs.mkdirSync(target, { recursive: true });
    fs.cpSync(path.join(tmp, NAME, 'exiftool_files'), path.join(target, 'exiftool_files'), { recursive: true });
    // The "(-k)" in the original name makes it wait for a key press
    fs.copyFileSync(path.join(tmp, NAME, 'exiftool(-k).exe'), path.join(target, 'exiftool.exe'));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log('ExifTool', execFileSync(path.join(target, 'exiftool.exe'), ['-ver']).toString().trim(), 'is ready in', target);
})().catch((err) => { console.error(err.message); process.exit(1); });
