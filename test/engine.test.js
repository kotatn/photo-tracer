'use strict';
process.env.TZ = 'UTC'; // post times are shown in the computer's own time zone
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { readMetadata, readBigCities, readEmbedded } = require('../src/engine/exiftool');
const { analyzeFile, parseDate } = require('../src/engine/analyze');
const { compare } = require('../src/engine/compare');
const { readLink, dateInName } = require('../src/engine/platforms');
const { lookUp, canLookUp } = require('../src/engine/lookup');
const { strings } = require('../src/texts');
const { open: openSettings } = require('../src/settings');
const root = path.join(__dirname, '..');
const exe = path.join(root, 'et', 'exiftool.exe');
const dir = path.join(root, 'samples');
const hash = () => fs.readdirSync(dir).map((f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex')).join();
const by = {};
const raws = {};
let hashBefore;

before(async () => {
  hashBefore = hash();
  const rows = await readMetadata(exe, fs.readdirSync(dir).map((n) => path.join(dir, n)));
  const cities = await readBigCities(exe, rows.map((r) => r.SourceFile));
  for (const r of rows) { const n = path.basename(r.SourceFile); raws[n] = r; by[n] = analyzeFile(r, n, { bigCity: cities.get(r.SourceFile) }); }
});
const A = 'bridge morning.jpg'; const B = 'bridge edited.jpg'; const T = 'été 夏.jpg'; const S = 'from social.jpg';
const row = (n, label) => by[n].groups.flatMap((g) => g.rows).find((r) => r.label === label)?.val;
const finds = (n) => by[n].findings.map((f) => f.title);

test('short answer: clean photo', () => assert.equal(by[A].answer,
  'Taken on 14 May 2026 at 09:12, with NIKON D750, near London (United Kingdom). Creator: Jane Sample.'));
test('short answer: edited photo', () => assert.equal(by[B].answer,
  'Taken on 14 May 2026 at 09:15, with NIKON D750, near London (United Kingdom). Creator: Jane Sample. It went through Adobe Photoshop 27.0 (Windows) and was changed on 2 June 2026.'));
test('short answer: stripped photo admits it', () => {
  assert.match(by[S].answer, /^It says almost nothing/);
  assert.deepEqual(finds(S), []);
});
test('every tag ExifTool returned is in the full list, once', () => {
  for (const n of Object.keys(raws)) {
    const expected = Object.keys(raws[n]).filter((k) => k !== 'SourceFile').sort();
    assert.deepEqual(by[n].tags.map((t) => t.key).sort(), expected, n);
  }
});
test('the photo\'s own fields come first, calculated ones last', () => {
  assert.equal(by[A].tags[0].key, 'EXIF:IFD0:Make');
  assert.equal(by[A].tags.at(-1).group, 'Calculated');
});
test('basics are readable', () => {
  assert.equal(row(A, 'Coordinates'), '51.500700, -0.121900');
  assert.equal(row(A, 'Serial number'), '6012345');
  assert.equal(row(A, 'Shutter speed'), '1/250 s');
  assert.equal(row(A, 'Keywords'), 'bridge, trip');
  assert.equal(row(T, 'E-mail and links'), 'https://example.com/album');
  assert.equal(row(B, 'E-mail and links'), 'jane@example.com');
});
test('editing is flagged only on the edited photo', () => {
  assert.ok(finds(B).includes('Went through an editing program') && finds(B).includes('Changed after it was taken'));
  assert.ok(!finds(A).includes('Went through an editing program') && !finds(A).includes('Changed after it was taken'));
});
test('embedded thumbnail comes out as JPEG', async () => {
  assert.equal(by[B].hidden, 'ThumbnailImage');
  const buf = await readEmbedded(exe, path.join(dir, B), 'ThumbnailImage');
  assert.equal(buf.subarray(0, 2).toString('hex'), 'ffd8');
});
const cell = (val, num) => (num === undefined ? { desc: 'x', val } : { desc: 'x', val, num });
const at = (lat, lon) => analyzeFile({ SourceFile: 'a.jpg', 'Composite:GPSLatitude': cell(String(lat), lat), 'Composite:GPSLongitude': cell(String(lon), lon) }, 'x');
test('a suburb is named after the city people know', () => {
  assert.match(by[T].answer, /near Chicago \(United States\)/);
  assert.equal(row(T, 'Nearest area'), 'Douglas');
});
test('comparison: same serial, same spot, same origin, nothing weaker', () => {
  const all = Object.values(by).map((r) => ({ id: r.id, name: r.id, gps: r.gps, ids: r.ids }));
  const got = Object.fromEntries(compare(B, all).map((x) => [x.title, x.ids]));
  assert.deepEqual(got, { 'Same device, same serial number': [A], 'Same spot, within 100 meters': [A], 'Made from the same original': ['river night.jpg'] });
  assert.deepEqual(compare(T, all), [], 'same model without a serial is not proof');
  assert.deepEqual(compare(S, all), []);
});
test('a time zone gap is not an edit, a real gap is', () => {
  const pair = (a, b) => analyzeFile({ SourceFile: 'a.jpg', 'EXIF:DateTimeOriginal': cell(a), 'EXIF:ModifyDate': cell(b) }, 'x').answer;
  assert.doesNotMatch(pair('2026:01:01 10:00:00', '2026:01:01 12:00:00'), /was changed/);
  assert.match(pair('2026:01:01 10:00:00', '2026:01:01 12:07:00'), /was changed/);
  assert.match(pair('2026:01:01 10:00:00', '2026:01:05 10:00:00'), /was changed/);
});
test('every text the code asks for exists, and none is left over', () => {
  const read = (d) => fs.readdirSync(path.join(root, d)).filter((f) => /\.(js|html)$/.test(f) && f !== 'texts.js').map((f) => fs.readFileSync(path.join(root, d, f), 'utf8')).join('\n');
  const code = ['src', 'src/engine', 'src/ui'].map(read).join('\n');
  const asked = [...code.matchAll(/(?:\b(?:t|say|wrap)\(|data-t=)['"](\w+)['"]/g)].map((m) => m[1]);
  assert.ok(asked.length > 80);
  for (const k of asked) assert.ok(k in strings, `missing ${k}`);
  // above and below are asked for with ExifTool's own word
  for (const k of Object.keys(strings).filter((x) => !['above', 'below'].includes(x))) assert.match(code, new RegExp(`\\b${k.replace(/_(one|many)$/, '').replace(/^accent_.*/, 'accent_')}`), `unused ${k}`);
});
test('settings: choices stick, junk is ignored', () => {
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'photo-tracer-set-'));
  assert.deepEqual(openSettings(tmp).get(), { theme: 'dark', accent: 'amber' });
  openSettings(tmp).set({ theme: 'light', accent: 'nope', evil: 1 });
  assert.deepEqual(openSettings(tmp).get(), { theme: 'light', accent: 'amber' });
  fs.writeFileSync(path.join(tmp, 'settings.json'), '{broken');
  assert.equal(openSettings(tmp).get().theme, 'dark');
});
test('odd input: south/west, equator, null island, bad date, wrong extension, empty', () => {
  assert.deepEqual(at(-22.9, -43.2).gps, { lat: -22.9, lon: -43.2 });
  assert.deepEqual(at(0, 9.4).gps, { lat: 0, lon: 9.4 });
  assert.equal(at(0, 0).gps, null);
  assert.equal(parseDate('0000:00:00 00:00:00'), null);
  assert.ok(analyzeFile({ SourceFile: 'a.jpg', 'File:FileTypeExtension': cell('png') }, 'x').findings.some((f) => f.title === 'The file extension is wrong'));
  assert.ok(analyzeFile({ SourceFile: 'a.jpg' }, 'x').answer);
  assert.match(analyzeFile({ SourceFile: 'a.jpg', 'ExifTool:Error': cell('File format error') }, 'x').answer, /was not read properly/);
});
const films = path.join(root, 'samples-platforms');
test('videos and downloads: what each sample says', async () => {
  const rows = await readMetadata(exe, fs.readdirSync(films).map((n) => path.join(films, n)));
  const cities = await readBigCities(exe, rows.filter((r) => r['Composite:GPSLatitude']).map((r) => r.SourceFile));
  const got = Object.fromEntries(rows.map((r) => [path.basename(r.SourceFile), analyzeFile(r, 'x', { bigCity: cities.get(r.SourceFile) })]));
  assert.equal(got['phone.mp4'].answer, 'Taken on 14 May 2026 at 09:15, with Apple iPhone 15, near London (United Kingdom).');
  assert.equal(got['Snaptik.app_7639669641786163200.mp4'].answer, 'It went through TikTok. The post was created on 14 May 2026 at 09:00. Not recorded: date taken, device, location.');
  assert.match(got['plain.mp4'].answer, /^It has no date, device or location/);
  assert.match(got['IMG-20260514-WA0007.jpg'].answer, /probably came from WhatsApp\. The file name says 14 May 2026/);
  assert.match(got['from Facebook.jpg'].answer, /^It went through Facebook\/Instagram\./);
  for (const r of rows) assert.equal(got[path.basename(r.SourceFile)].tags.length, Object.keys(r).length - 1);
});
const video = (name, fields) => analyzeFile({ SourceFile: `C:/x/${name}`, 'File:MIMEType': cell('video/mp4'), ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, cell(v)])) }, 'x');
test('a container date alone is not called the moment of filming', () => {
  assert.match(video('a.mp4', { 'QuickTime:CreateDate': '2026:05:14 06:15:02' }).answer, /^The file was written on 14 May 2026 at 06:15 UTC\./);
  assert.match(video('a.mp4', { 'QuickTime:CreateDate': '2026:05:14 06:15:02', 'QuickTime:AndroidModel': 'Pixel 8' }).answer, /^Taken on 14 May 2026 at 06:15 UTC, with Pixel 8/);
  assert.match(video('a.mp4', { 'QuickTime:CreateDate': '0000:00:00 00:00:00' }).answer, /^It has no date/);
});
test('platforms: inside the file is proof, a name is a hint, a photo\'s web link is neither', () => {
  assert.match(video('a.mp4', { 'QuickTime:Comment': 'https://www.instagram.com/reel/BsOGulcndj-/' }).answer, /^It went through Instagram\. The post was created on 4 January 2019/);
  assert.match(video('a.mp4', { 'QuickTime:Comment': 'https://www.reddit.com/r/pics/comments/abc123/x/' }).answer, /^It went through Reddit\./);
  assert.match(video('RDT_20260514_091502.mp4', {}).answer, /probably came from Reddit/);
  assert.doesNotMatch(video('a.mp4', { 'QuickTime:Comment': 'https://www.instagram.com/somebody/' }).answer, /Instagram/);
  assert.doesNotMatch(analyzeFile({ SourceFile: 'a.jpg', 'XMP:Description': cell('https://www.youtube.com/watch?v=abc') }, 'x').answer, /YouTube/);
  assert.ok(video('a.mp4', { 'QuickTime:AigcInfo': '{"aigc_label_type":1}' }).findings.some((f) => f.id === 'fAi'));
  assert.ok(!video('a.mp4', { 'QuickTime:AigcInfo': '{"aigc_label_type":0}' }).findings.some((f) => f.id === 'fAi'));
  const google = video('a.mp4', { 'QuickTime:HandlerDescription': 'ISO Media file produced by Google Inc.' });
  assert.ok(google.findings.some((f) => f.id === 'fGoogle') && !/YouTube/.test(google.answer));
});
test('links: the date comes out of the number, or the app says there is none', () => {
  const now = Date.UTC(2027, 0, 1);
  const day = (l) => { const r = readLink(l, now); return r?.posted ? `${r.platform} ${new Date(r.posted).toISOString().slice(0, 16)}` : r && `${r.platform} ${r.short ? 'short' : 'none'}`; };
  assert.equal(day('https://www.tiktok.com/@a/video/7639669641786163200?lang=en'), 'TikTok 2026-05-14T09:00');
  assert.equal(day('https://x.com/a/status/1212092628029698048'), 'X (Twitter) 2019-12-31T19:26');
  assert.equal(day('https://cdn.discordapp.com/attachments/1/175928847299117063/a.mp4'), 'Discord 2016-04-30T11:18');
  assert.match(day('instagram.com/p/BsOGulcndj-/'), /^Instagram 2019-01-04/);
  assert.match(day('https://bsky.app/profile/a.bsky.social/post/3jzfcijpj2z2a'), /^Bluesky 2023-0/);
  assert.equal(day('https://vm.tiktok.com/ZMabc/'), 'TikTok short');
  for (const l of ['https://www.reddit.com/r/a/comments/abc/x/', 'https://www.facebook.com/reel/123456789012345', 'https://youtu.be/dQw4w9WgXcQ']) assert.match(day(l), / none$/, l);
  for (const l of ['', 'hello', 'https://example.com/video/7639669641786163200', 'https://nottiktok.com/video/7639669641786163200', 'javascript:alert(1)', 'file:///c:/x', 'https://x.com/%E0%A4%A']) assert.ok(!readLink(l, now)?.posted, l);
});
test('public details: asks only the platform, only for posts, and survives bad answers', async () => {
  const asked = [];
  const answer = (body, ok = true) => async (url, o) => { asked.push(url); assert.equal(o.credentials, 'omit'); return { ok, arrayBuffer: async () => Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) }; };
  const yt = readLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ&si=TRACKING&t=5');
  const got = await lookUp(yt, answer({ title: ' Title ñ ', author_name: 'Somebody', author_url: 'javascript:alert(1)', thumbnail_url: 'file:///c:/x', duration: 62 }));
  assert.deepEqual(got, { title: 'Title ñ', text: '', account: 'Somebody', page: '', seconds: 62, picture: null });
  assert.deepEqual(asked, ['https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ']);
  const x = await lookUp(readLink('https://x.com/a/status/1212092628029698048'), answer({ author_name: 'A', html: '<blockquote><p lang="en">Me &amp; you&#39;s<br>&lt;b&gt; <a href="x">link</a></p>&mdash; A</blockquote>' }));
  assert.equal(x.text, "Me & you's\n<b> link");
  await assert.rejects(lookUp(yt, answer('<html>')), /lookNothing/);
  await assert.rejects(lookUp(yt, answer({}, false)), /lookNothing/);
  await assert.rejects(lookUp(yt, answer('null')), /lookNothing/);
  await assert.rejects(lookUp(yt, async () => { throw new Error('net::ERR'); }), /lookOffline/);
  for (const l of ['https://www.tiktok.com/@a/video/7639669641786163200', 'https://www.instagram.com/p/BsOGulcndj-/', 'https://www.youtube.com/@somebody', 'https://example.com/watch?v=1']) assert.ok(!canLookUp(readLink(l)), l);
});
test('links say whose they are when the address does', () => {
  const who = (l) => { const r = readLink(l); return r.account || r.community; };
  assert.equal(who('https://www.tiktok.com/@some.one_/video/7639669641786163200'), '@some.one_');
  assert.equal(who('https://x.com/i/status/1212092628029698048'), '');
  assert.equal(who('https://www.reddit.com/r/pics/comments/abc/x/'), 'r/pics');
  assert.equal(who('https://www.instagram.com/p/BsOGulcndj-/'), '');
});
test('the Windows user name stays out of reports', () => {
  const folder = (d) => analyzeFile({ SourceFile: `${d}/a.jpg`, 'File:System:Directory': cell(d) }, 'x');
  const r = folder('C:/Users/Jane Sample/Pictures');
  assert.doesNotMatch(JSON.stringify(r), /Jane/);
  assert.equal(r.tags[0].val, 'C:/Users/…/Pictures');
  assert.equal(folder('D:/Photos').tags[0].val, 'D:/Photos');
});
test('dates in file names', () => {
  assert.equal(dateInName('VID_20260514_091502.mp4'), '2026:05:14 09:15:02');
  assert.equal(dateInName('PXL_20260514_061502123.jpg'), '2026:05:14 06:15:02');
  assert.equal(dateInName('WhatsApp Image 2026-05-14 at 09.15.02.jpeg'), '2026:05:14 09:15:02');
  assert.equal(dateInName('photo_2026-05-14_09-15-02.jpg'), '2026:05:14 09:15:02');
  for (const n of ['IMG_4021.jpg', '7639669641786163200.mp4', '20261399.jpg', '463520991_1220145_n.jpg']) assert.equal(dateInName(n), '', n);
});
test('reading never changes the files', () => assert.equal(hash(), hashBefore));
