'use strict';
const $ = (id) => document.getElementById(id);
// Everything that comes out of a file is untrusted, so it only ever goes in as text.
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter(Boolean));
  return node;
};
const ICONS = {
  photo: 'M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  folder: 'M3 6h6l2 2h10v11H3z',
  clean: 'M14 4l6 6-9 9H6l-3-3zM9 9l6 6M4 21h16',
  pdf: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  link: 'M10 14a4 4 0 0 0 5.7 0l3.1-3.1a4 4 0 0 0-5.7-5.7L11.7 6.6M14 10a4 4 0 0 0-5.7 0l-3.1 3.1a4 4 0 0 0 5.7 5.7l1.4-1.4',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  clear: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5',
};
const files = new Map();
let current = null;
let busy = false;
let brand;
let version;
let settings;
let strings = {};
const t = (key, vars = {}) => (strings[key] ?? key).replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k]) : all));
const many = (key, n, vars) => t(`${key}_${n === 1 ? 'one' : 'many'}`, { n, ...vars });

(async () => {
  ({ brand, settings, strings, version } = await api.boot());
  document.title = $('brand-name').textContent = brand.name;
  for (const b of document.querySelectorAll('[data-icon]')) {
    const holder = document.createElement('template');
    holder.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[b.dataset.icon]}"/></svg>`;
    b.prepend(holder.content);
  }
  $('open-files').onclick = $('empty-open').onclick = async () => take(await api.pickFiles());
  $('open-folder').onclick = async () => take(await api.pickFolder());
  $('copy-answer').onclick = () => copy(answerText(files.get(current)), 'copiedAnswer');
  $('copy-all').onclick = () => copy(allText(files.get(current)), 'copiedAll');
  $('clean').onclick = () => work('cleaning', async () => {
    const r = await api.clean(current);
    if (!r) return t('cleanCancelled');
    const bad = r.failed.map((f) => `${f.name}: ${f.reason}`).join(' ');
    const good = r.made.length ? many('cleaned', r.made.length, { name: r.made[0] }) : '';
    return [good, bad].filter(Boolean).join('  ');
  });
  $('pdf').onclick = () => work('reporting', async () => {
    const name = await api.report(current);
    return name ? t('reported', { name }) : t('reportCancelled');
  });
  $('clear').onclick = clearAll;
  $('tag-search').oninput = renderTags;
  api.onResults(receive);
  api.onProgress((p) => status(p.text));
  bindDrop();
  bindSettings();
  bindLink();
  applySettings();
  status(t('ready'));
})();

const status = (text) => { $('status').textContent = text; };

// Runs one long job at a time and always says how it ended
async function work(start, job) {
  if (busy) return;
  busy = true;
  renderAll();
  status(t(start));
  let end;
  try { end = await job(); } catch (err) { end = t('wentWrong', { why: err.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '') }); }
  busy = false;
  renderAll();
  status(end);
}

async function take(res) {
  if (!res) return;
  for (const f of res.added) {
    files.set(f.id, { ...f, data: null, error: null, thumb: null });
    api.preview(f.id, 128).then((url) => {
      const file = files.get(f.id);
      if (!file || !url) return;
      file.thumb = url;
      document.querySelector(`#files [data-id="${f.id}"] .ph`)?.replaceWith(el('img', { src: url, alt: '' }));
    }).catch(() => {});
  }
  const notes = [];
  if (!res.added.length) notes.push(t('nothingNew'));
  if (res.duplicates) notes.push(t('duplicates', { n: res.duplicates }));
  if (res.skipped) notes.push(t('skipped', { n: res.skipped }));
  if (res.limited) notes.push(t('limited', { n: res.max }));
  if (!res.added.length) { status(notes.join(' ')); return; }

  busy = true;
  const ids = res.added.map((f) => f.id);
  current = ids[0];
  renderAll();
  status(many('working', ids.length));
  try {
    await api.analyze(ids);
    const bad = ids.filter((id) => files.get(id)?.error).length;
    notes.unshift(many('done', ids.length - bad) + (bad ? ` ${t('failedCount', { n: bad })}` : ''));
  } catch (err) {
    notes.unshift(t('stopped', { why: err.message }));
  }
  busy = false;
  renderAll();
  status(notes.join(' '));
}

function receive({ results, done, total }) {
  for (const r of results) {
    const f = files.get(r.id);
    if (f) Object.assign(f, r.error ? { error: r.error } : { data: r });
  }
  status(t('progress', { n: done, total }));
  renderFiles();
  if (results.some((r) => r.id === current)) renderReport();
}

