'use strict';
// Thin wrapper around the bundled ExifTool. Error messages are keys from texts.js where one exists. Originals are only ever read; cleanCopy writes a new file.
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');

const READ_ARGS = [
  '-json', '-long', '-a', '-u', '-G0:1:4',
  '-charset', 'filename=utf8',
  '-api', 'geolocation', '-api', 'largefilesupport=1',
];

function run(exe, args, { timeoutMs = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    // Arguments go through stdin so file names in any alphabet survive the Windows code page.
    const child = spawn(exe, ['-config', '', '-@', '-'], { windowsHide: true, cwd: path.dirname(exe) });
    const out = [];
    const err = [];
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('errSlow'));
    }, timeoutMs);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString('utf8') });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(args.join('\n') + '\n', 'utf8');
  });
}

async function readMetadata(exe, files) {
  const res = await run(exe, [...READ_ARGS, ...files]);
  const text = res.stdout.toString('utf8').trim();
  // Exit code 1 only means "some file had a problem"; the JSON still covers the rest.
  if (!text) throw new Error(res.stderr.trim() || 'errEmpty');
  return JSON.parse(text);
}

const BIG_CITY = ['-json', '-GeolocationCity', '-GeolocationCountryCode', '-charset', 'filename=utf8', '-api', 'geolocation', '-api', 'geolocMinPop=300000', '-api', 'geolocMaxDist=12'];

// path -> { name, code } for photos within 12 km of a city of 300,000 or more
async function readBigCities(exe, files) {
  if (!files.length) return new Map();
  const res = await run(exe, [...BIG_CITY, ...files]);
  const rows = JSON.parse(res.stdout.toString('utf8').trim() || '[]');
  return new Map(rows.filter((r) => r.GeolocationCity).map((r) => [r.SourceFile, { name: String(r.GeolocationCity), code: String(r.GeolocationCountryCode) }]));
}

const CLEANABLE = ['jpg', 'jpeg', 'jpe', 'jfif', 'png', 'webp', 'heic', 'heif', 'hif', 'avif'];

// Writes a copy without metadata. Rotation and the colour profile stay, or the picture would look different.
async function cleanCopy(exe, file, target) {
  if (path.resolve(file).toLowerCase() === path.resolve(target).toLowerCase()) throw new Error('errOverwrite');
  const res = await run(exe, ['-m', '-all=', '--icc_profile:all', '-tagsfromfile', '@', '-orientation', '-charset', 'filename=utf8', '-o', target, file]);
  const made = await fs.stat(target).catch(() => null);
  if (res.code !== 0 || !made) {
    if (made) await fs.unlink(target);
    throw new Error(res.stderr.trim().split('\n')[0] || 'errNotWritten');
  }
}

const EMBEDDED = ['JpgFromRaw', 'PreviewImage', 'OtherImage', 'ThumbnailImage'];

async function readEmbedded(exe, file, tag) {
  if (!EMBEDDED.includes(tag)) throw new Error('Unknown embedded picture');
  const res = await run(exe, ['-b', `-${tag}`, '-charset', 'filename=utf8', file]);
  return res.stdout.length ? res.stdout : null;
}

module.exports = { readMetadata, readBigCities, readEmbedded, cleanCopy, EMBEDDED, CLEANABLE };
