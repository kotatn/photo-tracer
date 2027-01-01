'use strict';
// Which site or app a file came through, and when a post was made. Pure text work: nothing here goes online.

// host: where its links live. word: how downloaders and apps tend to name the files.
const PLATFORMS = [
  { name: 'TikTok', host: /(^|\.)tiktok\.com$/, word: /tik[ _-]?tok|snaptik|ssstik|musicaldown/i },
  { name: 'Instagram', host: /(^|\.)(instagram\.com|cdninstagram\.com)$/, word: /instagram|snapinsta|saveinsta/i },
  { name: 'Facebook', host: /(^|\.)(facebook\.com|fb\.com|fb\.watch|fbcdn\.net)$/, word: /facebook|^FB_IMG_|fbdown/i },
  { name: 'Reddit', host: /(^|\.)(reddit\.com|redd\.it|redditmedia\.com)$/, word: /reddit|^RDT_|rapidsave/i },
  { name: 'YouTube', host: /(^|\.)(youtube\.com|youtu\.be)$/, word: /youtube|y2mate/i },
  { name: 'X (Twitter)', host: /(^|\.)(twitter\.com|x\.com|twimg\.com|t\.co)$/, word: /twitter|twimg|twitsave/i },
  { name: 'WhatsApp', host: /(^|\.)whatsapp\.(com|net)$/, word: /whatsapp|^(IMG|VID)-\d{8}-WA\d+/i },
  { name: 'Telegram', host: /(^|\.)(t\.me|telegram\.org)$/, word: /telegram|^(photo|video)_\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d/i },
  { name: 'Messenger', host: /(^|\.)messenger\.com$/, word: /^received_\d{8,}/i },
  { name: 'Snapchat', host: /(^|\.)snapchat\.com$/, word: /snapchat/i },
  { name: 'Discord', host: /(^|\.)(discord\.com|discordapp\.(com|net))$/, word: /discord/i },
  { name: 'LinkedIn', host: /(^|\.)(linkedin\.com|lnkd\.in)$/, word: /linkedin/i },
  { name: 'Bluesky', host: /(^|\.)bsky\.app$/, word: /bluesky|bsky/i },
  { name: 'Threads', host: /(^|\.)threads\.(net|com)$/, word: null },
  { name: 'Pinterest', host: /(^|\.)(pinterest\.[a-z.]+|pin\.it|pinimg\.com)$/, word: /pinterest/i },
  { name: 'Vimeo', host: /(^|\.)vimeo\.com$/, word: /vimeo/i },
  { name: 'Twitch', host: /(^|\.)twitch\.tv$/, word: /twitch/i },
];
const SHORT = /^(vm|vt)\.tiktok\.com$|^(fb\.watch|redd\.it|t\.co|lnkd\.in|pin\.it)$/;

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE32 = '234567abcdefghijklmnopqrstuvwxyz';
const number = (s, alphabet) => [...s].reduce((n, c) => n * BigInt(alphabet.length) + BigInt(alphabet.indexOf(c)), 0n);

// These sites build the time into the post's own number. Each entry: where the number is, and how to read it.
const CLOCKS = [
  ['TikTok', /\/(?:video|photo)\/(\d{18,20})/, (id) => Number(BigInt(id) >> 32n) * 1000],
  ['Instagram', /\/(?:p|reels?|tv)\/([\w-]{10,12})(?![\w-])/, (id) => Number(number(id, BASE64) >> 23n) + 1314220021721],
  ['X (Twitter)', /\/status(?:es)?\/(\d{15,20})/, (id) => Number(BigInt(id) >> 22n) + 1288834974657],
  ['Discord', /\/(?:channels\/(?:\d+|@me)\/\d+|attachments\/\d+)\/(\d{17,20})/, (id) => Number(BigInt(id) >> 22n) + 1420070400000],
  ['LinkedIn', /activity[:-](\d{19})/, (id) => Number(BigInt(id) >> 22n)],
  ['Bluesky', /\/post\/([2-7a-z]{13})(?![\w-])/, (id) => Number((number(id, BASE32) >> 10n) / 1000n)],
];
// A link to one post, not to somebody's page
const POST = /\/(video|videos|photo|p|reels?|tv|status|watch|shorts|comments|post|posts|clip|share)(\/|$)|^\/\d{6,}/;
const sane = (ms, now) => (ms > Date.UTC(2010, 0) && ms < now + 86400000 ? ms : null);

