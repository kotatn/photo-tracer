'use strict';
const { app, BrowserWindow, ipcMain, dialog, nativeImage, Menu, clipboard, nativeTheme, shell, net } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { readMetadata, readBigCities, readEmbedded, cleanCopy, EMBEDDED, CLEANABLE } = require('./engine/exiftool');
const { compare } = require('./engine/compare');
const { analyzeFile, length } = require('./engine/analyze');
const { readLink } = require('./engine/platforms');
const { canLookUp, lookUp } = require('./engine/lookup');
const { strings, t } = require('./texts');
const { open: openSettings } = require('./settings');
const brand = require('../brand.json');

const ROOT = path.join(__dirname, '..');
const EXIFTOOL = path.join(app.isPackaged ? process.resourcesPath : ROOT, 'et', 'exiftool.exe');
const VIDEOS = ['mp4', 'm4v', 'mov', 'qt', '3gp', '3g2', 'mkv', 'webm', 'avi', 'wmv', 'asf', 'flv', 'f4v', 'mpg', 'mpeg', 'mts', 'm2ts', 'vob'];
const PHOTOS = ['jpg', 'jpeg', 'jpe', 'jfif', 'png', 'webp', 'gif', 'bmp', 'avif', 'heic', 'heif', 'hif', 'tif', 'tiff', 'psd',
  'dng', 'cr2', 'cr3', 'crw', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'raf', 'orf', 'rw2', 'pef', 'srw', 'x3f', '3fr', 'iiq', 'rwl', 'mrw', 'erf', 'kdc', 'dcr'];
const EXTENSIONS = [...PHOTOS, ...VIDEOS];
const MAX_FILES = 500;
const BATCH = 20;

const files = new Map(); // id -> path; the window only ever refers to files by id
const results = new Map(); // id -> analysis
let settings;
let nextId = 1;

const extension = (p) => path.extname(p).slice(1).toLowerCase();
const isKnown = (p) => EXTENSIONS.includes(extension(p));
const canClean = (p) => CLEANABLE.includes(extension(p));

async function collect(paths, found, stats) {
  for (const p of paths) {
    if (found.length + files.size >= MAX_FILES) { stats.limited = true; return; }
    let info;
    try { info = await fs.lstat(p); } catch { stats.skipped++; continue; }
    if (info.isSymbolicLink()) continue;
    if (info.isDirectory()) {
      let names = [];
      try { names = await fs.readdir(p); } catch { stats.skipped++; }
      await collect(names.map((n) => path.join(p, n)), found, stats);
    } else if (isKnown(p)) found.push({ path: p, size: info.size });
    else stats.skipped++;
  }
}

async function addPaths(paths) {
  const found = [];
  const stats = { skipped: 0, duplicates: 0, limited: false };
  await collect(paths.filter((p) => typeof p === 'string' && path.isAbsolute(p)).map((p) => path.normalize(p)), found, stats);
  const known = new Set([...files.values()].map((p) => p.toLowerCase()));
  const added = [];
  for (const f of found) {
    if (known.has(f.path.toLowerCase())) { stats.duplicates++; continue; }
    known.add(f.path.toLowerCase());
    const id = `f${nextId++}`;
    files.set(id, f.path);
    added.push({ id, name: path.basename(f.path), path: f.path, size: f.size });
  }
  return { added, ...stats, max: MAX_FILES };
}

async function preview(id, size) {
  const file = files.get(id);
  if (!file) return null;
  const s = Math.min(Math.max(Number(size) || 128, 32), 1024);
  try {
    const img = await nativeImage.createThumbnailFromPath(file, { width: s, height: s });
    if (!img.isEmpty()) return img.toDataURL();
  } catch { /* no Windows thumbnail for this format; try the picture inside the file */ }
  for (const tag of EMBEDDED) {
    try {
      const buf = await readEmbedded(EXIFTOOL, file, tag);
      const img = buf && nativeImage.createFromBuffer(buf);
      if (img && !img.isEmpty()) return img.resize({ width: Math.min(s, img.getSize().width) }).toDataURL();
    } catch { /* try the next one */ }
  }
  return null;
}

