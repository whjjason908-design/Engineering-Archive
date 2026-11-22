/* Engineering Archive — The categories-and-tags page and file-name rules.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// ---------------------------------------------------------------- categories and tags
async function vocabChange(path, body, doneText) {
  try {
    S.vocab = await api(path, body);
    S.stale = true;
    S.vocabPick = { categories: new Set(), tags: new Set() };
    await loadOverview(); pruneFilters(); renderRail(); renderVocab();
    if (doneText) toast(typeof doneText === 'function' ? doneText(S.vocab.result) : doneText);
  } catch (e) { toast(e.message, 'error'); }
}
async function showOnWall(filter) {
  Object.assign(S.filters, { categories: [], uncategorized: false, tags: [], kinds: [], folders: [], date_from: '', date_to: '' }, filter);
  S.stateFilter = 'all'; S.query = '';
  await go('wall'); await guard(async () => { await loadCards(true); renderAll(); });
}
const cardsText = (n) => L(`${n} 張卡片`, `${n} card${n === 1 ? '' : 's'}`);
async function mergeDialog(kind, items) {
  const isCat = kind === 'categories';
  let target = items[0].id;
  const choices = h('div', { class: 'stack' }, items.map((it, i) => h('label', { class: 'check' },
    h('input', { type: 'radio', name: 'merge-target', checked: i === 0, onchange: () => { target = it.id; } }),
    (isCat ? it.name : '#' + it.name + (plainGroup(it.group) ? '' : ' · ' + it.group)) + '  ·  ' + cardsText(it.count))));
  const body = h('div', { class: 'stack' }, h('p', { text: L('選要保留的名稱。其他項目會併入它，原本使用它們的卡片會改用保留的名稱；同一張卡片不會重複出現兩次。', 'Choose the name to keep. The others are folded into it and their cards switch to it; no card ends up with it twice.') }), choices);
  const ok = await dialog(isCat ? L('合併分類', 'Merge categories') : L('合併標籤', 'Merge tags'), body,
    [{ label: L('取消', 'Cancel'), value: false }, { label: L('合併', 'Merge'), value: true, primary: true }]);
  if (!ok) return;
  vocabChange(isCat ? '/api/category/merge' : '/api/tag/merge', { target, sources: items.map((it) => it.id).filter((id) => id !== target) },
    (n) => L(`已合併，${n} 張卡片已更新。`, `Merged; ${n} card(s) updated.`));
}
async function deleteVocab(kind, it) {
  const isCat = kind === 'categories', label = isCat ? it.name : '#' + it.name;
  const text = it.count ? L(`從 ${it.count} 張卡片移除「${label}」並刪除這個${isCat ? '分類' : '標籤'}？卡片本身不會被刪除。`, `Remove "${label}" from ${it.count} card(s) and delete it? The cards themselves stay.`)
    : L(`刪除「${label}」？目前沒有卡片使用它。`, `Delete "${label}"? No card uses it.`);
  if (await confirmBox(isCat ? L('刪除分類', 'Delete category') : L('刪除標籤', 'Delete tag'), text, L('刪除', 'Delete'), true)) {
    vocabChange(isCat ? '/api/category/delete' : '/api/tag/delete', { id: it.id }, L('已刪除。', 'Deleted.'));
  }
}
const leafOf = (name) => (parentOf(name) ? name.slice(parentOf(name).length + CAT_SEP.length) : name);
function treeOrder(names) {
  // Top-level categories in their order, each followed by its subcategories.
  const key = (n) => n.toLowerCase();
  const out = [];
  for (const top of names.filter((n) => !parentOf(n))) out.push(top, ...names.filter((n) => parentOf(n) && key(parentOf(n)) === key(top)));
  return [...out, ...names.filter((n) => !out.includes(n))];
}
function followRename(oldName, newName) {
  // Active filters follow a renamed category, including subcategories of a renamed parent.
  S.filters.categories = S.filters.categories.map((c) => {
    if (c.toLowerCase() === oldName.toLowerCase()) return newName;
    if (c.toLowerCase().startsWith(oldName.toLowerCase() + CAT_SEP)) return newName + c.slice(oldName.length);
    return c;
  });
}
async function renameCategory(it) {
  const parent = parentOf(it.name);
  const leaf = await promptBox(L('分類改名', 'Rename category'), L('新名稱（所有使用它的卡片會一起更新）', 'New name (every card using it follows)'), leafOf(it.name), L('改名', 'Rename'));
  if (!leaf || !leaf.trim()) return;
  const name = parent ? parent + CAT_SEP + leaf.trim() : leaf.trim();
  if (name === it.name) return;
  followRename(it.name, name);
  vocabChange('/api/category/rename', { id: it.id, name }, L('已改名。', 'Renamed.'));
}
async function addSubcategory(it) {
  const leaf = await promptBox(L('新增子分類', 'Add a subcategory'), L(`放在「${it.name}」底下的子分類名稱，例如：日本、國內、露營`, `Name of the subcategory under “${it.name}”, e.g. Japan, Local trips`), '', L('新增', 'Add'));
  if (leaf && leaf.trim()) vocabChange('/api/category/create', { name: it.name + CAT_SEP + leaf.trim() }, L('已新增子分類。', 'Subcategory added.'));
}
async function moveCategory(it, all) {
  const tops = all.filter((c) => !c.parent && c.id !== it.id).map((c) => c.name);
  const sel = h('select', { class: 'select' }, h('option', { value: '' }, L('（最上層，不放在任何分類底下）', '(Top level)')),
    tops.map((n) => h('option', { value: n, selected: parentOf(it.name) === n ? '' : null }, n)));
  const ok = await dialog(L('移到…', 'Move to…'), h('div', { class: 'stack' },
    h('p', { text: L(`把「${leafOf(it.name)}」放到哪個分類底下？卡片會跟著更新。`, `Put “${leafOf(it.name)}” under which category? Its cards follow.`) }), sel),
  [{ label: L('取消', 'Cancel'), value: false }, { label: L('移動', 'Move'), value: true, primary: true }]);
  if (!ok) return;
  const name = sel.value ? sel.value + CAT_SEP + leafOf(it.name) : leafOf(it.name);
  if (name === it.name) return;
  followRename(it.name, name);
  vocabChange('/api/category/rename', { id: it.id, name }, L('已移動。', 'Moved.'));
}
async function renameTag(it) {
  const groups = [...new Set(S.vocab.tags.map((t) => t.group))];
  const name = h('input', { class: 'input', type: 'text', value: it.name });
  const group = h('input', { class: 'input', type: 'text', value: plainGroup(it.group) ? '' : it.group, list: 'vocab-groups', placeholder: L('留空 = 未分組', 'Empty = no group') });
  const body = h('div', { class: 'stack' },
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: L('標籤名稱', 'Tag name') }), name),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: L('分組', 'Group') }), group, h('datalist', { id: 'vocab-groups' }, groups.map((g) => h('option', { value: g })))),
    h('p', { class: 'hint', text: L('所有使用這個標籤的卡片會一起更新。', 'Every card using this tag follows.') }));
  const r = await dialog(L('編輯標籤', 'Edit tag'), body, [{ label: L('取消', 'Cancel'), value: null }, { label: L('儲存', 'Save'), primary: true, value: () => ({ name: name.value.trim(), group: group.value.trim() }) }]);
  if (!r || !r.name) return;
  const was = S.filters.tags.findIndex((t) => sameTag(t, it));
  if (was >= 0) S.filters.tags[was] = { name: r.name, group: r.group || '自訂' };
  vocabChange('/api/tag/rename', { id: it.id, ...r }, L('已更新。', 'Updated.'));
}
async function renameGroup(groupName) {
  const name = await promptBox(L('分組改名', 'Rename group'), L('新的分組名稱。若新分組裡已有同名標籤，兩者會自動合併。', 'New group name. Tags that already exist in that group are merged automatically.'), plainGroup(groupName) ? '' : groupName, L('改名', 'Rename'));
  if (name && name !== groupName) vocabChange('/api/tag/group', { group: groupName, new_group: name },
    (r) => (r.merged ? L(`已改名，並合併了 ${r.merged} 個同名標籤。`, `Renamed; ${r.merged} duplicate tag(s) merged.`) : L('已改名。', 'Renamed.')));
}
function vocabRow(kind, it, extra) {
  const picked = S.vocabPick[kind];
  const isCat = kind === 'categories';
  return h('div', { class: 'vrow' + (picked.has(it.id) ? ' vrow-on' : '') },
    h('label', { class: 'vrow-pick' }, h('input', { type: 'checkbox', checked: picked.has(it.id), 'aria-label': L('選取', 'Select') + ' ' + it.name,
      onchange: (e) => { if (e.target.checked) picked.add(it.id); else picked.delete(it.id); renderVocab(); } })),
    h('div', { class: 'vrow-name' + (isCat && it.parent ? ' vrow-child' : ''), text: isCat ? leafOf(it.name) : '#' + it.name, title: it.name }),
    h('button', { class: 'link vrow-count', type: 'button', disabled: !it.count, title: L('在工作牆顯示這些卡片', 'Show these cards on the wall'),
      onclick: () => showOnWall(isCat ? { categories: [it.name] } : { tags: [{ name: it.name, group: it.group }] }) }, cardsText(it.count) + (isCat && !it.parent && it.total > it.visible ? L(`（含子分類 ${it.total}）`, ` (${it.total} with subs)`) : '')),
    h('div', { class: 'vrow-actions' }, extra || null,
      h('button', { class: 'btn btn-small', type: 'button', onclick: () => (isCat ? renameCategory(it) : renameTag(it)) }, isCat ? L('改名', 'Rename') : L('編輯', 'Edit')),
      h('button', { class: 'btn btn-small btn-danger-quiet', type: 'button', onclick: () => deleteVocab(kind, it) }, L('刪除', 'Delete'))));
}
function mergeBar(kind, items) {
  const picked = items.filter((it) => S.vocabPick[kind].has(it.id));
  if (!picked.length) return null;
  return h('div', { class: 'batch batch-sticky' }, h('span', { text: L(`已選 ${picked.length} 個`, `${picked.length} selected`) }),
    h('div', { class: 'batch-actions' },
      h('button', { class: 'btn btn-ink', type: 'button', disabled: picked.length < 2, onclick: () => mergeDialog(kind, picked) }, L('合併…', 'Merge…')),
      h('button', { class: 'link', type: 'button', onclick: () => { S.vocabPick[kind].clear(); renderVocab(); } }, L('取消選取', 'Clear selection'))));
}
// Add a tag on the categories-and-tags page. A name may repeat in another group: #Max
// under 專案 and under 主題 are two different tags.
function newTagRow(v) {
  const groups = [...new Set(v.tags.map((x) => x.group))].filter((g) => !plainGroup(g)).sort();
  const name = h('input', { class: 'input', type: 'text', placeholder: L('新標籤名稱', 'New tag name'), maxlength: '80' });
  const custom = h('input', { class: 'input input-narrow', type: 'text', placeholder: L('新分組名稱', 'New group name'), maxlength: '40', hidden: true });
  const sel = h('select', { class: 'select input-narrow', 'aria-label': L('分組', 'Group'),
    onchange: () => { custom.hidden = sel.value !== '\u0000new'; if (!custom.hidden) custom.focus(); } },
  h('option', { value: '' }, L('不分組', 'No group')), groups.map((g) => h('option', { value: g }, g)), h('option', { value: '\u0000new' }, L('新分組…', 'New group…')));
  const add = () => {
    const n = name.value.trim().replace(/^#/, ''); if (!n) return;
    const group = sel.value === '\u0000new' ? custom.value.trim() : sel.value;
    const twins = v.tags.filter((x) => x.name.toLowerCase() === n.toLowerCase());
    vocabChange('/api/tag/create', { name: n, group }, twins.length
      ? L(`已新增。同名的標籤在其他分組也有（${twins.map((x) => (plainGroup(x.group) ? '不分組' : x.group)).join('、')}），它們是不同的標籤。`, `Added. Tags with this name also exist in other groups; they are separate tags.`)
      : L('已新增標籤。', 'Tag added.'));
  };
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  return h('div', { class: 'stack' },
    h('div', { class: 'inline new-tag' }, name, sel, custom, h('button', { class: 'btn btn-ink', type: 'button', onclick: add }, icon('plus', 14), L('新增標籤', 'Add tag'))),
    h('p', { class: 'hint', text: L('同一個名稱可以放在不同分組，代表不同意思，例如「人物 · 小美」和「寵物 · 小美」。', 'The same name can sit in different groups with different meanings, e.g. “Person · Max” and “Pet · Max”.') }));
}
function renderVocab() {
  const v = S.vocab || { categories: [], tags: [] }, page = $('page'), keep = page.scrollTop;
  const needle = (S.vocabFind || '').trim().toLowerCase();
  // categories
  const newCat = h('input', { class: 'input', type: 'text', placeholder: L('新分類名稱', 'New category name'), maxlength: '80' });
  const addCat = () => { const name = newCat.value.trim(); if (name) vocabChange('/api/category/create', { name }, L('已新增分類。', 'Category added.')); };
  newCat.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addCat(); } });
  const byName = new Map(v.categories.map((c) => [c.name, c]));
  const ordered = treeOrder(v.categories.map((c) => c.name)).map((n) => byName.get(n));
  const catRows = ordered.map((it) => {
    const sibs = ordered.filter((x) => (x.parent || '') === (it.parent || '')), i = sibs.indexOf(it);
    const hasKids = !it.parent && v.categories.some((x) => x.parent === it.name);
    return vocabRow('categories', it, [
      h('button', { class: 'btn btn-small btn-icon-small', type: 'button', disabled: i === 0, 'aria-label': L('上移', 'Move up'), title: L('上移', 'Move up'), onclick: () => vocabChange('/api/category/move', { id: it.id, step: -1 }) }, '↑'),
      h('button', { class: 'btn btn-small btn-icon-small', type: 'button', disabled: i === sibs.length - 1, 'aria-label': L('下移', 'Move down'), title: L('下移', 'Move down'), onclick: () => vocabChange('/api/category/move', { id: it.id, step: 1 }) }, '↓'),
      it.parent ? null : h('button', { class: 'btn btn-small', type: 'button', onclick: () => addSubcategory(it) }, L('＋子分類', '+ Sub')),
      hasKids ? null : h('button', { class: 'btn btn-small', type: 'button', onclick: () => moveCategory(it, v.categories) }, L('移到…', 'Move…'))]);
  });
  // tags, grouped
  const shown = v.tags.filter((t) => !needle || t.name.toLowerCase().includes(needle) || t.group.toLowerCase().includes(needle));
  const groups = [...new Set(shown.map((t) => t.group))];
  const find = h('input', { class: 'input', type: 'search', value: S.vocabFind || '', placeholder: L('找標籤或分組…', 'Find a tag or group…'), 'aria-label': L('找標籤', 'Find tags') });
  find.addEventListener('input', () => { S.vocabFind = find.value; const pos = find.selectionStart; renderVocab(); const f = document.querySelector('#page input[type=search]'); if (f) { f.focus(); f.setSelectionRange(pos, pos); } });
  const tagBlocks = groups.map((g) => {
    const rows = shown.filter((t) => t.group === g);
    return h('div', { class: 'vgroup' },
      h('div', { class: 'vgroup-head' }, h('span', { class: 'vgroup-name', text: plainGroup(g) ? L('未分組', 'No group') : g }),
        h('span', { class: 'hint', text: L(`${rows.length} 個標籤`, `${rows.length} tag(s)`) }),
        h('button', { class: 'link', type: 'button', onclick: () => renameGroup(g) }, plainGroup(g) ? L('移到分組…', 'Move to a group…') : L('分組改名…', 'Rename group…'))),
      rows.map((t) => vocabRow('tags', t)));
  });
  fill(page, 
    h('header', { class: 'page-head' },
      h('div', { class: 'title-block' }, h('div', { class: 'micro eyebrow' }, h('span', { class: 'hatch-mark' }), 'CATEGORIES & TAGS'), h('h1', { text: L('分類與標籤', 'Categories & tags') })),
      h('p', { class: 'hint', text: L('在這裡改名、合併或刪除，所有使用它的卡片會一起更新；卡片本身不會被刪除。勾選兩個以上可以合併。', 'Rename, merge or delete here and every card using it follows; cards themselves are never deleted. Tick two or more to merge.') })),
    h('div', { class: 'form' },
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', { text: L(`分類 · ${v.categories.length}`, `Categories · ${v.categories.length}`) }),
          h('div', { class: 'inline' }, newCat, h('button', { class: 'btn btn-ink', type: 'button', onclick: addCat }, icon('plus', 14), L('新增', 'Add')),
            h('button', { class: 'btn', type: 'button', onclick: () => presetDialog() }, L('預設分類…', 'Starter set…')))),
        h('p', { class: 'hint', text: L('這裡的順序就是左側欄的順序。「＋子分類」可以在分類底下再分一層（例如 旅行 › 日本、國內）；「移到…」可以把分類放進別的分類底下或移回最上層。點大類會同時顯示它所有子分類的卡片。不想用子分類的話，照舊用「分類＋標籤」整理即可。', 'This is the sidebar order. “+ Sub” adds one level under a category (e.g. Travel › Japan); “Move…” puts a category under another or back at the top. Choosing a parent shows the cards of all its subcategories. Subcategories are optional.') }),
        mergeBar('categories', v.categories),
        catRows.length ? h('div', { class: 'vlist' }, catRows) : h('p', { class: 'hint', text: L('還沒有分類。', 'No categories yet.') })),
      nameRulesPanel(),
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', { text: L(`標籤 · ${v.tags.length}`, `Tags · ${v.tags.length}`) }), find),
        newTagRow(v),
        mergeBar('tags', v.tags),
        tagBlocks.length ? h('div', { class: 'vlist' }, tagBlocks) : h('p', { class: 'hint', text: needle ? L('沒有符合的標籤。', 'No matching tags.') : L('還沒有標籤。', 'No tags yet.') }))),
    h('footer', { class: 'page-foot' }, h('button', { class: 'btn', type: 'button', onclick: () => go('wall') }, icon('back', 14), L('返回工作牆', 'Back to work wall'))));
  page.scrollTop = keep;
}

// ---------------------------------------------------------------- file-name rules
// "A file whose name contains these words (and none of those) gets these categories and tags."
// Plain text, no AI: the user writes the words; the program only checks whether they are in the name.
const splitWords = (s) => [...new Set(String(s || '').split(/[、,，;；\n]+/).map((w) => w.trim()).filter(Boolean))];
const quoteWords = (ws, joiner) => ws.map((w) => '「' + w + '」').join(joiner);
function ruleText(r) {
  const out = [...r.categories.map((c) => L('分類 ', 'category ') + c), ...r.tags.map((x) => tagLabel(x))];
  if (r.classify) out.push(L('直接完成整理', 'mark as organized'));
  return { when: L('檔名', 'Name') + (r.folders ? L('或資料夾', ' or folder') : '') + L('含', ' has ') + quoteWords(r.keywords, L('或', ' or ')) +
      (r.exclude.length ? L('，但不含', ', but not ') + quoteWords(r.exclude, L('、', ', ')) : ''),
    then: out.join(L('、', ', ')) };
}
function ruleScope(r) {
  if (!r.roots.length) return L('所有監看資料夾', 'All watched folders');
  const roots = (S.nameRules && S.nameRules.roots) || [];
  return r.roots.map((path) => { const x = roots.find((y) => y.path === path); return x ? shortPath(x.display) : shortPath(path) + L('（目前沒有監看）', ' (not watched now)'); }).join(L('、', ', '));
}
const shortPath = (p) => { const parts = String(p).split(/[\\/]/).filter(Boolean); return parts.slice(-2).join('\\'); };
async function nameRuleChange(path, body, done) {
  await guard(async () => { S.nameRules = await api(path, body); renderVocab(); if (done) toast(done); });
}
function nameRulesPanel() {
  const data = S.nameRules || { rules: [], roots: [] };
  const rows = data.rules.map((r, i) => {
    const txt = ruleText(r);
    return h('div', { class: 'vrow nrule' + (r.enabled ? '' : ' nrule-off') },
      h('div', { class: 'nrule-text' },
        h('div', { class: 'nrule-when', text: txt.when }),
        h('div', { class: 'nrule-then' }, h('span', { class: 'nrule-arrow', text: '→ ' }), txt.then),
        h('div', { class: 'hint', text: ruleScope(r) + (r.enabled ? '' : L(' · 已停用', ' · off')) })),
      h('div', { class: 'inline nrule-actions' },
        h('button', { class: 'btn btn-small btn-icon-small', type: 'button', disabled: i === 0, title: L('上移', 'Move up'), 'aria-label': L('上移', 'Move up'), onclick: () => nameRuleChange('/api/namerules/move', { id: r.id, step: -1 }) }, '↑'),
        h('button', { class: 'btn btn-small btn-icon-small', type: 'button', disabled: i === data.rules.length - 1, title: L('下移', 'Move down'), 'aria-label': L('下移', 'Move down'), onclick: () => nameRuleChange('/api/namerules/move', { id: r.id, step: 1 }) }, '↓'),
        h('button', { class: 'btn btn-small', type: 'button', onclick: () => nameRuleDialog(r) }, L('編輯', 'Edit')),
        h('button', { class: 'btn btn-small', type: 'button', disabled: !r.enabled, onclick: () => applyNameRule(r.id) }, L('套用到現有卡片…', 'Apply to cards…')),
        h('button', { class: 'btn btn-small', type: 'button', onclick: () => nameRuleChange('/api/namerules/enable', { id: r.id, enabled: !r.enabled }) }, r.enabled ? L('停用', 'Turn off') : L('啟用', 'Turn on')),
        h('button', { class: 'btn btn-small btn-danger', type: 'button', onclick: async () => {
          if (await confirmBox(L('刪除規則', 'Delete rule'), L('刪除這條規則？已經加上的分類和標籤會留著。', 'Delete this rule? Categories and tags it already added stay.'), L('刪除', 'Delete'), true))
            nameRuleChange('/api/namerules/delete', { id: r.id }, L('已刪除規則。', 'Rule deleted.'));
        } }, L('刪除', 'Delete'))));
  });
  return h('section', { class: 'panel', id: 'name-rules' },
    h('div', { class: 'panel-head' }, h('h2', { text: L(`依檔名自動加標籤 · ${data.rules.length}`, `Tags from file names · ${data.rules.length}`) }),
      h('button', { class: 'btn btn-ink', type: 'button', onclick: () => nameRuleDialog(null) }, icon('plus', 14), L('新增規則', 'New rule'))),
    h('p', { class: 'hint', text: L('監看資料夾收進新檔案時，檔名含有關鍵字就自動加上你指定的分類和標籤，不用把檔案分到不同資料夾。只比對文字，不用 AI；大小寫、全形半形視為相同。好幾條規則同時符合時全部套用。已經在牆上的卡片可以按「套用到現有卡片…」補上，收件匣和已整理的卡片可以分開選；已整理的卡片只會補上分類和標籤。',
      'When a watched folder collects a new file whose name has a keyword, it gets the categories and tags you chose — no need to sort files into folders. Plain text, no AI; case and full/half width are ignored. Every matching rule applies. “Apply to cards…” adds a rule to cards already on the wall — inbox and organized cards can be chosen separately; organized cards only gain categories and tags.') }),
    rows.length ? h('div', { class: 'vlist' }, rows) : h('p', { class: 'hint', text: L('還沒有規則。例如：檔名含「帳單」→ #帳單。', 'No rules yet. For example: name has “bill” → #bills.') }));
}
async function openNameRules() {
  await go('vocab');
  const el = document.getElementById('name-rules');
  if (el) el.scrollIntoView({ block: 'start' });
}
// Apply a saved rule to cards already on the wall. p: its preview (counts); fetched when not given.
// Inbox cards are ticked by default; organized cards only on request, and they only gain
// categories and tags — they stay organized. Returns false when the user cancelled.
async function applyNameRule(id, p, saved) {
  return guard(async () => {
    if (!p) {
      const rule = ((S.nameRules && S.nameRules.rules) || []).find((r) => r.id === id);
      p = (await api('/api/namerules/preview', { id, rule: rule ? { ...rule, scope: rule.roots.length ? 'some' : 'all' } : {} })).preview;
    }
    if (!p.inbox && !p.organized) {
      if (!saved) toast(L('目前沒有符合這條規則的卡片。', 'No cards match this rule now.'));
      else toast(L('已儲存規則。', 'Rule saved.'));
      return false;
    }
    const pick = { inbox: p.inbox > 0, organized: false };
    const box = (key, n, label, hint) => h('label', { class: 'check' + (n ? '' : ' is-off') },
      h('input', { type: 'checkbox', checked: pick[key], disabled: !n, onchange: (e) => { pick[key] = e.target.checked; } }),
      h('span', {}, h('b', { text: label }), h('span', { class: 'hint', text: ' ' + hint })));
    const body = h('div', { class: 'stack' },
      h('p', { text: saved ? L('規則已儲存，之後收進來的新檔案會自動套用。現有卡片中也有符合的，要現在一起加上嗎？', 'Saved; new files will get it. Some existing cards match too. Add it to them now?')
        : L('把這條規則的分類和標籤加到現有的卡片上。', 'Add this rule’s categories and tags to existing cards.') }),
      box('inbox', p.inbox, L(`收件匣 ${p.inbox} 張`, `${p.inbox} in the inbox`), L('（勾了「直接完成整理」的規則會順便完成整理）', '(a rule set to finish organizing also finishes them)')),
      box('organized', p.organized, L(`已整理 ${p.organized} 張`, `${p.organized} organized`), L('（只補上分類和標籤，仍是已整理）', '(only gain categories and tags; stay organized)')),
      h('p', { class: 'hint', text: L('只會加，不會拿掉卡片原有的分類和標籤。', 'Only adds; nothing already on a card is removed.') }));
    const ok = await dialog(L('套用到現有卡片', 'Apply to existing cards'), body,
      [{ label: saved ? L('先不用', 'Not now') : L('取消', 'Cancel'), value: false }, { label: L('套用', 'Apply'), value: true, primary: true }]);
    if (!ok || !(pick.inbox || pick.organized)) { if (saved) toast(L('已儲存規則。', 'Rule saved.')); return false; }
    const r = await api('/api/namerules/apply', { id, inbox: pick.inbox, organized: pick.organized });
    S.stale = true; await loadOverview();
    toast(r.changed ? L(`已更新 ${r.changed} 張卡片。`, `${r.changed} cards updated.`) : L('沒有需要更新的卡片（都已經有這些分類和標籤）。', 'No card needed it (they already have these).'));
    return true;
  });
}
async function nameRuleDialog(rule) {
  const st = rule ? { keywords: rule.keywords.join('、'), exclude: rule.exclude.join('、'), folders: rule.folders, roots: [...rule.roots], scope: rule.roots.length ? 'some' : 'all',
    categories: [...rule.categories], tags: rule.tags.map((x) => ({ ...x })), classify: rule.classify }
    : { keywords: '', exclude: '', folders: false, roots: [], scope: 'all', categories: [], tags: [], classify: false };
  const draft = { pendingTag: '', pendingGroup: '', pendingCategory: '' };
  const roots = (S.nameRules && S.nameRules.roots) || [];
  const body = h('div', { class: 'stack nrule-form' });
  const result = h('div', { class: 'nrule-preview' });
  let last = null, timer = 0, seq = 0;
  const value = () => ({ keywords: splitWords(st.keywords), exclude: splitWords(st.exclude), folders: st.folders, roots: st.scope === 'all' ? [] : st.roots, scope: st.scope,
    categories: st.categories, tags: st.tags, classify: st.classify });
  const showPreview = () => {
    if (!splitWords(st.keywords).length) { fill(result, h('p', { class: 'hint', text: L('輸入關鍵字後，這裡會列出符合的卡片。', 'Type keywords to see which cards match.') })); return; }
    const p = last;
    if (!p) { fill(result, h('p', { class: 'hint', text: L('計算中…', 'Checking…') })); return; }
    fill(result,
      h('p', { class: 'nrule-count', text: L(`目前符合 ${p.total} 張卡片：收件匣 ${p.inbox} 張（可以套用）`, `${p.total} cards match now: ${p.inbox} in the inbox (can be applied)`) +
        (p.organized ? L(`、已整理 ${p.organized} 張（儲存後可選擇一起補上）`, `, ${p.organized} organized (can be included after saving)`) : '') + L('。之後收進來的新檔案會自動套用。', '. New files collected later get it automatically.') }),
      p.sample.length ? h('ul', { class: 'nrule-sample' }, p.sample.slice(0, 12).map((x) => h('li', {}, h('span', { text: x.names.join('、') }),
        x.state !== 'unclassified' ? h('span', { class: 'hint', text: x.state === 'ignored' ? L(' · 已忽略', ' · ignored') : L(' · 已整理', ' · organized') }) : null))) : null,
      p.sample.length > 12 ? h('p', { class: 'hint', text: L(`…還有 ${p.total - 12} 張`, `…and ${p.total - 12} more`) }) : null,
      ...p.overlaps.map((o) => h('div', { class: 'nrule-overlap' },
        h('p', { text: L(`其中 ${o.count} 張也符合規則 ${quoteWords(o.keywords, '或')}，兩條規則都會套用：`, `${o.count} of them also match the rule ${quoteWords(o.keywords, ' or ')}; both rules apply: `) + o.titles.join('、') + (o.count > o.titles.length ? '…' : '') }),
        h('button', { class: 'btn btn-small', type: 'button', onclick: () => {
          st.exclude = [...new Set([...splitWords(st.exclude), ...o.keywords])].join('、'); draw(); ask();
        } }, L('不要重疊：把 ', 'Keep apart: add ') + quoteWords(o.keywords, L('、', ', ')) + L(' 加到「不含」', ' to “but not”')))));
  };
  const ask = () => {
    clearTimeout(timer); last = null; showPreview();
    if (!splitWords(st.keywords).length) return;
    const mine = ++seq;
    timer = setTimeout(async () => {
      try { const r = await api('/api/namerules/preview', { id: rule ? rule.id : '', rule: value() }); if (mine === seq) { last = r.preview; showPreview(); } }
      catch (e) { if (mine === seq) fill(result, h('p', { class: 'hint', text: e.message })); }
    }, 250);
  };
  const words = (key, label, hint) => {
    const input = h('input', { class: 'input', type: 'text', value: st[key], maxlength: '600', placeholder: hint });
    input.addEventListener('input', () => { st[key] = input.value; ask(); });
    return h('label', { class: 'field' }, h('span', { class: 'field-label', text: label }), input);
  };
  const draw = () => {
    fill(body,
      words('keywords', L('檔名含有（好幾個用「、」或逗號分開，符合任一個就算）', 'Name contains (separate with commas; any one counts)'), L('例如：帳單、账单', 'e.g. bill, invoice')),
      words('exclude', L('但不含（選填）', 'But not (optional)'), L('例如：草稿', 'e.g. draft')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.folders, onchange: (e) => { st.folders = e.target.checked; ask(); } }),
        h('span', { text: L('也比對檔案所在的資料夾名稱（例如放在「收據」資料夾裡的檔案也算）', 'Also look at the folder names (files inside a “Receipts” folder count too)') })),
      h('div', { class: 'field-label', text: L('會符合哪些', 'What it matches') }), result,
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: L('加上分類', 'Add categories') }),
        st.categories.length ? h('div', { class: 'chips' }, st.categories.map((c, i) => h('button', { class: 'chip chip-on', type: 'button', onclick: () => { st.categories.splice(i, 1); draw(); } }, c, icon('close', 10)))) : null,
        categoryPicker(st.categories, draw, draft)),
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: L('加上標籤', 'Add tags') }),
        st.tags.length ? h('div', { class: 'chips' }, st.tags.map((x, i) => h('button', { class: 'chip chip-on', type: 'button', onclick: () => { st.tags.splice(i, 1); draw(); } }, tagLabel(x), icon('close', 10)))) : null,
        tagPicker(st.tags, draw, draft, { inDialog: true })),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.classify, onchange: (e) => { st.classify = e.target.checked; } }),
        h('span', { text: L('直接完成整理（不留在收件匣，直接上工作牆）', 'Mark as organized (skip the inbox)') })),
      roots.length > 1 || st.roots.length ? h('div', { class: 'field' }, h('span', { class: 'field-label', text: L('套用在', 'Applies to') }),
        h('label', { class: 'check' }, h('input', { type: 'radio', name: 'nr-scope', checked: st.scope === 'all', onchange: () => { st.scope = 'all'; draw(); ask(); } }), h('span', { text: L('所有監看資料夾', 'All watched folders') })),
        h('label', { class: 'check' }, h('input', { type: 'radio', name: 'nr-scope', checked: st.scope === 'some', onchange: () => { st.scope = 'some'; if (!st.roots.length && roots.length) st.roots = [roots[0].path]; draw(); ask(); } }),
          h('span', { text: L('只有這些資料夾（含裡面的子資料夾）：', 'Only these folders (and what is inside them):') })),
        st.scope === 'some' ? h('div', { class: 'stack nrule-roots' },
          // folders being watched, and folders this rule names that are not watched any more (so they can be unticked)
          [...roots.map((r) => ({ path: r.path, label: r.display, gone: false })),
           ...st.roots.filter((x) => !roots.some((r) => r.path === x)).map((x) => ({ path: x, label: x, gone: true }))].map((r) => h('label', { class: 'check' },
            h('input', { type: 'checkbox', checked: st.roots.includes(r.path), onchange: (e) => { st.roots = e.target.checked ? [...st.roots, r.path] : st.roots.filter((x) => x !== r.path); ask(); } }),
            h('span', { class: 'file-path', text: r.label }), r.gone ? h('span', { class: 'hint', text: L('（目前沒有監看）', ' (not watched now)') }) : null))) : null) : null);
    showPreview();
  };
  draw(); ask();
  for (;;) {
    const ok = await dialog(rule ? L('編輯檔名規則', 'Edit file-name rule') : L('新增檔名規則', 'New file-name rule'), body,
      [{ label: L('取消', 'Cancel'), value: false }, { label: L('儲存', 'Save'), value: true, primary: true }], { wide: true });
    if (!ok) return;
    // Text typed in the pickers but not added yet counts, as in the card editor.
    const cat = typedText(draft, 'category');
    if (cat && !st.categories.some((c) => fold(c) === fold(cat))) st.categories.push(cat.replace(/\s*›\s*|\s+>\s+/g, CAT_SEP));
    const tg = typedText(draft, 'tag').replace(/^#/, '');
    if (tg && !st.tags.some((x) => sameTag(x, { name: tg, group: draft.pendingGroup || '自訂' }))) st.tags.push({ name: tg, group: draft.pendingGroup || '自訂' });
    draft.pendingCategory = draft.pendingTag = '';
    try {
      S.nameRules = await api('/api/namerules/save', { id: rule ? rule.id : '', rule: value() });
      const saved = S.nameRules.id;
      await loadOverview(); renderVocab();
      const p = (await api('/api/namerules/preview', { id: saved, rule: value() })).preview;
      await applyNameRule(saved, p, true);
      return;
    } catch (e) { toast(e.message, 'error'); draw(); }
  }
}