// Account or community, where the address itself says it
const WHO = {
  TikTok: /^\/@([\w.]+)/, 'X (Twitter)': /^\/(?!i\/)(\w{1,15})\/status/, Bluesky: /^\/profile\/([\w.:-]+)/,
  Instagram: /^\/(?!share\/)([\w.]+)\/(?:p|reels?|tv)\//, YouTube: /^\/@([\w.-]+)/, Reddit: /^\/(?:user|u)\/([\w-]+)/,
};

// { platform, url, posted, short, post, account, community } for a link of a known site, or null
function readLink(text, now = Date.now()) {
  let url;
  const s = String(text).trim();
  try { url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.toLowerCase();
  const platform = PLATFORMS.find((p) => p.host.test(host))?.name;
  if (!platform) return null;
  const clock = CLOCKS.find(([name]) => name === platform);
  const id = clock?.[1].exec(url.pathname)?.[1];
  const posted = id ? sane(clock[2](id), now) : null;
  const account = WHO[platform]?.exec(url.pathname)?.[1];
  const community = platform === 'Reddit' && /^\/r\/(\w+)/.exec(url.pathname)?.[1];
  return { platform, url: url.href, posted, account: account ? `@${account}` : '', community: community ? `r/${community}` : '', post: !!id || POST.test(url.pathname) || /^(youtu\.be|v\.redd\.it)$/.test(host), short: !posted && (SHORT.test(host) || (platform === 'TikTok' && url.pathname.startsWith('/t/'))) };
}

// A date in the file name, the way phones, WhatsApp and Telegram write it
function dateInName(name) {
  const m = /(?<!\d)((?:19|20)\d\d)([-_.]?)(0[1-9]|1[0-2])\2(0[1-9]|[12]\d|3[01])(?:(?:[-_ T]| at )?([01]\d|2[0-3])[-_.:]?([0-5]\d)[-_.:]?([0-5]\d)(?:\d{3})?)?(?!\d)/.exec(name);
  return m ? `${m[1]}:${m[3]}:${m[4]}${m[5] ? ` ${m[5]}:${m[6]}:${m[7]}` : ''}` : '';
}

// What the file says about the site it came through. sure: written inside the file, not just in its name.
function findPlatform(name, tags, links, now = Date.now()) {
  const hit = (test) => tags.find(test);
  const base = name.replace(/\.[^.]+$/, '');
  const inName = () => {
    const id = /(?<!\d)([67]\d{18})(?!\d)/.exec(base)?.[1];
    return id ? sane(Number(BigInt(id) >> 32n) * 1000, now) : null;
  };

  const tiktok = hit((t) => t.name === 'Comment' && /^vid:v[\da-z]{12,}$/i.test(t.val)) || hit((t) => /^(vid_?md5|aigc_?info)$/i.test(t.name));
  if (tiktok) return { platform: 'TikTok', sure: true, sign: `${tiktok.name}: ${tiktok.val}`, posted: inName() };
  for (const link of links) {
    const r = readLink(link, now);
    if (r?.post) return { platform: r.platform, sure: true, sign: link, posted: r.posted };
  }
  const meta = hit((t) => t.name === 'SpecialInstructions' && /^FBMD/.test(t.val));
  if (meta) return { platform: 'Facebook/Instagram', sure: true, sign: `${meta.name}: ${meta.val}`, posted: null };

  if (/^v[\da-f]{5}[a-z]{2}0000[\da-z]{20}$/.test(base)) return { platform: 'TikTok', sure: false, sign: name, posted: null };
  const named = PLATFORMS.find((p) => p.word?.test(base));
  if (named) return { platform: named.name, sure: false, sign: name, posted: named.name === 'TikTok' ? inName() : null };
  if (/^\d{6,}_\d{10,}_\d{10,}_[no]$/.test(base)) return { platform: 'Facebook/Instagram', sure: false, sign: name, posted: null };
  return null;
}

module.exports = { readLink, findPlatform, dateInName, PLATFORMS };