// Everything that talks to Windows or the internet sits here, so the tests can stand in for it
const ui = {
  pickFolder: async (win, defaultPath) => {
    const r = await dialog.showOpenDialog(win, { title: t('cleanWhere'), buttonLabel: t('saveHere'), defaultPath, properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  },
  askScope: async (win, count) => {
    const r = await dialog.showMessageBox(win, { type: 'question', message: t('cleanWhich'), detail: t('cleanDetail'), buttons: [t('onlyThis'), t('allOf', { n: count }), t('cancel')], defaultId: 0, cancelId: 2, noLink: true });
    return ['one', 'all', null][r.response];
  },
  savePdf: async (win, defaultPath) => {
    const r = await dialog.showSaveDialog(win, { title: t('saveReport'), defaultPath, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    return r.canceled ? null : r.filePath;
  },
  reveal: (file) => shell.showItemInFolder(file),
  openUrl: (url) => shell.openExternal(url),
  fetch: (url, options) => net.fetch(url, options),
};

const exists = (p) => fs.access(p).then(() => true, () => false);

async function freeName(dir, file) {
  const { name, ext } = path.parse(file);
  for (let i = 1; ; i++) {
    const target = path.join(dir, `${name} (${t('cleanSuffix')}${i > 1 ? ` ${i}` : ''})${ext}`);
    if (!await exists(target)) return target;
  }
}

// Writes the copy, then reads it back: a copy that still says something is deleted, not handed over
async function cleanOne(file, dir) {
  if (!canClean(file)) throw new Error('errType');
  const target = await freeName(dir, file);
  await cleanCopy(EXIFTOOL, file, target);
  // The name is the user's to keep, so only what is inside counts
  const row = { ...(await readMetadata(EXIFTOOL, [target]))[0], SourceFile: `copy${path.extname(target)}` };
  const check = analyzeFile(row, 'check');
  const left = check.groups.filter((g) => g.id !== 'gFile').map((g) => g.title);
  if (left.length || check.hidden || check.gps) {
    await fs.unlink(target);
    throw new Error(t('errLeft', { what: left.join(', ') || t('hiddenPhoto') }));
  }
  return target;
}

async function clean(win, id) {
  const file = files.get(id);
  if (!file) return null;
  const scope = files.size > 1 ? await ui.askScope(win, files.size) : 'one';
  if (!scope) return null;
  // Say no before asking for a folder
  if (scope === 'one' && !canClean(file)) return { made: [], failed: [{ name: path.basename(file), reason: t('errType') }] };
  const dir = await ui.pickFolder(win, path.dirname(file));
  if (!dir) return null;
  const list = scope === 'all' ? [...files.values()] : [file];
  const made = [];
  const failed = [];
  for (const f of list) {
    try { made.push(await cleanOne(f, dir)); } catch (err) { failed.push({ name: path.basename(f), reason: t(err.message) }); }
    if (!win.isDestroyed()) win.webContents.send('progress', { text: t('cleaningCount', { n: made.length + failed.length, total: list.length }) });
  }
  if (made.length) ui.reveal(made[0]);
  return { made: made.map((f) => path.basename(f)), failed };
}

async function report(win, id) {
  const file = files.get(id);
  const data = results.get(id);
  if (!file || !data) return null;
  const target = await ui.savePdf(win, path.join(path.dirname(file), `${path.parse(file).name} - ${t('reportSuffix')}.pdf`));
  if (!target) return null;
  const page = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try {
    await page.loadFile(path.join(__dirname, 'ui', 'report.html'));
    const content = { name: path.basename(file), picture: await preview(id, 800), related: related(id), made: t('reportMade', { brand: brand.name, when: longDate(Date.now()) }), lookOut: t('lookOut'), basics: t('basics'), all: t('allCount', { n: data.tags.length }), ...data };
    await page.webContents.executeJavaScript(`fill(${JSON.stringify(content)})`);
    const pdf = await page.webContents.printToPDF({
      pageSize: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;font:8px Segoe UI;color:#666;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
      margins: { top: 0.5, bottom: 0.6, left: 0.5, right: 0.5 },
    });
    await fs.writeFile(target, pdf);
  } finally { page.destroy(); }
  ui.reveal(target);
  return path.basename(target);
}

const related = (id) => compare(id, [...results.values()].map((r) => ({ id: r.id, name: path.basename(files.get(r.id) || ''), gps: r.gps, ids: r.ids })));

const longDate = (ms) => new Date(ms).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' });
const known = (text) => readLink(String(text).slice(0, 2000));
const rows = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => [t(k), v]);

function handlers() {
  const pick = async (e, properties, filters) => {
    const res = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { properties, filters });
    return res.canceled ? null : addPaths(res.filePaths);
  };
  ipcMain.handle('boot', () => ({ brand, settings: settings.get(), strings, version: require('../package.json').version }));
  ipcMain.handle('settings', (_e, patch) => {
    const now = settings.set(patch);
    nativeTheme.themeSource = now.theme;
    return now;
  });
  ipcMain.handle('pick-files', (e) => pick(e, ['openFile', 'multiSelections'], [{ name: t('bothFilter'), extensions: EXTENSIONS }, { name: t('photosFilter'), extensions: PHOTOS }, { name: t('videosFilter'), extensions: VIDEOS }]));
  ipcMain.handle('pick-folder', (e) => pick(e, ['openDirectory']));
  ipcMain.handle('add-paths', (_e, paths) => addPaths(Array.isArray(paths) ? paths : []));
  ipcMain.handle('forget', (_e, ids) => { for (const id of ids || [...files.keys()]) { files.delete(id); results.delete(id); } });
  ipcMain.handle('related', (_e, id) => related(id));
  ipcMain.handle('clean', (e, id) => clean(BrowserWindow.fromWebContents(e.sender), id));
  ipcMain.handle('report', (e, id) => report(BrowserWindow.fromWebContents(e.sender), id));
  ipcMain.handle('map', (_e, id) => {
    const gps = results.get(id)?.gps;
    if (gps) return ui.openUrl(`https://www.openstreetmap.org/?mlat=${gps.lat}&mlon=${gps.lon}#map=16/${gps.lat}/${gps.lon}`);
  });
  // Works out the date from the link's own text; the link is never opened
  ipcMain.handle('link', (_e, text) => {
    const r = known(text);
    if (!r) return { note: t('linkUnknown') };
    const when = r.posted && longDate(r.posted);
    const note = [!r.posted && t(r.short ? 'linkShort' : 'linkNoDate'), !r.short && r.post && !canLookUp(r) && t('linkClosed', { platform: r.platform })].filter(Boolean).join(' ');
    return { rows: rows({ rPlatform: r.platform, rPosted: when, rAccount: r.account, rCommunity: r.community }), note, canLook: canLookUp(r), canOpen: true };
  });
  // These two go online, and only when their button is pressed
  ipcMain.handle('look-up', async (_e, text) => {
    try {
      const r = await lookUp(known(text), ui.fetch);
      const img = r.picture && nativeImage.createFromBuffer(r.picture);
      const picture = img && !img.isEmpty() ? img.resize({ width: Math.min(480, img.getSize().width) }).toDataURL() : null;
      return { picture, rows: rows({ rTitle: r.title, rText: r.text !== r.title && r.text, rAccount: r.account, rPage: r.page, rDuration: r.seconds && length(r.seconds) }) };
    } catch (err) { return { error: t(err.message) }; }
  });
  ipcMain.handle('open-post', (_e, text) => { const r = known(text); if (r) return ui.openUrl(r.url); });
  ipcMain.handle('copy', (_e, text) => clipboard.writeText(String(text)));
  ipcMain.handle('preview', (_e, id, size) => preview(id, size));
  ipcMain.handle('embedded', async (_e, id, tag) => {
    const file = files.get(id);
    const buf = file && await readEmbedded(EXIFTOOL, file, tag);
    const img = buf && nativeImage.createFromBuffer(buf);
    if (!img || img.isEmpty()) return null;
    const { width, height } = img.getSize();
    return { url: (width > 640 ? img.resize({ width: 640 }) : img).toDataURL(), width, height };
  });
  ipcMain.handle('analyze', async (e, ids) => {
    const list = ids.filter((id) => files.has(id));
    for (let i = 0; i < list.length; i += BATCH) {
      const batch = list.slice(i, i + BATCH);
      const out = [];
      try {
        const rows = await readMetadata(EXIFTOOL, batch.map((id) => files.get(id)));
        const located = rows.filter((r) => r['Composite:GPSLatitude'] !== undefined).map((r) => r.SourceFile);
        const cities = await readBigCities(EXIFTOOL, located).catch(() => new Map());
        const byPath = new Map(rows.map((r) => [path.normalize(r.SourceFile).toLowerCase(), r]));
        for (const id of batch) {
          const row = byPath.get(files.get(id)?.toLowerCase());
          if (!row) { out.push({ id, error: t('errMissing') }); continue; }
          const data = analyzeFile(row, id, { bigCity: cities.get(row.SourceFile) });
          results.set(id, data);
          out.push(data);
        }
      } catch (err) {
        for (const id of batch) if (!out.some((r) => r.id === id)) out.push({ id, error: t(err.message) });
      }
      if (e.sender.isDestroyed()) return;
      e.sender.send('results', { results: out, done: Math.min(i + BATCH, list.length), total: list.length });
    }
  });
}

function createWindow(options = {}) {
  const win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 760, minHeight: 540,
    title: brand.name, backgroundColor: nativeTheme.shouldUseDarkColors ? '#1f2426' : '#f3f6f6', show: false,
    icon: path.join(ROOT, 'icon.ico'),
    ...options,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  if (options.show === undefined) win.once('ready-to-show', () => win.show());
  return win;
}

function start() {
  settings = openSettings(app.getPath('userData'));
  nativeTheme.themeSource = settings.get().theme;
  Menu.setApplicationMenu(null);
  handlers();
}

module.exports = { createWindow, start, ui };

if (!process.env.PHOTO_TRACER_TEST) {
  if (!app.requestSingleInstanceLock()) app.quit();
  else {
    app.on('second-instance', () => {
      const win = BrowserWindow.getAllWindows()[0];
      if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
    });
    app.whenReady().then(() => { start(); createWindow(); });
  }
  app.on('window-all-closed', () => app.quit());
}
