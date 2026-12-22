/* Engineering Archive — Watched folders: adding, rules per folder, the watch page.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// ---------------------------------------------------------------- watched folders
// A section heading with "tick all / untick all" on the right.
function ruleHead(label, all, none) {
  return h('div', { class: 'rule-head' }, h('span', { class: 'field-label', text: label }),
    h('span', { class: 'inline rule-bulk' },
      h('button', { class: 'btn btn-small', type: 'button', onclick: all }, L('全選', 'All')),
      h('button', { class: 'btn btn-small', type: 'button', onclick: none }, L('全不選', 'None'))));
}
// "Only the files lying in this folder": stored as the subfolder "*", which also covers subfolders made later.
function topOnlyBox(get, set) {
  return h('label', { class: 'check rule-top' }, h('input', { type: 'checkbox', checked: get(), onchange: (e) => set(e.target.checked) }),
    h('span', { text: L('只收直接放在這個資料夾裡的檔案，子資料夾都不收（包括以後新建的）', 'Only files lying directly in this folder; no subfolders (including ones made later)') }));
}
// What a watched folder leaves out: subfolders (any depth) and file types, chosen from the folder's layout.
function ruleEditor(layout, rules = {}, opts = {}) {
  const offDirs = new Set(rules.exclude_dirs || []), offExts = new Set(rules.exclude_exts || []);
  let topOnly = offDirs.delete('*');
  const under = (dir, top) => dir === top || dir.startsWith(top + '/');
  const dirs = new Map();          // dir -> files inside it, counting subfolders
  for (const it of layout) {
    if (!it.dir) continue;
    const parts = it.dir.split('/');
    for (let i = 1; i <= parts.length; i++) { const d = parts.slice(0, i).join('/'); dirs.set(d, (dirs.get(d) || 0) + it.count); }
  }
  const exts = new Map();
  for (const it of layout) exts.set(it.ext || '', (exts.get(it.ext || '') || 0) + it.count);
  const total = layout.reduce((n, it) => n + it.count, 0);
  const blocked = (d) => !!d && (topOnly || [...offDirs].some((x) => under(d, x)));
  const summary = h('p', { class: 'rule-sum' });
  const tree = h('div', { class: 'rule-tree' });
  const types = h('div', { class: 'pick-list' });
  const names = [...dirs.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const shown = names.filter((d) => d.split('/').length <= 4).slice(0, 400);
  const draw = () => {
    const out = (it) => (it.dir && blocked(it.dir)) || offExts.has(it.ext || '');
    const kept = layout.reduce((n, it) => n + (out(it) ? 0 : it.count), 0);
    const since = opts.since ? opts.since() : null;          // null: every existing file; '9999': none; else YYYY-MM-DD
    const now = since ? layout.reduce((n, it) => n + (!out(it) && (it.day || '') >= since ? it.count : 0), 0) : kept;
    summary.textContent = since
      ? L(`排除後有 ${kept} 份；其中現在就收進收件匣的 ${now} 份，其餘 ${kept - now} 份記為「略過的舊檔案」（之後可以補收）。`, `${kept} files after exclusions; ${now} go to the inbox now, ${kept - now} are noted as old files (you can collect them later).`)
      : L(`會收錄 ${kept} 份，排除 ${total - kept} 份。`, `${kept} files will be collected, ${total - kept} left out.`);
    fill(tree, ...(shown.length ? shown.map((d) => {
      const depth = d.split('/').length, parentOff = topOnly || [...offDirs].some((x) => x !== d && under(d, x));
      const box = h('input', { type: 'checkbox', checked: !blocked(d), disabled: parentOff,
        onchange: (e) => { if (e.target.checked) offDirs.delete(d); else { [...offDirs].filter((x) => under(x, d)).forEach((x) => offDirs.delete(x)); offDirs.add(d); } draw(); } });
      return h('label', { class: 'check rule-row' + (parentOff ? ' rule-off' : ''), 'data-depth': String(Math.min(depth, 4)) }, box,
        h('span', { class: 'rule-name', text: d.split('/').pop() }), h('span', { class: 'hint', text: String(dirs.get(d)) }));
    }) : [h('p', { class: 'hint', text: L('這個資料夾沒有子資料夾。', 'This folder has no subfolders.') })]),
    ...(names.length > shown.length ? [h('p', { class: 'hint', text: L('更深或更多的子資料夾沒有列出，會跟著上層一起收錄或排除。', 'Deeper or further subfolders follow their parent.') })] : []));
    fill(types, ...[...exts].sort((a, b) => b[1] - a[1]).map(([e, n]) => h('button', {
      class: 'chip opt' + (offExts.has(e) ? '' : ' opt-on'), type: 'button', 'aria-pressed': String(!offExts.has(e)),
      onclick: () => { if (offExts.has(e)) offExts.delete(e); else offExts.add(e); draw(); } }, (e || L('（無副檔名）', '(none)')) + ' · ' + n)));
  };
  draw();
  const tops = names.filter((d) => !d.includes('/'));
  const el = h('div', { class: 'stack rules' },
    topOnlyBox(() => topOnly, (v) => { topOnly = v; draw(); }),
    ruleHead(L('子資料夾（取消勾選就不收錄，含其下所有資料夾）', 'Subfolders (untick to leave out, with everything below)'),
      () => { topOnly = false; offDirs.clear(); draw(); el.querySelector('.rule-top input').checked = false; },
      () => { offDirs.clear(); tops.forEach((d) => offDirs.add(d)); draw(); }), tree,
    ruleHead(L('檔案類型（點一下切換；暗色的不收錄）', 'File types (click to toggle; dimmed ones are left out)'),
      () => { offExts.clear(); draw(); }, () => { exts.forEach((n, e) => offExts.add(e)); draw(); }), types);
  return { el, summary, refresh: draw, value: () => {
    const top = [...offDirs].filter((d) => ![...offDirs].some((x) => x !== d && under(d, x)));
    return { exclude_dirs: topOnly ? ['*'] : top, exclude_exts: [...offExts].filter((e) => e) };
  } };
}
// Files of clearly different kinds going into one card: ask whether to keep them together or split them.
const FAMILIES = [['slides', ['ppt', 'pptx', 'pptm', 'ppsx'], '簡報', 'Slides'], ['pdf', ['pdf'], 'PDF', 'PDF'],
  ['sheets', ['xls', 'xlsx', 'xlsm', 'csv', 'tsv'], '試算表／數據', 'Sheets & data'], ['docs', ['doc', 'docx'], 'Word 文件', 'Word'],
  ['images', ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'tif', 'tiff'], '圖片', 'Pictures'], ['text', ['txt', 'md', 'log', 'tex'], '文字檔', 'Text']];
function familyOf(path) {
  const ext = (path.split('.').pop() || '').toLowerCase();
  const f = FAMILIES.find((x) => x[1].includes(ext));
  return f ? { key: f[0], label: L(f[2], f[3]) } : { key: 'other:' + ext, label: ext ? ext.toUpperCase() : L('其他', 'Other') };
}
function familyGroups(files) {
  const groups = new Map();
  for (const f of files) { const fam = familyOf(f); if (!groups.has(fam.key)) groups.set(fam.key, { label: fam.label, files: [] }); groups.get(fam.key).files.push(f); }
  return [...groups.values()];
}
// Returns 'one', 'type', 'each', or null (cancelled).
async function mixedTypes(files) {
  const groups = familyGroups(files);
  if (groups.length < 2 || files.length < 2) return 'one';
  const body = h('div', { class: 'stack' },
    h('p', { text: L('這些檔案的類型不同，放在同一張卡片可能不好分類：', 'These files are of different kinds, which can make one card hard to classify:') }),
    h('div', { class: 'chips' }, groups.map((g) => h('span', { class: 'tag', text: `${g.label} · ${g.files.length}` }))),
    h('p', { class: 'hint', text: L('「依類型各建一張」會把同類的檔案放在同一張卡片；「每個各一張」每份檔案各自一張。分開後可以各自加分類和標籤。', '“One card per kind” groups files of the same kind; “one card each” makes a card per file. Each can then be classified on its own.') }));
  return dialog(L('要分開成不同卡片嗎？', 'Split into separate cards?'), body, [
    { label: L('取消', 'Cancel'), value: null },
    { label: L('照樣建成一張', 'Keep as one card'), value: 'one' },
    { label: L('每個各一張', 'One card each'), value: 'each' },
    { label: L(`依類型各建一張（${groups.length} 張）`, `One card per kind (${groups.length})`), value: 'type', primary: true },
  ], { wide: true });
}
async function makeSplitCards(files, how, baseTitle) {
  await guard(async () => {
    const items = how === 'each' ? files.map((p) => ({ path: p }))
      : familyGroups(files).map((g) => (g.files.length === 1 ? { path: g.files[0] } : { paths: g.files, title: (baseTitle ? baseTitle + ' · ' : '') + g.label }));
    const r = await api('/api/intake/cards', { items, state: 'unclassified' });
    await loadOverview(); await loadCards(); renderAll();
    toast(L(`已建立 ${r.made} 張卡片，放在收件匣。`, `${r.made} cards created in the inbox.`) + (r.failed.length ? L(`${r.failed.length} 個失敗。`, ` ${r.failed.length} failed.`) : ''));
  });
}
// The folder's files as a tree to tick: untick a folder to leave it out for good, a single file to skip it this time,
// and toggle file types. Counts follow every choice. Falls back to ruleEditor when the folder is too big to list.
function watchTree(p, since) {
  const files = (p.files || []).map((f) => {
    const i = f.rel.lastIndexOf('/');
    return { rel: f.rel, dir: i > 0 ? f.rel.slice(0, i) : '', name: f.rel.slice(i + 1), ext: ((f.rel.match(/\.[^./]+$/) || [''])[0]).toLowerCase(), day: f.day || '' };
  });
  const offDirs = new Set(), offExts = new Set(), skip = new Set(), open = new Set();
  let topOnly = false;
  const under = (d, top) => d === top || d.startsWith(top + '/');
  const blocked = (d) => !!d && (topOnly || [...offDirs].some((x) => under(d, x)));
  const kids = new Map();
  const node = (d) => { if (!kids.has(d)) kids.set(d, { dirs: new Set(), files: [] }); return kids.get(d); };
  node('');
  for (const f of files) {
    node(f.dir).files.push(f);
    let d = f.dir;
    while (d) { const i = d.lastIndexOf('/'), up = i > 0 ? d.slice(0, i) : ''; node(up).dirs.add(d); node(d); d = up; }
  }
  if (files.length <= 60) node('').dirs.forEach((d) => open.add(d));
  const state = (f) => {
    if (blocked(f.dir) || offExts.has(f.ext)) return 'out';
    const s = since();
    if (skip.has(f.rel) || (s && f.day < s)) return 'skip';
    return 'in';
  };
  const box = h('div', { class: 'rule-tree watch-tree' });
  const types = h('div', { class: 'pick-list' });
  const counts = { in: 0, skip: 0, out: 0 };
  const sort = (a, b) => a.localeCompare(b, undefined, { numeric: true });
  const draw = () => {
    const per = new Map();
    counts.in = counts.skip = counts.out = 0;
    for (const f of files) {
      const s = state(f); counts[s] += 1;
      let d = f.dir;
      for (;;) { const c = per.get(d) || { in: 0, all: 0 }; c.all += 1; if (s === 'in') c.in += 1; per.set(d, c); if (!d) break; const i = d.lastIndexOf('/'); d = i > 0 ? d.slice(0, i) : ''; }
    }
    const rows = [];
    const walk = (d, depth) => {
      const n = node(d);
      for (const sub of [...n.dirs].sort(sort)) {
        const c = per.get(sub) || { in: 0, all: 0 }, parentOff = topOnly || blocked(d), has = node(sub).dirs.size || node(sub).files.length;
        rows.push(h('div', { class: 'tree-row tree-dir', 'data-depth': String(Math.min(depth, 6)) },
          has ? h('button', { class: 'folder-caret', type: 'button', onclick: () => { if (open.has(sub)) open.delete(sub); else open.add(sub); draw(); } }, open.has(sub) ? '▾' : '▸') : h('span', { class: 'folder-caret' }),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !blocked(sub), disabled: parentOff,
            onchange: (e) => { if (e.target.checked) offDirs.delete(sub); else { [...offDirs].filter((x) => under(x, sub)).forEach((x) => offDirs.delete(x)); offDirs.add(sub); } draw(); } }),
          h('span', { class: 'rule-name', text: sub.split('/').pop() + '/' })),
          h('span', { class: 'hint tree-count', text: blocked(sub) ? L('不收', 'left out') : `${c.in}/${c.all}` })));
        if (open.has(sub)) walk(sub, depth + 1);
      }
      for (const f of n.files.slice().sort((a, b) => sort(a.name, b.name))) {
        const s = state(f), forced = blocked(f.dir) || offExts.has(f.ext) || (since() && f.day < since());
        rows.push(h('div', { class: 'tree-row tree-file' + (s !== 'in' ? ' rule-off' : ''), 'data-depth': String(Math.min(depth, 6)) },
          h('span', { class: 'folder-caret' }),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s === 'in', disabled: !!forced,
            onchange: (e) => { if (e.target.checked) skip.delete(f.rel); else skip.add(f.rel); draw(); } }),
          h('span', { class: 'rule-name', text: f.name })),
          h('span', { class: 'hint tree-count', text: (s === 'skip' && !skip.has(f.rel) ? L('舊檔 · ', 'old · ') : '') + f.day })));
      }
    };
    walk('', 1);
    fill(box, ...(rows.length ? rows : [h('p', { class: 'hint', text: L('資料夾是空的。', 'The folder is empty.') })]));
    const exts = new Map();
    for (const f of files) exts.set(f.ext, (exts.get(f.ext) || 0) + 1);
    fill(types, ...[...exts].sort((a, b) => b[1] - a[1]).map(([e, n]) => h('button', {
      class: 'chip opt' + (offExts.has(e) ? '' : ' opt-on'), type: 'button', 'aria-pressed': String(!offExts.has(e)),
      onclick: () => { if (offExts.has(e)) offExts.delete(e); else offExts.add(e); draw(); if (tree.onchange) tree.onchange(); } }, (e || L('（無副檔名）', '(none)')) + ' · ' + n)));
    if (tree.onchange) tree.onchange();
  };
  const changed = () => { draw(); if (tree.onchange) tree.onchange(); };
  const topBox = topOnlyBox(() => topOnly, (v) => { topOnly = v; changed(); });
  const tree = {
    el: h('div', { class: 'stack rules' },
      topBox,
      ruleHead(L('資料夾和檔案（取消勾選資料夾＝以後都不收；取消勾選檔案＝這份先不收，之後可在「略過的舊檔案」補收）', 'Folders and files (untick a folder to leave it out for good; untick a file to skip it for now — collect it later under “Old files left out”)'),
        () => { topOnly = false; topBox.querySelector('input').checked = false; offDirs.clear(); skip.clear(); changed(); },
        () => { offDirs.clear(); node('').dirs.forEach((d) => offDirs.add(d)); node('').files.forEach((f) => skip.add(f.rel)); changed(); }), box,
      ruleHead(L('檔案類型（點一下切換；暗色的不收錄）', 'File types (click to toggle; dimmed ones are left out)'),
        () => { offExts.clear(); changed(); }, () => { files.forEach((f) => offExts.add(f.ext)); changed(); }), types),
    counts, refresh: draw, onchange: null,
    value: () => ({ exclude_dirs: topOnly ? ['*'] : [...offDirs].filter((d) => ![...offDirs].some((x) => x !== d && under(d, x))), exclude_exts: [...offExts].filter((e) => e),
      skip_files: [...skip].filter((r) => { const f = files.find((x) => x.rel === r); return f && state(f) === 'skip'; }) }),
  };
  draw();
  return tree;
}
// Folder trees too big to list file by file (over 5000 files): folders and types only.
function bigTree(p, since) {
  const r = ruleEditor(p.layout || [], {}, { since });
  const t = { el: h('div', { class: 'stack' }, h('p', { class: 'hint', text: L('檔案太多，不逐一列出；可以排除子資料夾和檔案類型。', 'Too many files to list one by one; you can still leave out subfolders and file types.') }), r.el),
    counts: { in: 0, skip: 0, out: 0 }, onchange: null };
  t.refresh = () => {
    r.refresh();
    const v = r.value(), s = since(), under = (d, top) => d === top || d.startsWith(top + '/');
    t.counts.in = t.counts.skip = t.counts.out = 0;
    for (const it of p.layout || []) {
      const out = (it.dir && v.exclude_dirs.some((x) => x === '*' || under(it.dir, x))) || v.exclude_exts.includes(it.ext || '');
      if (out) t.counts.out += it.count; else if (s && (it.day || '') < s) t.counts.skip += it.count; else t.counts.in += it.count;
    }
    if (t.onchange) t.onchange();
  };
  t.value = () => ({ ...r.value(), skip_files: [] });
  r.el.addEventListener('click', () => setTimeout(t.refresh, 0));
  r.el.addEventListener('change', () => setTimeout(t.refresh, 0));
  t.refresh();
  return t;
}
const pickerTitle = () => L('選擇要監看的資料夾', 'Choose a folder to watch');
async function addWatch(path) { await watchDialog(path ? [path] : []); }
// Add one or more watched folders: each gets its own file tree and (optionally) its own default categories and tags.
async function watchDialog(paths) {
  const sections = [];
  const list = h('div', { class: 'stack' });
  const foot = h('span');
  let existing = 'all';
  const monthAgo = new Date(Date.now() - 30 * 86400000), pad = (n) => String(n).padStart(2, '0');
  const sinceInput = h('input', { class: 'input input-narrow', type: 'date', value: `${monthAgo.getFullYear()}-${pad(monthAgo.getMonth() + 1)}-${pad(monthAgo.getDate())}` });
  const since = () => (existing === 'all' ? null : existing === 'new' ? '9999' : (sinceInput.value || null));
  const total = () => {
    const c = { in: 0, skip: 0, out: 0 };
    sections.forEach((s) => { if (s.group === 'folders') return; c.in += s.tree.counts.in; c.skip += s.tree.counts.skip; c.out += s.tree.counts.out; });
    foot.textContent = sections.length ? L(`${sections.length} 個資料夾：現在收進收件匣 ${c.in} 份，略過 ${c.skip} 份（之後可補收），排除 ${c.out} 份。`, `${sections.length} folder(s): ${c.in} to the inbox now, ${c.skip} skipped (collect later), ${c.out} left out.`)
      : L('還沒有選資料夾。', 'No folder chosen yet.');
  };
  const refreshAll = () => { sections.forEach((s) => s.tree.refresh()); total(); };
  sinceInput.addEventListener('change', () => { if (existing === 'since') refreshAll(); });
  const radio = (v, label, extra) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'existing', checked: v === 'all', onchange: () => { existing = v; refreshAll(); } }), label, extra || null);
  const drawList = () => {
    fill(list, 
      sections.length > 1 ? h('p', { class: 'imp-cards', text: L('一次加入好幾個資料夾：如果它們是不同的東西（例如一個放旅行照片、一個放帳單），請在各自的「預設分類和標籤」分開設定，收進來的卡片就會自動分好。', 'Several folders at once: if they hold different things (say travel photos and bills), set each one’s default categories and tags below so their cards arrive already sorted.') }) : null,
      ...sections.map((s) => s.el));
    total();
  };
  const addPreview = (p) => {
    if (sections.some((s) => s.path.toLowerCase() === p.path.toLowerCase())) { toast(L('這個資料夾已經在清單裡。', 'That folder is already listed.')); return; }
    const sec = { path: p.path, p, cats: [], tags: [], classify: false, content: 'full', group: 'file', draft: { pendingCategory: '', pendingTag: '', pendingGroup: '' } };
    // Folder trees list every file; if that list did not come (too many files, or an older answer), show folders and types only.
    sec.tree = p.files_complete === false || (p.count && !(p.files || []).length) ? bigTree(p, since) : watchTree(p, since);
    sec.tree.onchange = total;
    sec.comeBack = h('input', { type: 'checkbox', checked: true });
    const defaultsBox = h('div', { class: 'stack' });
    const drawDefaults = () => fill(defaultsBox, 
      h('div', { class: 'field-label', text: L('分類', 'Categories') }), categoryPicker(sec.cats, drawDefaults, sec.draft),
      newOnes(sec.cats, false).length ? h('div', { class: 'chips' }, newOnes(sec.cats, false).map((c) => h('button', { class: 'chip chip-on', type: 'button', onclick: () => { sec.cats.splice(sec.cats.indexOf(c), 1); drawDefaults(); } }, c, icon('close', 10)))) : null,
      h('div', { class: 'field-label', text: L('標籤', 'Tags') }), tagPicker(sec.tags, drawDefaults, sec.draft, { inDialog: true }),
      newOnes(sec.tags, true).length ? h('div', { class: 'chips' }, newOnes(sec.tags, true).map((x) => h('button', { class: 'chip chip-on', type: 'button', onclick: () => { sec.tags.splice(sec.tags.indexOf(x), 1); drawDefaults(); } }, tagLabel(x), icon('close', 10)))) : null,
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: sec.classify, onchange: (e) => { sec.classify = e.target.checked; } }), L('直接完成整理，不放進收件匣', 'Mark as classified; skip the inbox')));
    drawDefaults();
    // Files, or the first-level subfolders themselves as folder cards.
    const kindBox = h('div', { class: 'stack' });
    const drawKind = () => {
      fill(kindBox, choice(L('要收什麼', 'What to collect'), [['file', L('裡面的檔案', 'The files inside')], ['folders', L('子資料夾本身（資料夾卡片）', 'The subfolders themselves (folder cards)')]], sec.group, (v) => { sec.group = v; drawKind(); total(); }),
        sec.group === 'folders' ? h('p', { class: 'hint', text: L('第一層的每個子資料夾各成為一張資料夾卡片，現有的全部收進來，之後新增的也會自動加入。檔案清單和「資料夾裡現有的檔案」選項不套用，直接放在這裡的散檔不收。', 'Each first-level subfolder becomes a folder card: all current ones now, new ones later. The file list and the “files already in the folders” choice do not apply; loose files here are not collected.') }) : null);
      sec.tree.el.style.display = sec.group === 'folders' ? 'none' : '';
    };
    sec.el = h('details', { class: 'watch-sec', open: true },
      h('summary', { class: 'skip-head' }, h('span', { class: 'file-path skip-dir', text: p.path }), h('span', { class: 'count', text: L(`${p.count} 份`, `${p.count}`) }),
        h('button', { class: 'btn btn-small btn-danger-quiet', type: 'button', onclick: (e) => { e.preventDefault(); sections.splice(sections.indexOf(sec), 1); drawList(); } }, L('不加這個', 'Remove'))),
      h('div', { class: 'stack watch-sec-body' },
        p.errors.length ? h('p', { class: 'warn', text: L('部分位置無法讀取：', 'Some locations could not be read: ') + p.errors.slice(0, 3).join('；') }) : null,
        p.overlaps && p.overlaps.length ? h('p', { class: 'warn', text: L(`和已在監看的「${p.overlaps.join('」「')}」重疊。重疊部分只會收錄一次，但套用哪邊的設定不一定；建議只監看其中一個，用排除處理不要的子資料夾。`, `Overlaps “${p.overlaps.join('”, “')}”, already watched. Files in the overlap are collected once, but which settings apply is not defined; consider watching just one.`) }) : null,
        p.suppressed ? h('label', { class: 'check' }, sec.comeBack, L(`其中 ${p.suppressed} 份之前刪除過卡片、列在「不再收錄」。一併重新收錄`, `${p.suppressed} had their cards deleted earlier. Collect them again too`)) : null,
        kindBox, sec.tree.el,
        h('details', { class: 'rule-box' }, h('summary', { text: L('預設分類和標籤（選填）', 'Default categories and tags (optional)') }), defaultsBox),
        h('label', { class: 'field watch-content' }, h('span', { class: 'field-label', text: L('檔案裡的文字要不要能搜尋', 'Search the text inside the files') }),
          h('select', { class: 'input input-narrow', onchange: (e) => { sec.content = e.target.value; } },
            Object.entries(CONTENT_MODES()).map(([k, [label, hint]]) => h('option', { value: k, title: hint, selected: k === 'full' }, label.replace(/^內文：|^Text: /, '')))),
          h('span', { class: 'hint', text: L('電子書或大量參考資料選「只讀目錄和開頭」，可以省很多空間；之後在監看頁的「內文搜尋…」可以改。', 'For e-books or big reference folders choose “contents and start” to save a lot of space; change it later under “Text search…”.') }))));
    drawKind(); sections.push(sec); drawList();
  };
  const previewOf = async (path) => (await api('/api/watch/preview', { path })).preview;
  const pasteBox = h('textarea', { class: 'input area mono', rows: '2', placeholder: L('或貼上資料夾路徑，一行一個', 'Or paste folder paths, one per line') });
  const addPasted = () => guard(async () => {
    for (const line of pasteBox.value.split(/\r?\n/).map(cleanPath).filter(Boolean)) {
      try { addPreview(await previewOf(line)); } catch (e) { toast(line + '：' + e.message, 'error'); }
    }
    pasteBox.value = '';
  });
  const pickMore = () => guard(async () => {
    try {
      const r = await api('/api/watch/preview', { title: pickerTitle() });
      if (!r.cancelled) addPreview(r.preview);
    } catch (e) {
      if (e.code !== 'picker_unavailable') throw e;
      toast(L('無法開啟選資料夾的視窗，請在下面貼上路徑。', 'The folder dialog could not open; paste the paths below.'), 'error'); pasteBox.focus();
    }
  });
  // Start: the dropped folders, or one chosen now.
  let ok = true;
  await guard(async () => {
    if (paths.length) { for (const path of paths) { try { addPreview(await previewOf(path)); } catch (e) { toast(path + '：' + e.message, 'error'); } } return; }
    try {
      const r = await api('/api/watch/preview', { title: pickerTitle() });
      if (r.cancelled) ok = false; else addPreview(r.preview);
    } catch (e) { if (e.code !== 'picker_unavailable') throw e; }
  });
  if (!ok) return;
  const body = h('div', { class: 'stack' },
    h('p', { text: L('確認後，這些資料夾裡的檔案和之後新增的檔案會成為收件匣裡的卡片。原始檔案不會被移動或修改。', 'After you confirm, files in these folders — and files added later — become inbox cards. Originals are never moved or changed.') }),
    h('div', { class: 'stack existing-box' },
      h('div', { class: 'field-label', text: L('資料夾裡現有的檔案', 'Files already in the folders') }),
      radio('all', L('全部收進收件匣（可以在下面逐一取消）', 'Put them all in the inbox (untick any below)')),
      radio('since', L('只收這天之後改過的：', 'Only those changed since: '), sinceInput),
      radio('new', L('都不收，只收從現在起新增或修改的檔案', 'None; only files added or changed from now on')),
      h('p', { class: 'hint', text: L('沒收的檔案列在監看頁的「略過的舊檔案」，之後可以補收；被修改過的會自動收進來。', 'Files not collected are listed under “Old files left out” and can be collected later; any that change are collected automatically.') })),
    list,
    h('div', { class: 'stack add-more' },
      h('div', { class: 'inline' }, h('button', { class: 'btn', type: 'button', onclick: pickMore }, icon('plus', 14), L('再加一個資料夾…', 'Add another folder…')),
        h('span', { class: 'hint', text: L('Windows 選資料夾的視窗一次只能選一個；也可以從檔案總管選好幾個資料夾拖進程式視窗。', 'Windows’ folder dialog picks one at a time; you can also drag several folders from File Explorer into the window.') })),
      h('div', { class: 'inline' }, pasteBox, h('button', { class: 'btn', type: 'button', onclick: addPasted }, L('加入', 'Add')))));
  drawList();
  const go = await dialog(L('開始監看資料夾', 'Watch folders'), body, [{ label: L('取消', 'Cancel'), value: false }, { label: L('開始監看', 'Start watching'), value: true, primary: true }], { wide: 'huge', foot });
  if (!go || !sections.length) return;
  await guard(async () => {
    let done = 0;
    const leftOut = [];             // folders watched before: inbox cards from places now left out
    for (const s of sections) {
      const c = typedText(s.draft, 'category').replace(/\s*›\s*|\s+>\s+/g, CAT_SEP);
      if (c && !s.cats.some((x) => x.toLowerCase() === c.toLowerCase())) s.cats.push(c);
      const tg = typedText(s.draft, 'tag').replace(/^#/, '');
      if (tg && !s.tags.some((x) => sameTag(x, { name: tg, group: s.draft.pendingGroup || '' }))) s.tags.push({ name: tg, group: s.draft.pendingGroup || '' });
      try {
        if (s.p.suppressed && s.comeBack.checked) await api('/api/watch/restore', { folder: s.path });
        const body2 = { path: s.path, ...s.tree.value(), existing, since: existing === 'since' ? sinceInput.value : undefined };
        if (s.cats.length || s.tags.length || s.classify) Object.assign(body2, { categories: s.cats, tags: s.tags, classify: s.classify });
        if (s.content !== 'full') body2.content = s.content;
        if (s.group === 'folders') body2.group = 'folders';
        const res = await api('/api/watch/add', body2); S.watch = res; done += 1;
        if (res.excluded_inbox) leftOut.push([res.root_id, res.excluded_inbox]);
      } catch (e) { toast(s.path + '：' + e.message, 'error'); }
    }
    if (done) toast(L(`已加入 ${done} 個監看資料夾，正在掃描。`, `${done} folder(s) added. Scanning now.`), null, null, 'scan');
    const n = leftOut.reduce((a, x) => a + x[1], 0);
    if (n && await confirmBox(L('清理收件匣', 'Tidy the inbox'),
      L(`這個資料夾之前收過檔案：收件匣裡有 ${n} 張卡片的檔案都在這次不收的位置。要移除這些卡片嗎？原始檔案不會被動到。`, `This folder was collected before: ${n} inbox cards come only from places now left out. Remove them? Originals stay.`),
      L('移除', 'Remove'))) {
      let removed = 0;
      for (const [id] of leftOut) { const r = await api('/api/watch/prune', { id }); S.watch = r; removed += r.removed || 0; }
      toast(L(`已移除 ${removed} 張卡片。`, `${removed} cards removed.`));
    }
    await loadOverview(); renderAll();
  });
}
// Chosen categories or tags that do not exist yet (the pickers only list existing ones).
const newOnes = (list, isTag) => list.filter((x) => (isTag ? !S.overview.options.tags.some((t) => sameTag(t, x))
  : !S.overview.options.categories.some((c) => c.toLowerCase() === x.toLowerCase())));
// Subfolder rules: every file that lands in a chosen subfolder gets its categories and tags automatically.
async function editFolderRules(r) {
  await guard(async () => {
    const p = (await api('/api/watch/preview', { path: r.display })).preview;
    const dirs = [...new Set((p.layout || []).filter((x) => x.dir).flatMap((x) => { const parts = x.dir.split('/'); return parts.map((_, i) => parts.slice(0, i + 1).join('/')); }))]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const rules = (r.defaults.folder_rules || []).map((fr) => ({ ...fr, categories: [...fr.categories], tags: [...fr.tags], draft: { pendingCategory: '', pendingTag: '', pendingGroup: '' } }));
    const box = h('div', { class: 'stack' });
    let existing = 'new';
    const existingBox = h('div', { class: 'stack' });
    const drawExisting = () => fill(existingBox, choice(L('已經收進來的卡片', 'Cards already collected'), EXISTING_MODES(), existing, (v) => { existing = v; drawExisting(); }),
      existing === 'replace' ? h('p', { class: 'hint', text: existingHint() + L('勾了「直接完成整理」的規則，也會把收件匣裡符合的卡片完成整理。', ' Rules set to skip the inbox also mark matching inbox cards as classified.') }) : null);
    drawExisting();
    const block = (fr, i) => {
      const el = h('div', { class: 'rule-block' });
      const draw = () => {
        const sel = h('select', { class: 'select', 'aria-label': L('子資料夾', 'Subfolder'), onchange: (e) => { fr.dir = e.target.value; } },
          [...new Set([fr.dir, ...dirs])].filter(Boolean).map((d) => h('option', { value: d, selected: d === fr.dir ? '' : null }, d)));
        const classify = h('input', { type: 'checkbox', checked: fr.classify, onchange: (e) => { fr.classify = e.target.checked; } });
        fill(el, 
          h('div', { class: 'inline rule-top' }, h('span', { class: 'field-label', text: L('子資料夾', 'Subfolder') }), sel,
            h('button', { class: 'btn btn-small btn-danger-quiet', type: 'button', onclick: () => { rules.splice(i, 1); drawAll(); } }, L('刪除規則', 'Remove rule'))),
          h('div', { class: 'field-label', text: L('自動加上的分類', 'Categories') }), categoryPicker(fr.categories, draw, fr.draft),
          newOnes(fr.categories, false).length ? h('div', { class: 'chips' }, newOnes(fr.categories, false).map((c) => h('button', { class: 'chip chip-on', type: 'button', title: L('新分類；點一下移除', 'New; click to remove'), onclick: () => { fr.categories.splice(fr.categories.indexOf(c), 1); draw(); } }, c, icon('close', 10)))) : null,
          h('div', { class: 'field-label', text: L('自動加上的標籤', 'Tags') }), tagPicker(fr.tags, draw, fr.draft, { inDialog: true }),
          newOnes(fr.tags, true).length ? h('div', { class: 'chips' }, newOnes(fr.tags, true).map((x) => h('button', { class: 'chip chip-on', type: 'button', title: L('新標籤；點一下移除', 'New; click to remove'), onclick: () => { fr.tags.splice(fr.tags.indexOf(x), 1); draw(); } }, tagLabel(x), icon('close', 10)))) : null,
          h('label', { class: 'check' }, classify, L('直接完成整理，不放進收件匣', 'Mark as classified; skip the inbox')));
      };
      draw();
      return el;
    };
    const drawAll = () => fill(box, ...(rules.length ? rules.map(block) : [h('p', { class: 'hint', text: L('還沒有規則。', 'No rules yet.') })]),
      dirs.length ? h('button', { class: 'btn', type: 'button', onclick: () => {
        const used = new Set(rules.map((x) => x.dir));
        rules.push({ dir: dirs.find((d) => !used.has(d)) || dirs[0], categories: [], tags: [], classify: false, draft: { pendingCategory: '', pendingTag: '', pendingGroup: '' } }); drawAll();
      } }, icon('plus', 14), L('新增規則', 'Add a rule')) : h('p', { class: 'hint', text: L('這個資料夾沒有子資料夾。整個資料夾的分類和標籤請用「收錄方式…」。', 'This folder has no subfolders; use Defaults… for the whole folder.') }));
    drawAll();
    const ok = await dialog(L('子資料夾規則', 'Subfolder rules'), h('div', { class: 'stack' },
      h('div', { class: 'file-path', text: r.display }),
      h('p', { class: 'hint', text: L('放進某個子資料夾（含其下的資料夾）的檔案，會自動帶上這裡設定的分類和標籤。例如 旅行\\2026京都 放的都是京都的照片，就設定「旅行 › 日本」和 #京都，之後丟進去的照片都會自動歸好類。', 'Files that land in a subfolder (or below it) automatically get these categories and tags — e.g. Travel\\2026 Kyoto holds only Kyoto photos: set “Travel › Japan” and #Kyoto, and every photo dropped there is filed for you.') }),
      box, existingBox),
    [{ label: L('取消', 'Cancel'), value: false }, { label: L('儲存', 'Save'), value: true, primary: true }], { wide: true });
    if (!ok) return;
    for (const fr of rules) {          // text typed but not yet added with Enter still counts
      const c = typedText(fr.draft, 'category').replace(/\s*›\s*|\s+>\s+/g, CAT_SEP);
      if (c && !fr.categories.some((x) => x.toLowerCase() === c.toLowerCase())) fr.categories.push(c);
      const tg = typedText(fr.draft, 'tag').replace(/^#/, '');
      if (tg && !fr.tags.some((x) => sameTag(x, { name: tg, group: fr.draft.pendingGroup || '' }))) fr.tags.push({ name: tg, group: fr.draft.pendingGroup || '' });
    }
    const res = await api('/api/watch/folder_rules', { id: r.id, apply_existing: existing === 'replace',
      rules: rules.map(({ dir, categories, tags, classify }) => ({ dir, categories, tags, classify })) });
    S.watch = res; await loadOverview(); renderAll();
    toast(L('已儲存規則。', 'Rules saved.') + (res.changed ? L(`已更新 ${res.changed} 張既有卡片。`, ` ${res.changed} existing cards updated.`) : ''));
  });
}
async function editRules(r) {
  await guard(async () => {
    // The preview walks the whole folder (no exclusions), so left-out places can be ticked again.
    const p = (await api('/api/watch/preview', { path: r.display })).preview;
    const rules = ruleEditor(p.layout || [], r.defaults);
    const ok = await dialog(L('排除子資料夾或檔案類型', 'Leave out subfolders or file types'), h('div', { class: 'stack' },
      h('div', { class: 'file-path', text: r.display }), rules.el, rules.summary,
      h('p', { class: 'hint', text: L('之後再勾回來，那些檔案下次掃描就會進收件匣。', 'Tick them again later and the next scan collects them.') })),
    [{ label: L('取消', 'Cancel'), value: false }, { label: L('儲存', 'Save'), value: true, primary: true }], { wide: true });
    if (!ok) return;
    const res = await api('/api/watch/rules', { id: r.id, ...rules.value() });
    S.watch = res; renderAll();
    if (res.excluded_inbox && await confirmBox(L('清理收件匣', 'Tidy the inbox'),
      L(`收件匣裡有 ${res.excluded_inbox} 張卡片的檔案都在剛排除的位置。要移除這些卡片嗎？原始檔案不會被動到；之後重新勾回來會再收錄。`, `${res.excluded_inbox} inbox cards come only from places you just left out. Remove them? Originals stay; ticking the places again collects them anew.`),
      L('移除', 'Remove'))) {
      const done = await api('/api/watch/prune', { id: r.id });
      S.watch = done; await loadOverview(); renderAll(); toast(L(`已移除 ${done.removed} 張卡片。`, `${done.removed} cards removed.`));
    } else toast(L('已儲存，下次掃描生效。', 'Saved; applies from the next scan.'));
    api('/api/watch/scan', {}).catch(() => {});
  });
}
const GROUP_MODES = () => [['file', L('一個檔案一張', 'One per file')], ['top', L('一個子資料夾一張', 'One per subfolder')], ['parent', L('同一層資料夾一張', 'One per folder')],
  ['folders', L('子資料夾本身當卡片', 'Subfolders as folder cards')]];
const GROUP_HINT = () => ({
  file: L('每個新檔案各自一張卡片。', 'Every new file gets its own card.'),
  top: L('監看資料夾底下的每個子資料夾（例如一個專案一個資料夾）合成一張卡片，標題用資料夾名稱，更深層的檔案也算進去。直接放在監看資料夾裡的檔案仍然一個一張。', 'Each subfolder of the watched folder (one per project, say) becomes one card titled with the folder name, including files further down. Files directly in the watched folder still get a card each.'),
  folders: L('監看資料夾底下的每個子資料夾（只看第一層）各自成為一張「資料夾卡片」，點開直接開啟那個資料夾。卡片連結的是資料夾本身，不是裡面的檔案；裡面的檔名可以搜尋得到。直接放在監看資料夾裡的檔案不收。', 'Each first-level subfolder becomes one folder card that opens the folder itself. The card links the folder, not the files inside, but their names are searchable. Files sitting directly in the watched folder are not collected.'),
  parent: L('放在同一個資料夾裡的檔案合成一張卡片，標題用資料夾名稱；子資料夾另外一張。直接放在監看資料夾裡的檔案仍然一個一張。', 'Files sitting in the same folder share one card titled with the folder name; each subfolder gets its own. Files directly in the watched folder still get a card each.'),
});
// 1.9.10: what happens to cards already collected when a folder's categories and tags change.
const EXISTING_MODES = () => [['new', L('只套用到之後收進來的新檔案', 'Only files collected from now on')],
  ['replace', L('已收錄的卡片也換成新的設定', 'Also switch cards already collected')]];
const existingHint = () => L('換成新設定時：這次修改前的設定所加上的分類和標籤，會從這個資料夾的卡片拿掉，再加上新的；你自己加的其他分類和標籤保留（但和舊設定同名的也會一起拿掉）。已忽略的卡片不動。',
  'Switching: categories and tags the settings before this change gave are taken off this folder’s cards and the new ones added. Others you added stay (except ones with the same name as an old setting). Ignored cards are left alone.');
async function editDefaults(r) {
  const chosen = new Set(r.defaults.categories);
  const all = [...new Set([...S.overview.options.categories, ...r.defaults.categories])];
  const list = h('div', { class: 'pop-list defaults-list' });
  const draw = () => fill(list, ...(all.length ? all.map((name) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked: chosen.has(name), onchange: (e) => { if (e.target.checked) chosen.add(name); else chosen.delete(name); } }), name))
    : [h('p', { class: 'hint', text: L('還沒有分類，可以在下方直接輸入新的。', 'No categories yet; type a new one below.') })]));
  draw();
  const add = h('input', { class: 'input', type: 'text', placeholder: L('新分類名稱，按 Enter 加入', 'New category, press Enter') });
  add.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); e.stopPropagation();
    const name = add.value.trim();
    if (name && !all.some((x) => x.toLowerCase() === name.toLowerCase())) all.push(name);
    if (name) chosen.add(all.find((x) => x.toLowerCase() === name.toLowerCase()));
    add.value = ''; draw(); list.scrollTop = list.scrollHeight;
  });
  const tags = [...(r.defaults.tags || [])], tagDraft = { pendingTag: '', pendingGroup: '' };
  const tagBox = h('div');
  const drawTags = () => fill(tagBox, h('div', { class: 'chips' }, newOnes(tags, true).map((x) => h('button', { class: 'chip chip-on', type: 'button', title: L('新標籤；點一下移除', 'New; click to remove'),
    onclick: () => { tags.splice(tags.indexOf(x), 1); drawTags(); } }, tagLabel(x), icon('close', 10)))), tagPicker(tags, drawTags, tagDraft, { inDialog: true }));
  drawTags();
  const classify = h('input', { type: 'checkbox', checked: r.defaults.classify });
  const keep = h('input', { type: 'checkbox', checked: !!r.defaults.keep });
  let group = r.defaults.group || 'file';
  const groupBox = h('div', { class: 'stack' });
  const drawGroup = () => fill(groupBox, choice(L('新檔案怎麼變成卡片', 'How new files become cards'), GROUP_MODES(), group, (v) => { group = v; drawGroup(); }),
    h('p', { class: 'hint', text: GROUP_HINT()[group] }));
  drawGroup();
  let existing = 'new';
  const existingBox = h('div', { class: 'stack' });
  const drawExisting = () => fill(existingBox, choice(L('已經收進來的卡片', 'Cards already collected'), EXISTING_MODES(), existing, (v) => { existing = v; drawExisting(); }),
    existing === 'replace' ? h('p', { class: 'hint', text: existingHint() }) : null);
  drawExisting();
  const body = h('div', { class: 'stack' },
    h('p', { class: 'hint', text: L('從這個資料夾收進來的檔案，會自動加上勾選的分類和下面的標籤。', 'Files from this folder get the ticked categories and the tags below.') }),
    h('div', { class: 'file-path', text: r.display }), list, add,
    h('div', { class: 'field-label', text: L('自動加上的標籤', 'Tags added automatically') }), tagBox,
    h('p', { class: 'hint', text: L('只想讓某個子資料夾（例如放京都照片的資料夾）自動帶分類和標籤，請用「子資料夾規則…」。', 'For one subfolder only (say, the one with the Kyoto photos), use “Subfolder rules…”.') }),
    h('label', { class: 'check' }, classify, L('直接完成整理，不放進收件匣', 'Mark as classified; skip the inbox')),
    h('label', { class: 'check' }, keep, L('保存副本：把新檔案複製一份存進資料庫，改過時保留舊版本', 'Keep copies: store new files in the archive and keep earlier versions')),
    groupBox, existingBox);
  const ok = await dialog(L('這個資料夾的收錄方式', 'Defaults for this folder'), body,
    [{ label: L('取消', 'Cancel'), value: false }, { label: L('儲存', 'Save'), value: true, primary: true }], { wide: true });
  if (!ok) return;
  await guard(async () => {
    const typed = typedText(tagDraft, 'tag').replace(/^#/, '');
    if (typed && !tags.some((x) => sameTag(x, { name: typed, group: tagDraft.pendingGroup || '' }))) tags.push({ name: typed, group: tagDraft.pendingGroup || '' });
    const res = await api('/api/watch/defaults', { id: r.id, categories: all.filter((x) => chosen.has(x)), classify: classify.checked, group, keep: keep.checked, tags, existing });
    S.watch = res; await loadOverview(); renderAll();
    toast(L('已儲存。', 'Saved.') + (res.changed ? L(`已更新 ${res.changed} 張既有卡片。`, ` ${res.changed} existing cards updated.`) : ''));
  });
}
async function removeWatch(r) {
  const ok = await confirmBox(L('停止監看', 'Stop watching'),
    L(`不再監看「${r.display}」？來源設定會移除，卡片與原路徑會保留。若資料夾已搬移，請改用「重新定位」。原始檔案不會被動到。之後重新加入同一個資料夾，也不會重複建立卡片。`,
      `Stop watching "${r.display}"? Watch settings will be removed. For moved folders use Relocate. Cards and original links are kept and original files are untouched. Adding the folder again later will not duplicate cards.`),
    L('停止監看', 'Stop watching'), true);
  if (!ok) return;
  await guard(async () => { S.watch = await api('/api/watch/remove', { id: r.id }); await loadOverview(); renderAll(); toast(L('已停止監看。', 'Stopped watching.')); });
}
const nameOf = (id) => { const x = ((S.watch && S.watch.roots) || []).find((r) => r.id === id); return x ? shortPath(x.display) : '?'; };
// A watched folder inside another: stop watching it on its own and keep its settings as a subfolder rule of the outer one.
async function foldWatch(r) {
  const outer = S.watch.roots.find((x) => x.id === r.inside);
  const d = r.defaults, bits = [];
  if (d.categories.length || d.tags.length || d.classify) bits.push(L('它的預設分類、標籤和「直接完成整理」→ 變成外層的子資料夾規則', 'its default categories, tags and “organize directly” → a subfolder rule of the outer folder'));
  if ((d.folder_rules || []).length) bits.push(L('它的子資料夾規則 → 一起搬過去', 'its subfolder rules → moved too'));
  if (d.exclude_dirs.some((x) => x !== '*')) bits.push(L('它排除的子資料夾 → 外層也排除', 'the subfolders it leaves out → left out by the outer folder too'));
  const lost = [];
  if (d.exclude_dirs.includes('*')) lost.push(L('「只收這一層的檔案」', '“only its own files”'));
  if (d.exclude_exts.length) lost.push(L('排除的檔案類型', 'the file types it leaves out'));
  if (d.group !== outer.defaults.group) lost.push(L('收錄方式（一個檔案一張／資料夾一張）', 'how files become cards'));
  if ((r.content || 'full') !== (outer.content || 'full')) lost.push(L('內文搜尋的設定', 'the text search setting'));
  const body = h('div', { class: 'stack' },
    h('p', { text: L(`停止單獨監看「${r.display}」，改由外層「${outer.display}」收錄。已經收進來的卡片都不會動，也不會重複收錄。`, `Stop watching “${r.display}” on its own; “${outer.display}” collects it instead. Cards already collected stay and nothing is collected twice.`) }),
    bits.length ? h('ul', {}, bits.map((b) => h('li', { text: b }))) : null,
    lost.length ? h('p', { class: 'warn', text: L('以下設定只能整個資料夾一起設定，會改用外層的：', 'These can only be set per watched folder; the outer folder’s will apply: ') + lost.join('、') }) : null);
  if (!(await dialog(L('併入外層的監看資料夾', 'Combine into the outer folder'), body, [{ label: L('取消', 'Cancel'), value: false }, { label: L('併入', 'Combine'), value: true, primary: true }], { wide: true }))) return;
  await guard(async () => { S.watch = await api('/api/watch/fold', { id: r.id }); await loadOverview(); renderAll(); toast(L('已併入外層的監看資料夾。', 'Combined into the outer folder.')); });
}
// How much of each file's text the search index keeps, per watched folder.
const CONTENT_MODES = () => ({
  full: [L('內文：完整', 'Text: everything'), L('檔案裡的文字都能搜尋。量測數據只收表頭和前 50 列的數字，文字欄位全收。適合工作文件。', 'All text is searchable. For measurement data only headers and the first 50 rows of numbers. For work documents.')],
  head: [L('內文：只讀目錄和開頭', 'Text: contents and start'), L('只記書名、作者、簡介、目錄和開頭幾頁。適合電子書、大量參考資料；要找書裡的字，用卡片上的「在檔案裡找…」。', 'Only title, author, description, contents and the first pages. For e-books and big reference folders; use “Find in file…” on a card to search a whole book.')],
  none: [L('內文：不讀', 'Text: not read'), L('只用檔名和資料夾名稱搜尋。適合照片、大型數據或不需要搜內容的資料夾。', 'Only names and folders are searched. For photos, big data or folders whose content you never search.')],
});
async function editContentMode(r) {
  let pick = r.content || 'full';
  const modes = CONTENT_MODES();
  const body = h('div', { class: 'stack' },
    h('p', { class: 'hint', text: L('改了以後，這個資料夾的檔案會在背景重新讀一次。', 'After a change, the files of this folder are read again in the background.') }),
    ...Object.entries(modes).map(([k, [label, hint]]) => h('label', { class: 'check check-top' },
      h('input', { type: 'radio', name: 'cmode', checked: k === pick, onchange: () => { pick = k; } }),
      h('span', {}, h('strong', { text: label.replace(/^.*：|^Text: /, '') }), h('span', { class: 'hint', text: ' — ' + hint })))));
  if (!(await dialog(L('內文搜尋：', 'Text search: ') + r.display, body, [{ label: L('取消', 'Cancel'), value: false }, { label: L('儲存', 'Save'), value: true, primary: true }]))) return;
  if (pick === (r.content || 'full')) return;
  await guard(async () => { S.watch = await api('/api/watch/content', { id: r.id, mode: pick }); renderAll(); toast(L('已儲存，正在背景重新讀取。', 'Saved; reading again in the background.')); });
}
async function relocateWatch(rows, old) {
  const batch = rows.length > 1;
  const title = batch ? L('選擇新的上層資料夾', 'Choose the new parent folder') : L('選擇搬移後的資料夾', 'Choose the moved folder');
  const endpoint = '/api/watch/relocate';
  let path;
  try { path = (await api(endpoint, { pick: true, title })).path; }
  catch (e) {
    if (e.code !== 'picker_unavailable') throw e;
    path = await promptBox(title, L('貼上完整路徑', 'Paste the full path'), '', L('下一步', 'Next'));
  }
  if (!path) return;
  const label = L('重新定位', 'Relocate');
  const names = batch ? rows.map(r => r.leaf).join(' · ') : '';
  const body = h('div', { class: 'stack watch-path' },
    h('p', { text: old }), h('strong', { text: '→ ' + path }),
    batch ? h('p', { text: L(`保留以下 ${rows.length} 個子資料夾名稱：`, `Keep these ${rows.length} subfolder names: `) + names }) : null,
    h('p', { text: L('先核對附件，再備份資料庫並更新連結。缺檔或內容不符會取消整次操作。卡片與監看設定會保留，原檔不會被移動。', 'Checks attachments, backs up the database and updates links. Missing or changed attachments cancel the whole operation. Cards and settings stay intact. Originals are never moved.') }));
  if (!await dialog(label, body, [{ label: L('取消', 'Cancel'), value: false }, { label, value: true }])) return;
  toast(L('正在核對附件，大型資料夾可能需要一些時間。', 'Checking attachments. Large folders may take a while.'));
  try {
    S.watch = await api(endpoint, { sources: Object.fromEntries(rows.map(r => [r.id, r.path])), path });
  } catch (e) {
    if (!e.detail) throw e;
    await dialog(label, h('div', { class: 'stack watch-path' }, h('p', { text: e.message }), h('strong', { text: e.detail })),
      [{ label: L('關閉', 'Close'), value: true }]);
    return;
  }
  const n = S.watch.relinked;
  await loadOverview(); renderAll();
  toast(L(`已重新定位 ${rows.length} 個來源，更新 ${n} 張卡片。`, `Relocated ${rows.length} sources and updated ${n} cards.`));
}

// Remember disclosure choices across scan-driven redraws in this window.
const watchFold = new Map();
function watchSections(rows, draw) {
  const groups = new Map();
  for (const r of rows) {
    const key = r.parent;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  function section(key, initial, summary, ...children) {
    return h('details', { class: 'watch-section', open: watchFold.get(key) ?? initial,
      ontoggle: e => { if (e.target.isConnected) watchFold.set(key, e.target.open); } },
      h('summary', { class: 'watch-path' }, ...summary), ...children);
  }
  return [...groups].map(([parent, items]) => {
    const bad = items.filter(r => !r.available || r.problems.length).length;
    const count = bad ? L(` · ${bad} 個異常`, ` · ${bad} issues`) : '';
    return section(parent, groups.size === 1 || !!bad, [parent, ` · ${items.length}`, h('span', { class: 'watch-alert', text: count })],
      items.length > 1 ? h('button', { class: 'btn btn-small', type: 'button', onclick: () => guard(() => relocateWatch(items, parent)) },
        L('整組重新定位…', 'Relocate group…')) : null,
      items.map(r => {
        const issue = !r.available || r.problems.length;
        const state = !r.available ? L('無法讀取', 'Unavailable') : issue ? L('有異常', 'Issues') : r.enabled ? L('監看中', 'Watching') : L('已暫停', 'Paused');
        return section(r.id, rows.length === 1, [r.leaf, h('span', { class: issue ? 'watch-alert' : 'hint', text: ' · ' + state })], draw(r));
      }));
  });
}

function renderWatch() {
  const w = S.watch || { roots: [], suppressed: [], scan: { scanning: false, last: null }, pending: 0 }, page = $('page');
  const last = w.scan.last;
  const status = w.scan.scanning ? L('正在掃描…', 'Scanning…')
    : last ? L(`最近一次掃描 ${stamp(last.at)}：新增 ${last.added} 張卡片` + (last.joined ? `，${last.joined} 份檔案併入資料夾的卡片` : '') + (last.relocated ? `，自動找回 ${last.relocated} 份搬家的檔案` : '') + (last.updated ? `，${last.updated} 份檔案更新成新版本` : '') + (last.error_count ? `，${last.error_count} 個問題。` : '。'),
      `Last scan ${stamp(last.at)}: ${last.added} card(s) added` + (last.joined ? `, ${last.joined} file(s) joined folder cards` : '') + (last.relocated ? `, ${last.relocated} moved file(s) found` : '') + (last.updated ? `, ${last.updated} file(s) updated to the new version` : '') + (last.error_count ? `, ${last.error_count} issue(s).` : '.'))
      : L('這次開啟程式後還沒有掃描過。', 'Not scanned since the app started.');
  const roots = watchSections(w.roots, (r) => {
    const state = !r.available ? ['dot-bad', L('無法讀取', 'Unavailable')] : r.enabled ? ['dot-on', L('監看中', 'Watching')] : ['', L('已暫停', 'Paused')];
    return h('div', { class: 'file file-edit' + (r.available ? '' : ' file-bad') },
      h('div', { class: 'file-main' },
        h('div', { class: 'watch-state' }, h('span', { class: 'dot ' + state[0] }), h('span', { text: state[1] }),
          r.last_scan ? h('span', { class: 'hint', text: L('· 最近掃描 ', '· last scan ') + stamp(r.last_scan) }) : null),
        h('div', { class: 'file-name file-name-wrap', text: r.display, title: r.display }),
        h('div', { class: 'watch-defaults' }, h('span', { class: 'hint', text: L('新檔案：', 'New files: ') }),
          r.defaults.categories.length ? r.defaults.categories.map((c) => h('span', { class: 'cat' }, h('span', { class: 'cat-mark' }), c)) : h('span', { class: 'hint', text: L('沒有預設分類', 'no default category') }),
          h('span', { class: 'hint', text: r.defaults.classify ? L('· 直接完成整理', '· classified directly') : L('· 進收件匣', '· to the inbox') }),
          r.defaults.group && r.defaults.group !== 'file' ? h('span', { class: 'hint', text: '· ' + Object.fromEntries(GROUP_MODES())[r.defaults.group] }) : null,
          r.defaults.keep ? h('span', { class: 'hint', text: L('· 保存副本', '· keeps copies') }) : null,
          (r.defaults.tags || []).map((x) => h('span', { class: 'tag', text: tagLabel(x) })),
          r.content && r.content !== 'full' ? h('span', { class: 'hint', text: '· ' + CONTENT_MODES()[r.content][0] }) : null,
          r.defaults.exclude_dirs.length || r.defaults.exclude_exts.length ? h('span', { class: 'hint', text: L('· 排除：', '· leaves out: ') + [...r.defaults.exclude_dirs.map((d) => (d === '*' ? L('所有子資料夾', 'all subfolders') : d)), ...r.defaults.exclude_exts].join('、') }) : null),
        (r.defaults.folder_rules || []).length ? h('div', { class: 'watch-rules' }, r.defaults.folder_rules.map((fr) => h('div', { class: 'watch-defaults' },
          h('span', { class: 'mono', text: fr.dir + ' →' }),
          fr.categories.map((c) => h('span', { class: 'cat' }, h('span', { class: 'cat-mark' }), c)),
          fr.tags.map((x) => h('span', { class: 'tag', text: tagLabel(x) })),
          fr.classify ? h('span', { class: 'hint', text: L('· 直接完成整理', '· classified directly') }) : null))) : null,
        r.inside ? h('div', { class: 'watch-overlap' },
          h('span', { text: L(`這個資料夾在另一個監看資料夾「${nameOf(r.inside)}」裡面：同一批檔案兩邊都看得到，只會收一次，但用哪一邊的設定不一定。`,
            `This folder is inside another watched folder, “${nameOf(r.inside)}”: its files are collected once, but whose settings apply is not defined.`) }),
          h('button', { class: 'btn btn-small', type: 'button', onclick: () => foldWatch(r) }, L('併入外層…', 'Combine into the outer one…'))) : null,
        (r.contains || []).length ? h('div', { class: 'watch-overlap' }, h('span', { text: L(`裡面還有另外監看的資料夾：${r.contains.map(nameOf).join('、')}`, `Also watched inside it: ${r.contains.map(nameOf).join(', ')}`) })) : null,
        r.problems.length ? h('ul', { class: 'problems' }, r.problems.slice(0, 4).map((pb) => h('li', {}, h('span', { text: L(pb.zh, pb.en) }), pb.where && ![r.path, r.display].some((x) => x.toLowerCase() === pb.where.toLowerCase()) ? h('span', { class: 'file-path', text: pb.where }) : null))) : null,
        r.problems.length > 4 ? h('div', { class: 'hint', text: L(`還有 ${r.problems.length - 4} 個問題未列出。`, `${r.problems.length - 4} more not shown.`) }) : null),
      h('div', { class: 'file-actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => guard(async () => { S.watch = await api('/api/watch/toggle', { id: r.id, enabled: !r.enabled }); await loadOverview(); renderAll(); }) }, r.enabled ? L('暫停', 'Pause') : L('恢復', 'Resume')),
        h('button', { class: 'btn', type: 'button', onclick: () => guard(() => relocateWatch([r], r.display)) }, L('重新定位…', 'Relocate…')),
        h('button', { class: 'btn', type: 'button', disabled: !r.available, onclick: () => guard(() => api('/api/watch/open', { id: r.id })) }, L('開啟資料夾', 'Open folder')),
        h('button', { class: 'btn', type: 'button', onclick: () => editDefaults(r) }, L('收錄方式…', 'Defaults…')),
        h('button', { class: 'btn', type: 'button', disabled: !r.available, onclick: () => editFolderRules(r) }, L('子資料夾規則…', 'Subfolder rules…')),
        h('button', { class: 'btn', type: 'button', disabled: !r.available, onclick: () => editRules(r) }, L('排除…', 'Leave out…')),
        h('button', { class: 'btn', type: 'button', onclick: () => editContentMode(r) }, L('內文搜尋…', 'Text search…')),
        h('button', { class: 'btn', type: 'button', onclick: () => showOnWall({ folders: [r.display] }) }, L('顯示這裡的卡片', 'Show its cards')),
        h('button', { class: 'btn btn-danger-quiet', type: 'button', onclick: () => removeWatch(r) }, L('停止監看…', 'Stop watching…'))));
  });
  const restore = (body) => guard(async () => {
    const r = await api('/api/watch/restore', body); S.watch = r; await loadOverview(); renderAll();
    toast(L(`${r.restored} 份會在這次掃描收進收件匣。`, `${r.restored} will be collected by this scan.`));
    api('/api/watch/scan', {}).catch(() => {});
  });
  // Grouped by the folder each file sits in, so a whole project can be collected again at once.
  const grouped = (list, which) => {
    const groups = new Map();
    for (const s2 of list) {
      const cut = Math.max(s2.path.lastIndexOf('\\'), s2.path.lastIndexOf('/'));
      const dir = cut > 0 ? s2.path.slice(0, cut) : s2.path;
      if (!groups.has(dir)) groups.set(dir, []);
      groups.get(dir).push(s2);
    }
    return [...groups].map(([dir, files]) => h('details', { class: 'skip-group' },
      h('summary', { class: 'skip-head' },
        h('span', { class: 'file-path skip-dir', text: dir }),
        h('span', { class: 'count', text: L(`${files.length} 份`, `${files.length}`) }),
        h('button', { class: 'btn btn-small', type: 'button', title: L('包含底下的子資料夾', 'Includes its subfolders'),
          onclick: (e) => { e.preventDefault(); restore({ folder: dir, which }); } }, L('這個資料夾收錄', 'Collect this folder'))),
      h('div', { class: 'files' }, files.map((s2) => h('div', { class: 'file file-edit' }, h('div', { class: 'file-main' }, h('div', { class: 'file-path', text: s2.path.slice(dir.length + 1) || s2.path })),
        h('button', { class: 'btn btn-small', type: 'button', onclick: () => restore({ key: s2.key }) }, L('收錄', 'Collect')))))));
  };
  const suppressed = grouped(w.suppressed, 'ignored');
  const oldOnes = grouped(w.old || [], 'old');
  const allButton = (n, which, title, text) => h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (await confirmBox(title, text, title)) restore({ all: true, which });
  } }, title + '…');
  fill(page, 
    h('header', { class: 'page-head' },
      h('div', { class: 'title-block' }, h('div', { class: 'micro eyebrow' }, h('span', { class: 'hatch-mark' }), 'WATCHED FOLDERS'), h('h1', { text: L('監看來源資料夾', 'Watched folders') })),
      h('p', { class: 'hint', text: L('程式開著的時候，每分鐘檢查一次這些資料夾（含子資料夾）。新檔案確認寫入完成後，會成為收件匣裡的卡片。程式關閉時不在背景執行，下次啟動會補掃。', 'While the app is open, these folders and their subfolders are checked every minute. Once a new file has finished writing, it becomes an inbox card. Nothing runs after you close the app; the next start catches up.') })),
    h('div', { class: 'form' },
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', { text: L(`資料夾 · ${w.roots.length}`, `Folders · ${w.roots.length}`) }),
          h('div', { class: 'inline' },
            h('button', { class: 'btn', type: 'button', disabled: !w.roots.some((r) => r.enabled), onclick: () => guard(async () => { await api('/api/watch/scan', {}); toast(L('已開始掃描。', 'Scan started.'), null, null, 'scan'); }) }, L('立即掃描', 'Scan now')),
            h('button', { class: 'btn', type: 'button', onclick: () => openNameRules() }, L('依檔名自動加標籤…', 'Tags from file names…')),
            h('button', { class: 'btn btn-ink', type: 'button', onclick: () => addWatch() }, icon('plus', 14), L('新增監看資料夾…', 'Add folder…')))),
        h('p', { class: 'hint', text: status + (w.pending ? L(` 另有 ${w.pending} 份檔案正在等待寫入完成。`, ` ${w.pending} file(s) waiting to finish writing.`) : '') }),
        roots.length ? h('div', { class: 'files' }, roots) : h('div', { class: 'empty empty-small' }, h('p', { text: L('還沒有監看任何資料夾。按「新增監看資料夾…」選一個放原始文件的資料夾。', 'No folders yet. Use Add folder… and choose a folder that holds your documents.') }))),
      (w.old || []).length ? h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', { text: L(`略過的舊檔案 · ${w.old_count}`, `Old files left out · ${w.old_count}`) }),
          allButton(w.old_count, 'old', L('全部收錄', 'Collect all'), L(`讓這 ${w.old_count} 份舊檔案在下次掃描時進入收件匣？`, `Put all ${w.old_count} old files into the inbox at the next scan?`))),
        h('p', { class: 'hint', text: L('加入監看時選擇不收的舊檔案。之後被修改過的會自動收進來。需要的話可以整個資料夾或單一檔案補收。', 'Files you chose not to collect when adding the folder. Any that change later are collected automatically. Collect a folder or single files when you need them.') }),
        w.old_count > w.old.length ? h('p', { class: 'hint', text: L(`只列出前 ${w.old.length} 份。`, `Showing the first ${w.old.length}.`) }) : null,
        h('div', { class: 'skip-groups' }, oldOnes)) : null,
      w.suppressed.length ? h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', { text: L(`不再收錄的檔案 · ${w.suppressed.length}`, `Files no longer collected · ${w.suppressed.length}`) }),
          allButton(w.suppressed.length, 'ignored', L('全部重新收錄', 'Collect all again'), L(`讓這 ${w.suppressed.length} 份檔案在下次掃描時重新進入收件匣？（只有仍在監看資料夾裡的檔案會被收錄）`, `Put all ${w.suppressed.length} files back into the inbox at the next scan? (Only files inside watched folders are collected.)`))),
        h('p', { class: 'hint', text: L('這些檔案的卡片被刪除或連結被移除過，所以掃描會略過它們。依所在資料夾分組，點開可以看個別檔案；「這個資料夾重新收錄」也包含底下的子資料夾。', 'Their cards were deleted or unlinked, so scans skip them. Grouped by folder; open a group to see its files. “Collect this folder again” includes its subfolders.') }),
        h('div', { class: 'skip-groups' }, suppressed)) : null),
    h('footer', { class: 'page-foot' }, h('button', { class: 'btn', type: 'button', onclick: () => go('wall') }, icon('back', 14), L('返回工作牆', 'Back to work wall'))));
}