function clearAll() {
  api.forget(null);
  files.clear();
  current = null;
  $('tag-search').value = '';
  renderAll();
  status(t('cleared'));
}

function removeFile(id) {
  api.forget([id]);
  files.delete(id);
  if (current === id) current = files.keys().next().value || null;
  renderAll();
}

function show(id) {
  current = id;
  renderFiles();
  renderReport();
  $('page').scrollTop = 0;
}

function renderAll() {
  $('empty').hidden = files.size > 0;
  $('clear').disabled = busy || !files.size;
  $('open-files').disabled = $('open-folder').disabled = busy;
  renderFiles();
  renderReport();
}

function renderFiles() {
  $('file-count').textContent = files.size;
  $('files').replaceChildren(...[...files.values()].map((f) => {
    const li = el('li', { className: f.id === current ? 'on' : '' },
      el('button', { className: 'pick', title: f.path, onclick: () => show(f.id) },
        f.thumb ? el('img', { src: f.thumb, alt: '' }) : el('span', { className: 'ph' }),
        el('span', {}, el('b', { textContent: f.name }), el('small', { textContent: f.error ? t('unread') : f.data ? t('fields', { n: f.data.tags.length }) : t('reading'), className: f.error ? 'bad' : '' }))),
      el('button', { className: 'drop', textContent: '×', disabled: busy, title: t('remove'), ariaLabel: t('removeName', { name: f.name }), onclick: () => removeFile(f.id) }));
    li.dataset.id = f.id;
    return li;
  }));
}

function figure(load, caption) {
  const cap = el('figcaption', { textContent: caption });
  const box = el('figure', {}, el('div', { className: 'shot' }), cap);
  load.then((r) => {
    const url = r && (r.url || r);
    if (!url) { cap.textContent = t('noPreview', { what: caption }); return; }
    box.firstChild.replaceWith(el('img', { className: 'shot', src: url, alt: caption }));
    if (r.width) cap.textContent = `${caption}, ${r.width} × ${r.height}`;
  }).catch(() => { cap.textContent = t('noPreview', { what: caption }); });
  return box;
}

function renderReport() {
  const f = files.get(current);
  $('report').hidden = !f;
  $('clean').disabled = $('pdf').disabled = busy || !f?.data;
  $('copy-answer').hidden = $('copy-all').hidden = !f?.data;
  if (!f) return;
  const d = f.data;
  $('name').textContent = f.name;
  $('answer').textContent = d ? d.answer : f.error || t('reading');
  $('shots').replaceChildren(figure(api.preview(f.id, 640), t(d?.video ? 'video' : 'photo')), ...(d?.hidden ? [figure(api.embedded(f.id, d.hidden), t('hiddenPhoto'))] : []));
  $('findings').replaceChildren(...(d?.findings || []).map((x) => el('li', { className: x.level }, el('b', { textContent: x.title }), el('span', { textContent: x.body }))));
  $('groups').replaceChildren(...(d?.groups || []).map((g) => el('div', {}, el('h3', { textContent: g.title }),
    el('dl', {}, ...g.rows.flatMap((r) => [el('dt', { textContent: r.label }), el('dd', { textContent: r.val })])),
    g.id === 'gWhere' && d.gps ? el('button', { className: 'small', textContent: t('map'), title: t('mapHint'), onclick: () => api.map(f.id) }) : null)));
  $('related').replaceChildren();
  if (d) {
    api.related(f.id).then((list) => {
      if (current !== f.id) return;
      $('related').replaceChildren(...list.map((x) => el('li', {}, el('b', { textContent: x.title }), el('span', { textContent: x.body }))));
    });
  }
  renderTags();
}

function renderTags() {
  const all = files.get(current)?.data?.tags || [];
  const q = $('tag-search').value.trim().toLowerCase();
  const list = q ? all.filter((x) => [x.group, x.name, x.desc, x.val].some((v) => v.toLowerCase().includes(q))) : all;
  $('table-title').textContent = q ? t('allFiltered', { n: list.length, total: all.length }) : t('allCount', { n: all.length });
  $('tags').replaceChildren(...list.map((x) => el('tr', { title: x.key }, el('td', { textContent: x.desc }), el('td', { textContent: x.val }), el('td', { textContent: x.group }))));
  $('tags-empty').hidden = !!list.length || !q;
}

