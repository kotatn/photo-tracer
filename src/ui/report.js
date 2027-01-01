'use strict';
// Filled by the main process and printed to PDF. Photo data only ever goes in as text.
window.fill = async (d) => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, text, ...kids) => { const n = document.createElement(tag); if (text) n.textContent = text; n.append(...kids); return n; };
  const table = (rows, name) => { const t = el('table', '', ...rows.map((r) => el('tr', '', ...r.map((c) => el('td', c))))); if (name) t.className = name; return t; };
  $('name').textContent = d.name;
  $('made').textContent = d.made;
  $('answer').textContent = d.answer;
  if (d.picture) { $('picture').src = d.picture; await $('picture').decode().catch(() => {}); } else $('picture').remove();
  const notes = [...d.findings, ...d.related];
  $('body').append(
    ...(notes.length ? [el('h2', d.lookOut), el('ul', '', ...notes.map((x) => el('li', `${x.title}: ${x.body}`)))] : []),
    el('h2', d.basics), ...d.groups.flatMap((g) => [el('h3', g.title), table(g.rows.map((r) => [r.label, r.val]))]),
    el('h2', d.all), table(d.tags.map((t) => [t.desc, t.val, t.group]), 'full'),
  );
};
