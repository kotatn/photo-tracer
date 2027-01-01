'use strict';
// One photo or video at a time. Pure logic: ExifTool JSON in; a short answer, readable groups and the full tag list out.

const { t } = require('../texts');
const { findPlatform, dateInName } = require('./platforms');

const HIDDEN_IMAGES = ['JpgFromRaw', 'PreviewImage', 'OtherImage', 'ThumbnailImage'];
const EDITORS = /photoshop|lightroom|gimp|snapseed|picsart|affinity|capture one|luminar|canva|pixelmator|paint\.net|facetune|vsco|darktable|rawtherapee|photopea|faceapp/i;
const AI_TOOLS = /midjourney|dall.?e|stable diffusion|firefly|comfyui|automatic1111|trainedAlgorithmicMedia/i;
const BINARY = /^\(Binary data (\d+) bytes, use -b option to extract\)$/;
const VIDEO_ID = /^vid:v[\da-z]{12,}$/i;
const SCHEMAS = /ns\.adobe\.com|w3\.org|purl\.org|iptc\.org|cipa\.jp|ns\.google\.com|schemas?\./i;

function toText(v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(toText).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function flatten(raw) {
  return Object.entries(raw).filter(([key]) => key !== 'SourceFile').map(([key, cell]) => {
    const parts = key.split(':');
    const name = parts.pop();
    const isObj = cell && typeof cell === 'object' && !Array.isArray(cell);
    const val = isObj ? cell.val : cell;
    return {
      key,
      name,
      family: parts[0] || '',
      group: parts.find((p, i) => i > 0 && !/^Copy\d+$/.test(p)) || parts[0] || '',
      desc: (isObj && cell.desc) || name,
      // Reports and copied text get shared, and the Windows user name is often a real one
      val: name === 'Directory' ? toText(val).replace(/^([a-z]:[\\/]users[\\/])[^\\/]+/i, '$1…') : toText(val),
      num: isObj && cell.num !== undefined ? cell.num : val,
    };
  });
}

const pad = (n) => String(n).padStart(2, '0');
// A moment in time, written the way ExifTool writes dates, in this computer's time zone
const localDate = (ms) => { const d = new Date(ms); return `${d.getFullYear()}:${pad(d.getMonth() + 1)}:${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const isBlank = (s) => !s || !s.trim() || /^(unknown|none|n\/a|null|undefined|0+|-+)$/i.test(s.trim());
const norm = (s) => s.trim().toLowerCase();
const unique = (list) => [...new Map(list.filter((s) => !isBlank(s)).map((s) => [norm(s), s.trim()])).values()];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FAMILIES = ['EXIF', 'MakerNotes', 'XMP', 'IPTC', 'Photoshop', '*', 'File', 'Composite', 'ExifTool'];
const order = (t) => (FAMILIES.includes(t.family) ? FAMILIES.indexOf(t.family) : FAMILIES.indexOf('*'));

function parseDate(s) {
  const m = /^(\d{4}):(\d\d):(\d\d)(?:[ T](\d\d):(\d\d)(?::(\d\d))?)?/.exec(s || '');
  if (!m || +m[1] < 1826 || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return null;
  // 05/06 means two different days around the world, so the month is spelled out
  const day = `${+m[3]} ${MONTHS[m[2] - 1]} ${m[1]}`;
  return {
    day,
    time: m[4] ? `${m[4]}:${m[5]}` : '',
    full: `${day}${m[4] ? ` ${m[4]}:${m[5]}${m[6] ? ':' + m[6] : ''}` : ''}`,
    // Compared only against other local times, so treating it as UTC is fine.
    ms: Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)),
  };
}

// "OLYMPUS OPTICAL CO.,LTD" + "C2000Z" -> "OLYMPUS C2000Z"; "EASTMAN KODAK COMPANY" + "KODAK DX4900" -> "KODAK DX4900"
function deviceName(make, model) {
  if (!make || !model) return model || make;
  const brand = make.replace(/[,.]/g, ' ').replace(/\b(corporation|corp|co|ltd|inc|company|electric|optical|imaging|computer|camera|general)\b/gi, ' ').replace(/\s+/g, ' ').trim() || make;
  const known = norm(brand).split(' ').some((w) => w.length > 1 && norm(model).includes(w));
  return known ? model : `${brand} ${model}`;
}

// 75.4 -> "1:15"
function length(value) {
  const s = Math.round(Number(value));
  if (!(Number(value) > 0)) return '';
  if (s < 60) return t('seconds', { s: +Number(value).toFixed(1) });
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${h ? pad(Math.floor(s / 60) % 60) : Math.floor(s / 60)}:${pad(s % 60)}`;
}

// bigCity: a second look-up that only knows large cities, so a photo from a suburb can name the city people know
function analyzeFile(raw, id, { bigCity = null, now = Date.now() } = {}) {
  const tags = flatten(raw);
  // ICC profiles name whoever made the colour profile, not the photographer.
  const own = tags.filter((x) => x.family !== 'ICC_Profile');
  const find = (names, families) => {
    for (const n of [].concat(names)) {
      const hit = own.find((t) => t.name === n && !isBlank(t.val) && (!families || families.includes(t.family)));
      if (hit) return hit;
    }
    return null;
  };
  const text = (names, families) => (find(names, families) || { val: '' }).val.trim();
  const every = (...names) => unique(own.filter((t) => names.includes(t.name)).map((t) => t.val));
  const findings = [];
  const flag = (level, key, body) => findings.push({ level, id: key, title: t(key), body });

  const name = (raw.SourceFile || '').split(/[\\/]/).pop();
  const video = /^video\//.test(text('MIMEType'));

  // With what
  const make = text(['Make', 'AndroidMake']);
  const model = text(['Model', 'AndroidModel']);
  const device = deviceName(make, model);

  // When. A video container also notes when the file was written, in UTC. Only next to a device does that mean "filmed".
  const shotAt = parseDate(video ? text('CreationDate') || text('DateTimeOriginal', ['EXIF', 'XMP', 'MakerNotes', 'QuickTime', 'RIFF', 'H264'])
    : text('DateTimeOriginal', ['EXIF', 'XMP', 'MakerNotes']) || text('CreateDate', ['EXIF', 'XMP', 'QuickTime']));
  const container = video && !shotAt ? parseDate(text(['CreateDate', 'CreationDate', 'DateTimeOriginal'])) : null;
  const stamp = container && container.ms > Date.UTC(1970, 0, 2) ? { ...container, time: container.time && `${container.time} UTC`, full: `${container.full} UTC` } : null;
  const taken = shotAt || (device ? stamp : null);
  const made = taken ? null : stamp;
  const inName = parseDate(dateInName(name));
  const changed = parseDate(text('ModifyDate', ['EXIF', 'XMP']));
  const gpsTime = parseDate(text(['GPSDateTime', 'GPSDateStamp']));
  // A gap of whole hours or half hours within a day is a time zone, not an edit
  const gap = taken && changed ? Math.abs(changed.ms - taken.ms) : 0;
  const zoneOnly = gap <= 14 * 3600000 && gap % 1800000 === 0;
  const rewritten = gap > 60000 && !zoneOnly;
  if (taken && taken.ms > now + 86400000) flag('warn', 'fFuture', t('fFutureB', { day: taken.day }));
  if (taken && gpsTime && Math.abs(gpsTime.ms - taken.ms) > 38 * 3600000) {
    flag('warn', 'fClock', t('fClockB', { gps: gpsTime.day, camera: taken.day }));
  }

  // Where. 0,0 is what broken GPS writes, so it is reported and not trusted.
  const coord = (name) => {
    const t = tags.find((x) => x.name === name && x.family === 'Composite');
    return t && t.num !== '' && Number.isFinite(Number(t.num)) ? Number(t.num) : null;
  };
  const lat = coord('GPSLatitude');
  const lon = coord('GPSLongitude');
  let gps = null;
  if (lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
    if (lat === 0 && lon === 0) flag('warn', 'fNull', t('fNullB'));
    else gps = { lat, lon };
  }
  const point = gps ? `${lat.toFixed(6)}, ${lon.toFixed(6)}` : '';
  const code = text('GeolocationCountryCode');
  const nearest = gps ? text('GeolocationCity') : '';
  const big = gps && bigCity && bigCity.code === code ? bigCity.name : '';
  const city = big || nearest;
  const country = gps ? text('GeolocationCountry') : '';
  const written = every('Sub-location', 'Location', 'City', 'State', 'Province-State', 'Country', 'Country-PrimaryLocationName').join(', ');
  if (gps) flag('warn', 'fPlace', t('fPlaceB'));

  const serial = text(['SerialNumber', 'BodySerialNumber', 'CameraSerialNumber', 'InternalSerialNumber']);
  if (serial) flag('info', 'fSerial', t('fSerialB', { serial }));

  // Who
  const creators = every('Artist', 'Creator', 'By-line', 'XPAuthor', 'Author');
  const owners = every('OwnerName', 'CameraOwnerName');
  const people = every('PersonInImage', 'RegionName', 'RegionPersonDisplayName');
  const contacts = [];
  for (const t of own) {
    if (['File', 'System', 'ExifTool', 'Composite'].includes(t.family) && t.name !== 'Comment') continue;
    contacts.push(...(t.val.match(/[\w.+-]+@[\w-]+\.[\w.-]*[a-z]{2,}/gi) || []));
    contacts.push(...(t.val.match(/https?:\/\/[^\s"'<>,)]+/gi) || []).filter((u) => !SCHEMAS.test(u)));
  }

  // Where it has been since
  const links = unique(contacts).filter((c) => /^https?:/i.test(c));
  // Downloaders write the post's address into a video. In a photo a link is more likely the creator's own page.
  const via = findPlatform(name, own, video ? links : [], now);
  const posted = via?.posted ? parseDate(localDate(via.posted)) : null;
  if (via) flag('info', via.sure ? 'fVia' : 'fViaName', t(via.sure ? 'fViaB' : 'fViaNameB', { what: via.sign.slice(0, 160) }));
  else if (video && every('HandlerDescription').some((s) => /produced by Google/i.test(s))) flag('info', 'fGoogle', t('fGoogleB'));

  // Edits
  const software = every('Software', 'CreatorTool', 'HistorySoftwareAgent', 'ProcessingSoftware', 'OriginatingProgram', 'ClaimGeneratorInfoName');
  if (text('AndroidVersion')) software.push(`Android ${text('AndroidVersion')}`);
  const editor = software.find((s) => EDITORS.test(s));
  const label = own.find((x) => /^aigc_?info$/i.test(x.name) && /"aigc_label_type"\s*:\s*"?[1-9]/.test(x.val));
  const ai = [...software, ...every('DigitalSourceType', 'ActionsDigitalSourceType', 'Parameters')].find((s) => AI_TOOLS.test(s)) || label?.val;
  if (rewritten) flag('warn', 'fChanged', t('fChangedB', { taken: taken.full, changed: changed.full }));
  if (editor) flag('warn', 'fEditor', t('fFound', { what: editor }));
  if (ai) flag('warn', 'fAi', t('fFound', { what: ai.slice(0, 120) }));

  // File
  const hidden = HIDDEN_IMAGES.find((n) => find(n)) || null;
  if (hidden) flag('info', 'fHidden', t('fHiddenB'));
  const ext = (/\.([^.\\/]+)$/.exec(raw.SourceFile || '') || [, ''])[1].toLowerCase();
  const real = text('FileTypeExtension').toLowerCase();
  const same = (a, b) => a === b || [['jpg', 'jpeg', 'jpe', 'jfif'], ['tif', 'tiff', 'dng', 'nef', 'arw', 'cr2'], ['heic', 'heif', 'hif'], ['mp4', 'm4v', 'mov', 'qt', '3gp', '3g2', 'f4v'], ['mts', 'm2ts'], ['mpg', 'mpeg', 'vob'], ['wmv', 'asf'], ['mkv', 'webm']].some((g) => g.includes(a) && g.includes(b));
  if (ext && real && !same(ext, real)) flag('warn', 'fExt', t('fExtB', { ext, real: real.toUpperCase() }));
  const error = tags.find((t) => t.name === 'Error');
  const warning = tags.find((t) => t.name === 'Warning');
  if (error) flag('error', 'fError', error.val);
  // Minor notes and failed city look-ups are ExifTool talking to itself
  if (warning && !/^\[minor\]|geolocation/i.test(warning.val)) flag('info', 'fNote', warning.val);

  const bare = !error && !video && tags.filter((t) => ['EXIF', 'XMP', 'IPTC', 'MakerNotes'].includes(t.family)).length < 5;

  // The short answer
  const answer = [];
  const say = (key, vars) => answer.push(t(key, vars));
  if (error) say('aBroken');
  const shot = [
    taken && t(taken.time ? 'aOnAt' : 'aOn', taken),
    device && t('aWith', { device }),
    city && t(country ? 'aNearCountry' : 'aNear', { city, country }),
  ].filter(Boolean);
  if (shot.length) say(taken || device || !video ? 'aTaken' : 'aSpot', { parts: shot.join(', ') });
  if (via) say(via.sure ? 'aVia' : 'aViaName', { platform: via.platform });
  if (posted) say('aPosted', posted);
  if (made) say(made.time ? 'aMadeAt' : 'aMade', made);
  if (!taken && inName) say('aInName', inName);
  if (gps && !city) say('aPoint', { point });
  if (!gps && written) say('aWritten', { place: written });
  if (creators.length) say('aCreator', { who: creators.join(', ') });
  if (people.length) say('aPeople', { who: people.join(', ') });
  if (ai) say('aAi');
  if (editor) say(rewritten ? 'aEditedOn' : 'aEdited', { app: editor, day: changed?.day });
  else if (rewritten) say('aChanged', { day: changed.day });
  if ((bare || (video && !error)) && !answer.length) say(video ? 'aBareVideo' : 'aBare');
  else {
    const missing = [!taken && t('mDate'), !device && t('mDevice'), !gps && !written && t('mPlace')].filter(Boolean);
    if (missing.length) say('aMissing', { what: missing.join(', ') });
  }

  const rate = Number(find(['VideoFrameRate', 'FrameRate'])?.num) || 0;
  const wrap = (key, name, value) => (value ? t(key, { [name]: value }) : '');
  const altitude = gps ? text('GPSAltitude', ['Composite']) : '';
  const height = /^(.*) (Above|Below) Sea Level$/.exec(altitude);
  const groups = [
    ['gWhen', [['rTaken', taken?.full], ['rChanged', changed?.full], ['rZone', text(['OffsetTimeOriginal', 'OffsetTime'])], ['rGpsTime', gpsTime?.full], ['rPosted', posted?.full], ['rMade', made?.full], ['rInName', inName?.full]]],
    ['gWhere', [['rCoords', point], ['rCity', city], ['rNearest', nearest !== city && nearest], ['rDistance', nearest && text('GeolocationDistance')], ['rRegion', gps && text('GeolocationRegion')], ['rCountry', country],
      ['rAltitude', height ? t(height[2].toLowerCase(), { m: height[1] }) : altitude], ['rDirection', text('GPSImgDirection') && `${text('GPSImgDirection')}°`], ['rWritten', written]]],
    ['gWith', [['rDevice', device], ['rSerial', serial], ['rLens', text(['LensModel', 'LensID', 'Lens'])], ['rLensSerial', text('LensSerialNumber')]]],
    ['gVideo', video ? [['rDuration', length(find('Duration')?.num)], ['rFps', rate && t('fps', { n: +rate.toFixed(2) })], ['rCodec', every('CompressorName', 'CompressorID', 'VideoCodecID', 'VideoCodec', 'VideoCodecName').join(', ')], ['rAudio', every('AudioFormat', 'AudioCodecID', 'AudioCodec', 'AudioCodecName').join(', ')],
      ['rBitrate', text('AvgBitrate')], ['rEncoder', every('Encoder', 'EncodingTool', 'MuxingApp', 'WritingApp').join('\n')]] : []],
    ['gVia', [['rPlatform', via?.platform], ['rSign', via?.sign]]],
    ['gShot', [['rShutter', wrap('seconds', 's', text('ExposureTime'))], ['rAperture', text('FNumber') && `f/${text('FNumber')}`], ['rIso', text('ISO')], ['rFocal', text('FocalLength')], ['rFlash', text('Flash')]]],
    ['gWho', [['rCreator', creators.join(', ')], ['rOwner', owners.join(', ')], ['rPeople', people.join(', ')], ['rCopyright', every('Copyright', 'CopyrightNotice', 'Rights').join(', ')], ['rContacts', unique(contacts).join('\n')]]],
    ['gEdit', [['rSoftware', software.join('\n')], ['rOrigin', text(['OriginalDocumentID', 'DocumentID'])]]],
    ['gText', [['rTitle', every('Title', 'ObjectName', 'Headline', 'XPTitle').join('\n')], ['rDescription', every('Description', 'LongDescription', 'ImageDescription', 'Caption-Abstract').join('\n')], ['rKeywords', every('Keywords', 'Subject', 'XPKeywords').join(', ')], ['rComments', every('UserComment', 'XPComment', 'Comment').join('\n')]]],
    ['gFile', [['rType', text('FileType')], ['rSize', text('ImageSize').replace('x', ' × ')], ['rWeight', text('FileSize')], ['rFolder', tags.find((x) => x.name === 'Directory')?.val]]],
  ].map(([key, rows]) => ({ id: key, title: t(key), rows: rows.filter(([, v]) => v).map(([k, val]) => ({ id: k, label: t(k), val })) })).filter((g) => g.rows.length);

  const rank = { error: 0, warn: 1, info: 2 };
  return {
    id, video, answer: answer.join(' '), findings: findings.sort((a, b) => rank[a.level] - rank[b.level]), groups, gps, hidden,
    ids: { camera: serial ? `${norm(device)}|${norm(serial)}` : '', origin: norm(text(['OriginalDocumentID', 'DocumentID']) || every('Comment').find((c) => VIDEO_ID.test(c)) || '') },
    // What the photo itself says comes first; what the file system or ExifTool adds comes last
    tags: [...tags].sort((a, b) => order(a) - order(b)).map(({ key, family, group, name, desc, val }) => ({ key, group: ['Composite', 'ExifTool'].includes(family) ? t('calculated') : group, name, desc, val: val.replace(BINARY, (_all, n) => t('binary', { n })) })),
  };
}

module.exports = { analyzeFile, parseDate, length };