const answerText = (f) => [f.name, f.data.answer, ...f.data.findings.map((x) => `- ${x.title}: ${x.body}`)].join('\r\n');
const allText = (f) => [answerText(f),
  ...f.data.groups.map((g) => [`\r\n${g.title}`, ...g.rows.map((r) => `${r.label}: ${r.val.replace(/\n/g, ', ')}`)].join('\r\n')),
  `\r\n${t('all')}`, ...f.data.tags.map((x) => `[${x.group}] ${x.desc}: ${x.val}`)].join('\r\n');

async function copy(text, done) {
  try { await api.copy(text); status(t(done)); } catch { status(t('copyFailed')); }
}

function applySettings() {
  const color = brand.accents[settings.accent];
  document.documentElement.style.setProperty('--accent', `light-dark(${color.light}, ${color.dark})`);
  for (const n of document.querySelectorAll('[data-t]')) n.textContent = t(n.dataset.t);
  $('tag-search').placeholder = t('filterHint');
  $('toolbar').ariaLabel = t('tools');
  $('version').textContent = t('version', { v: version });
  $('swatches').replaceChildren(...Object.entries(brand.accents).map(([name, c]) => {
    const input = el('input', { type: 'radio', name: 'accent', value: name, checked: name === settings.accent });
    const label = el('label', { title: t(`accent_${name}`) }, input, el('span', { className: 'sr', textContent: t(`accent_${name}`) }));
    label.style.setProperty('--swatch', `light-dark(${c.light}, ${c.dark})`);
    return label;
  }));
  for (const input of $('settings').querySelectorAll('input')) input.checked = settings[input.name] === input.value;
  renderAll();
}

function bindSettings() {
  const box = $('settings');
  $('open-settings').onclick = () => box.showModal();
  $('close-settings').onclick = () => box.close();
  box.addEventListener('click', (e) => { if (e.target === box) box.close(); });
  box.addEventListener('change', async (e) => {
    const { name, value } = e.target;
    settings = await api.settings({ [name]: value });
    applySettings();
    // The colour buttons were just redrawn, so hand the keyboard back to the one in use
    box.querySelector(`input[name="${name}"]:checked`)?.focus();
  });
  addEventListener('keydown', (e) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey || document.querySelector('dialog[open]')) return;
    const key = { KeyO: 'open-files', Comma: 'open-settings' }[e.code];
    if (key) { e.preventDefault(); $(key).click(); }
    if (e.code === 'KeyF' && files.size) { e.preventDefault(); $('tag-search').focus(); }
  });
}

function bindLink() {
  const box = $('link');
  let asked = ''; // the link the results below belong to
  let turn = 0; // a late answer about an earlier link is dropped
  const list = (rows) => el('dl', {}, ...rows.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })]));
  const reset = () => { turn++; $('link-result').replaceChildren(); $('link-more').hidden = true; };
  $('open-link').onclick = () => { $('link-input').value = ''; reset(); box.showModal(); $('link-input').focus(); };
  $('link-input').oninput = reset;
  $('link-open').onclick = () => api.openPost(asked);
  $('link-look').onclick = async () => {
    const mine = ++turn;
    const line = el('p', { textContent: t('looking') });
    $('link-look').disabled = true;
    $('link-result').append(line);
    const r = await api.lookUp(asked);
    if (mine !== turn) return;
    if (r.error) { line.textContent = r.error; $('link-look').disabled = false; return; }
    line.replaceWith(el('h3', { textContent: t('publicTitle') }), ...(r.picture ? [el('img', { src: r.picture, alt: '' })] : []), list(r.rows));
    $('link-look').hidden = true;
  };
  $('close-link').onclick = () => box.close();
  box.addEventListener('click', (e) => { if (e.target === box) box.close(); });
  $('link-form').onsubmit = async (e) => {
    e.preventDefault();
    asked = $('link-input').value.trim();
    if (!asked) return;
    reset();
    const mine = turn;
    const r = await api.link(asked);
    if (mine !== turn) return;
    $('link-result').append(...(r.rows ? [list(r.rows)] : []), ...(r.note ? [el('p', { textContent: r.note })] : []));
    $('link-more').hidden = !r.canOpen;
    $('link-look').hidden = !r.canLook;
    $('link-look').disabled = false;
  };
}

function bindDrop() {
  let depth = 0;
  const over = (on) => document.body.classList.toggle('dragging', on);
  addEventListener('dragenter', (e) => { e.preventDefault(); depth++; over(!busy); });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) over(false); });
  addEventListener('drop', async (e) => {
    e.preventDefault();
    depth = 0;
    over(false);
    if (!busy && e.dataTransfer.files.length) take(await api.addDropped([...e.dataTransfer.files]));
  });
}
