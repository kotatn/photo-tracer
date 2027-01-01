'use strict';
// What one photo shares with the others that are open. Only strong evidence counts.
const { t } = require('../texts');
const SAME_SPOT_M = 100;

function metres(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

function names(list) {
  const shown = list.slice(0, 4).map((x) => x.name).join(', ');
  return list.length > 4 ? t('cMore', { names: shown, n: list.length - 4 }) : shown;
}

function compare(id, all) {
  const me = all.find((x) => x.id === id);
  if (!me) return [];
  const others = all.filter((x) => x.id !== id);
  const out = [];
  const say = (title, list) => { if (list.length) out.push({ title: t(title), body: names(list), ids: list.map((x) => x.id) }); };
  if (me.ids.camera) say('cCamera', others.filter((x) => x.ids.camera === me.ids.camera));
  if (me.gps) say('cSpot', others.filter((x) => x.gps && metres(me.gps, x.gps) <= SAME_SPOT_M));
  if (me.ids.origin) say('cOrigin', others.filter((x) => x.ids.origin === me.ids.origin));
  return out;
}

module.exports = { compare, metres };
