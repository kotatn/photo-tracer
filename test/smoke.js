'use strict';
// Drives the real app in a hidden window. Usage: electron test/smoke.js <screenshot folder>
process.env.PHOTO_TRACER_TEST = '1';
const { app, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const shots = process.argv[2] || os.tmpdir();
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-tracer-'));
fs.writeFileSync(path.join(home, 'settings.json'), '{}');
app.setPath('userData', home);
const { createWindow, start, ui } = require('../src/main');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-tracer-out-'));
const opened = [];
let scope = 'one';
Object.assign(ui, { askScope: async () => scope, pickFolder: async () => out, savePdf: async () => path.join(out, 'report ñ.pdf'), reveal: () => {}, openUrl: (u) => { opened.push(u); } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const errors = [];
  try {
    start();
    // Capture copies here so the test never touches the user's clipboard
    let copied = '';
    ipcMain.removeHandler('copy');
    ipcMain.handle('copy', (_e, text) => { copied = text; });
    const win = createWindow({ show: false });
    const wc = win.webContents;
    wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') errors.push(e.message); });
    await new Promise((r) => wc.once('did-finish-load', r));
    const js = (code) => wc.executeJavaScript(code);
    const until = async (code) => { for (let i = 0; i < 100; i++) { if (await js(code)) return; await wait(100); } throw new Error(`Timed out: ${code}`); };
    // A hidden window hands back the previous frame, so the first capture is thrown away.
    // On a busy computer the capture itself can fail, which says nothing about the app: try again.
    const capture = async () => {
      for (let i = 1; ; i++) {
        try { return await wc.capturePage(); } catch (err) { if (i === 8) throw err; await wait(400); }
      }
    };
    const shot = async (name) => { await wait(200); await capture(); await wait(200); fs.writeFileSync(path.join(shots, `${name}.png`), (await capture()).toPNG()); };
    const click = async (sel) => {
      const p = await js(`(() => { const n = document.querySelector(${JSON.stringify(sel)}); n.scrollIntoView({ block: 'center' }); const b = n.getBoundingClientRect(); return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }; })()`);
      for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, ...p, button: 'left', clickCount: 1 });
      await wait(150);
    };
    const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).innerText`);
    const filter = (v) => js(`(() => { const i = document.getElementById('tag-search'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input')); })()`);

    await until(`document.getElementById('status').textContent === 'Ready.'`);
    await shot('v2-1-empty');

    wc.debugger.attach('1.3');
    const data = { items: [], files: [path.join(__dirname, '..', 'samples')], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop']) await wc.debugger.sendCommand('Input.dispatchDragEvent', { type, x: 600, y: 300, data });
    await until(`document.getElementById('status').textContent.startsWith('Read 5 files')`);
    assert.match(await text('#name'), /edited/);
    assert.match(await text('#answer'), /NIKON D750.*Photoshop/);
    await until(`[...document.querySelectorAll('#shots img')].filter((i) => i.naturalWidth).length === 2`);
    await shot('v2-2-answer');
    assert.equal(await js(`document.querySelectorAll('#tags tr').length`), 83);

    await click('#copy-answer');
    assert.match(copied, /^bridge edited\.jpg\r\nTaken on/);
    await click('#copy-all');
    assert.ok(copied.split('\r\n').length > 100 && copied.includes('Serial Number: 6012345'));

    await until(`document.querySelectorAll('#related li').length === 3`);
    await js(`document.querySelector('.groups .small').click()`);
    await wait(100);
    assert.deepEqual(opened, ['https://www.openstreetmap.org/?mlat=51.50075&mlon=-0.12195#map=16/51.50075/-0.12195']);
    await click('#clean');
    await until(`document.getElementById('status').textContent.startsWith('Done:')`);
    assert.deepEqual(fs.readdirSync(out), ['bridge edited (clean).jpg']);
    scope = 'all';
    await click('#clean');
    await until(`document.getElementById('status').textContent.startsWith('Made 5')`);
    assert.equal(fs.readdirSync(out).length, 6);
    await click('#pdf');
    await until(`document.getElementById('status').textContent.startsWith('Report ready')`);
    const pdf = fs.readFileSync(path.join(out, 'report ñ.pdf'));
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    fs.copyFileSync(path.join(out, 'report ñ.pdf'), path.join(shots, 'report.pdf'));
    await js(`document.querySelector('.all').scrollIntoView()`);
    await shot('v2-3-all');
    await filter('gps');
    const n = await js(`document.querySelectorAll('#tags tr').length`);
    assert.ok(n > 3 && n < 30, `gps rows ${n}`);
    await filter('');

    await click('#files li:nth-child(3) .pick');
    assert.match(await text('#answer'), /says almost nothing/);
    await shot('v2-4-stripped');

    win.setSize(780, 560);
    await click('#files li:nth-child(4) .pick');
    await shot('v2-5-small');
    assert.ok(await js(`document.documentElement.scrollWidth <= innerWidth && document.getElementById('page').scrollWidth <= document.getElementById('page').clientWidth && document.querySelector('.tools').getBoundingClientRect().right <= innerWidth`), 'small window overflows');

    win.setSize(1280, 860);
    await click('#files li:nth-child(1) .pick');
    // Settings: every background and colour must stay readable
    await click('#open-settings');
    assert.equal(await js(`document.getElementById('settings').open`), true);
    await shot('v3-1-settings-dark');
    const choose = async (name, value) => { await click(`input[name="${name}"][value="${value}"]`); await wait(150); };
    const contrast = () => js(`(() => {
      const lum = (c) => { const [r, g, b] = c.match(/[\\d.]+/g).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const back = (n) => { for (; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.backgroundImage !== 'none') return null; if (!/^rgba.*, 0\\)$|transparent/.test(s.backgroundColor)) return s.backgroundColor; } return null; };
      const bad = [];
      const seen = new Set();
      for (const n of document.querySelectorAll('body *')) {
        if (!n.offsetParent || ![...n.childNodes].some((c) => c.nodeType === 3 && c.data.trim())) continue;
        const bg = back(n); const fg = getComputedStyle(n).color;
        if (!bg || !bg.startsWith('rgb') || !fg.startsWith('rgb')) continue;
        const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x); const ratio = (a + 0.05) / (b + 0.05);
        const key = fg + bg; if (seen.has(key)) continue; seen.add(key);
        if (ratio < 4.5) bad.push([n.tagName, n.className, n.textContent.trim().slice(0, 20), ratio.toFixed(2)].join(' '));
      }
      return { bad, pairs: seen.size };
    })()`);
    let pairs = 0;
    for (const theme of ['light', 'dark']) {
      await choose('theme', theme);
      assert.equal(await js(`matchMedia('(prefers-color-scheme: ${theme})').matches`), true);
      for (const accent of ['blue', 'teal', 'green', 'coral', 'amber']) {
        await choose('accent', accent);
        const c = await contrast();
        pairs += c.pairs;
        assert.deepEqual(c.bad, [], `${theme} ${accent}`);
      }
    }
    console.log('colour pairs checked:', pairs);
    await choose('theme', 'light');
    await shot('v3-2-settings-light');
    await click('#close-settings');
    assert.match(await text('#answer'), /^Taken on 14 May 2026/);
    await shot('v3-3-light');
    await js(`document.querySelector('.all').scrollIntoView()`);
    await shot('v3-4-light-all');
    await js(`document.getElementById('page').scrollTop = 0`);
    scope = 'one';
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'settings.json'), 'utf8')), { theme: 'light', accent: 'amber' });
    // A fresh window must come up the way it was left
    const again = createWindow({ show: false });
    await new Promise((r) => again.webContents.once('did-finish-load', r));
    await wait(500);
    assert.equal(await again.webContents.executeJavaScript(`document.querySelector('#empty h1').textContent + matchMedia('(prefers-color-scheme: light)').matches`), 'Drop photos, videos or a folder heretrue');
    again.destroy();

    await click('#files li:nth-child(4) .drop');
    assert.equal(await js(`document.querySelectorAll('#files li').length`), 4);
    await click('#clear');
    assert.equal(await js(`document.getElementById('report').hidden && !document.getElementById('empty').hidden`), true);

    // Videos and downloads
    await click('#open-settings');
    await choose('theme', 'dark');
    await click('#close-settings');
    data.files = [path.join(__dirname, '..', 'samples-platforms')];
    for (const type of ['dragEnter', 'dragOver', 'drop']) await wc.debugger.sendCommand('Input.dispatchDragEvent', { type, x: 600, y: 300, data });
    await until(`document.getElementById('status').textContent.startsWith('Read 5 files')`);
    const open = async (name) => { await click(`#files .pick[title$=${JSON.stringify(name)}]`); await wait(300); };
    await open('phone.mp4');
    assert.match(await text('#answer'), /iPhone 15, near London/);
    await until(`[...document.querySelectorAll('#shots img')].some((i) => i.naturalWidth > 100)`);
    assert.match(await text('figcaption'), /^The video$/);
    await shot('v5-1-video');
    await click('#clean');
    await until(`document.getElementById('status').textContent.includes('videos cannot')`);
    await open('Snaptik.app_7639669641786163200.mp4');
    assert.match(await text('#answer'), /went through TikTok/);
    await shot('v5-2-tiktok');
    await open('IMG-20260514-WA0007.jpg');
    await click('#clean');
    await until(`document.getElementById('status').textContent.startsWith('Done:')`);
    assert.ok(fs.existsSync(path.join(out, 'IMG-20260514-WA0007 (clean).jpg')));
    await click('#open-link');
    const ask = async (link) => { await js(`document.getElementById('link-input').value = ${JSON.stringify(link)}`); await js(`document.getElementById('link-input').dispatchEvent(new Event('input'))`); await click('#link-form .ask button'); await until(`document.getElementById('link-result').textContent`); return text('#link-result'); };
    const shown = (id) => js(`!!document.getElementById('${id}').offsetParent`);
    const online = [];
    ui.fetch = async (url) => { online.push(url); return { ok: true, arrayBuffer: async () => (/oembed/.test(url) ? Buffer.from(JSON.stringify({ title: '<img src=x onerror=alert(1)> Title', author_name: 'somebody', thumbnail_url: 'https://pic.example/a.jpg' })) : fs.readFileSync(path.join(__dirname, '..', 'docs', 'dark.png'))) }; };
    assert.match(await ask('https://www.reddit.com/r/a/comments/abc/x/'), /r\/a[\s\S]*This link has no date/);
    assert.deepEqual(online, [], 'nothing goes online before the button');
    await click('#link-look');
    await until(`document.querySelector('#link-result img')?.naturalWidth`);
    assert.match(await text('#link-result'), /<img src=x onerror=alert\(1\)> Title[\s\S]*somebody/);
    assert.equal(online.length, 2);
    await shot('v6-1-lookup');
    assert.deepEqual((await contrast()).bad, []);
    ui.fetch = async () => { throw new Error('offline'); };
    await ask('https://youtu.be/dQw4w9WgXcQ');
    await click('#link-look');
    await until(`document.getElementById('link-result').innerText.includes('Could not reach')`);
    await click('#link-open');
    assert.equal(opened.at(-1), 'https://youtu.be/dQw4w9WgXcQ');
    assert.match(await ask('hello'), /does not look like a link/);
    assert.equal(await shown('link-open'), false);
    assert.match(await ask('https://www.tiktok.com/@a/video/7639669641786163200'), /TikTok[\s\S]*14 May 2026[\s\S]*@a[\s\S]*in your browser/);
    assert.deepEqual([await shown('link-look'), await shown('link-open')], [false, true]);
    assert.deepEqual((await contrast()).bad, []);
    await shot('v5-3-link');
    await click('#close-link');
    win.setSize(780, 560);
    await wait(200);
    assert.ok(await js(`document.documentElement.scrollWidth <= innerWidth && document.querySelector('.tools').getBoundingClientRect().right <= innerWidth && document.getElementById('open-settings').getBoundingClientRect().right <= innerWidth`), 'small window overflows with the new button');
    await shot('v5-4-small');
    await click('#open-link');
    await ask('https://www.tiktok.com/@a/video/7639669641786163200');
    assert.ok(await js(`document.getElementById('link').getBoundingClientRect().bottom <= innerHeight`), 'link box does not fit a small window');
    await click('#close-link');
    await click('#clear');
    assert.equal(await js(`document.getElementById('report').hidden && !document.getElementById('empty').hidden`), true);
    assert.deepEqual(errors, []);
    console.log('SMOKE OK');
  } catch (err) {
    console.error('SMOKE FAILED', err, errors);
    process.exitCode = 1;
  }
  app.exit(process.exitCode || 0);
});
