'use strict';
// Asks a platform what it tells everyone about a post, through the public embed service (oEmbed) it runs for that.
// Only platforms that offer one without an account are here. Errors are keys from texts.js.
const SERVICES = {
  YouTube: 'https://www.youtube.com/oembed?format=json&url=',
  Reddit: 'https://www.reddit.com/oembed?url=',
  'X (Twitter)': 'https://publish.x.com/oembed?omit_script=1&url=',
  Vimeo: 'https://vimeo.com/api/oembed.json?url=',
  Bluesky: 'https://embed.bsky.app/oembed?url=',
};
const MAX_TEXT = 1024 * 1024;
const MAX_PICTURE = 5 * 1024 * 1024;

const canLookUp = (link) => !!(link?.post && SERVICES[link.platform]);

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…' };
const decode = (s) => s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (all, dec, hex, name) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
  if (code) return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  return NAMED[name?.toLowerCase()] ?? all;
});
// The post's words sit in the first paragraph of the embed code. The result is only ever shown as text.
function words(html) {
  const p = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1];
  return p ? decode(p.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')).trim() : '';
}
const clip = (v, max) => { const s = typeof v === 'string' ? v.trim() : ''; return s.length > max ? `${s.slice(0, max)}…` : s; };

// The address without the tracking extras people paste along with it
function plainUrl(link) {
  const url = new URL(link.url);
  const video = url.searchParams.get('v');
  return `https://${url.hostname}${url.pathname}${link.platform === 'YouTube' && video ? `?v=${encodeURIComponent(video)}` : ''}`;
}

async function get(fetch, url, max) {
  let res;
  try { res = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(15000) }); } catch { throw new Error('lookOffline'); }
  if (!res.ok) throw new Error('lookNothing');
  const body = Buffer.from(await res.arrayBuffer().catch(() => { throw new Error('lookOffline'); }));
  if (body.length > max) throw new Error('lookNothing');
  return body;
}

// { title, text, account, page, seconds, picture }
async function lookUp(link, fetch) {
  if (!canLookUp(link)) throw new Error('lookNothing');
  let data;
  const body = await get(fetch, SERVICES[link.platform] + encodeURIComponent(plainUrl(link)), MAX_TEXT);
  try { data = JSON.parse(body.toString('utf8')); } catch { throw new Error('lookNothing'); }
  const out = {
    title: clip(data?.title, 500),
    text: clip(data?.description, 3000) || clip(words(typeof data?.html === 'string' ? data.html : ''), 3000),
    account: clip(data?.author_name, 200),
    page: /^https:\/\//.test(data?.author_url) ? clip(data.author_url, 300) : '',
    seconds: Number(data?.duration) || 0,
    picture: null,
  };
  if (!out.title && !out.text && !out.account) throw new Error('lookNothing');
  // No cover picture is no reason to lose the rest
  if (/^https:\/\//.test(data.thumbnail_url)) out.picture = await get(fetch, data.thumbnail_url, MAX_PICTURE).catch(() => null);
  return out;
}

module.exports = { canLookUp, lookUp, plainUrl };
