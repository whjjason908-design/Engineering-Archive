/* Engineering Archive — Several cards at once (batch bar, merge) and the filter pop-ups.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// ---------------------------------------------------------------- batch actions
function selectedItems() { return [...S.selected.entries()].map(([id, revision]) => ({ id, revision })); }
async function runBatch(body, doneText) {
  await guard(async () => {
    const items = selectedItems();
    const result = await api('/api/cards/batch', { items, ...body });
    if (result.failed.length) toast(L(`完成 ${result.done} 張，${result.failed.length} 張未變更（可能已在別處修改）。`, `${result.done} done, ${result.failed.length} unchanged (possibly edited elsewhere).`), 'error');
    else if (body.delete) toast(doneText(result.done), null, { label: L('復原', 'Undo'), run: () => undoDelete(items.map((x) => x.id)) }, result.done ? 'remove' : null);
    else toast(doneText(result.done), null, null, result.done ? 'batch' : null);
    S.selected.clear(); S.anchor = null; S.stale = false;
    if (body.delete && S.detailId && !S.cards.some((c) => c.id === S.detailId && !S.selected.has(c.id))) { S.detailId = null; S.detail = null; }
    await refresh();
  });
}
// One name to add to every selected card, optionally finishing their organisation in the same step.
async function batchAdd(kind) {
  const picked = Windowed.picked();
  const open = picked.some((c) => c.organize_state === 'unclassified');
  const isCat = kind === 'category';
  const chosen = [], draft = { pendingTag: '', pendingGroup: '', pendingCategory: '' };
  const finish = h('input', { type: 'checkbox', checked: open });
  const holder = h('div', { class: 'stack' });
  const chipsOf = () => h('div', { class: 'chips' }, chosen.map((t, i) => h('button', { class: 'chip chip-on', type: 'button', title: L('移除', 'Remove'),
    onclick: () => { chosen.splice(i, 1); draw(); } }, isCat ? t : tagLabel(t), icon('close', 10))));
  const draw = () => fill(holder, chipsOf(), isCat ? categoryPicker(chosen, draw, draft) : tagPicker(chosen, draw, draft, { noSave: true }));
  draw();
  const body = h('div', { class: 'stack' }, holder,
    open ? h('label', { class: 'check' }, finish, L('同時完成整理（移出收件匣）', 'Also mark as classified (leave the inbox)')) : null,
    h('p', { class: 'hint', text: L(`會加到勾選的 ${picked.length} 張卡片，原有的分類與標籤保留。`, `Added to the ${picked.length} selected cards; existing ones are kept.`) }));
  const r = await dialog(isCat ? L('加入分類', 'Add categories') : L('加入標籤', 'Add tags'), body,
    [{ label: L('取消', 'Cancel'), value: null }, { label: L('加入', 'Add'), primary: true, value: () => ({ finish: open && finish.checked }) }], { wide: true });
  if (!r) return;
  // Text typed but not yet added counts too.
  if (isCat && typedText(draft, 'category')) chosen.push(typedText(draft, 'category'));
  if (!isCat && typedText(draft, 'tag')) chosen.push({ name: typedText(draft, 'tag').replace(/^#/, ''), group: draft.pendingGroup || '自訂' });
  if (!chosen.length) return;
  const add = isCat ? { add_categories: chosen } : { add_tags: chosen };
  if (r.finish) add.state = 'classified';
  runBatch(add, (d) => (r.finish ? L(`已為 ${d} 張加入並完成整理。`, `Added and classified ${d}.`) : L(`已為 ${d} 張加入。`, `Added to ${d}.`)));
}
// Remove categories or tags from every selected card (1.9.10): tick the ones to remove from what these cards have.
async function batchRemove(kind) {
  const picked = Windowed.picked();
  const isCat = kind === 'category';
  const keyOf = (x) => (isCat ? x.toLowerCase() : (x.group || '').toLowerCase() + '\u0000' + x.name.toLowerCase());
  const found = new Map();                       // key -> { value, count }
  for (const c of picked) for (const x of (isCat ? c.categories : c.tags) || []) {
    const k = keyOf(x); const e = found.get(k) || { value: x, count: 0 }; e.count += 1; found.set(k, e);
  }
  const entries = [...found.values()].sort((a, b) => b.count - a.count || String(isCat ? a.value : tagLabel(a.value)).localeCompare(String(isCat ? b.value : tagLabel(b.value))));
  if (!entries.length) { toast(isCat ? L('勾選的卡片沒有分類。', 'The selected cards have no categories.') : L('勾選的卡片沒有標籤。', 'The selected cards have no tags.')); return; }
  const chosen = new Set();
  const list = h('div', { class: 'pop-list defaults-list' }, entries.map((e) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', onchange: (ev) => { if (ev.target.checked) chosen.add(e); else chosen.delete(e); } }),
    isCat ? e.value : tagLabel(e.value), h('span', { class: 'hint', text: ` ${e.count}/${picked.length}` }))));
  const body = h('div', { class: 'stack' }, list,
    h('p', { class: 'hint', text: L(`勾選要從這 ${picked.length} 張卡片拿掉的${isCat ? '分類' : '標籤'}，右邊數字是有這一項的張數。其他的保留；${isCat ? '分類' : '標籤'}本身不會被刪除，要刪除請到「分類與標籤」管理頁。`,
      `Tick what to take off these ${picked.length} cards; the number is how many of them have it. Everything else stays, and the ${isCat ? 'categories' : 'tags'} themselves are not deleted (use Categories & tags for that).`) }));
  const ok = await dialog(isCat ? L('移除分類', 'Remove categories') : L('移除標籤', 'Remove tags'), body,
    [{ label: L('取消', 'Cancel'), value: false }, { label: L('移除', 'Remove'), primary: true, value: true }], { wide: true });
  if (!ok || !chosen.size) return;
  const values = [...chosen].map((e) => e.value);
  runBatch(isCat ? { remove_categories: values } : { remove_tags: values.map((x) => ({ name: x.name, group: x.group || '' })) },
    (d) => L(`已從 ${d} 張卡片移除。`, `Removed from ${d} cards.`));
}
async function batchDelete() {
  const n = S.selected.size;
  const skip = h('input', { type: 'checkbox', checked: true });
  const body = h('div', { class: 'stack' },
    h('p', { text: L(`刪除勾選的 ${n} 張卡片？只會刪除卡片與連結，原始檔案不會被刪除。`, `Delete the ${n} selected cards? Only cards and links are removed; original files stay.`) }),
    h('label', { class: 'check' }, skip, L('監看資料夾裡的這些檔案，之後掃描不要再收進來（可在「監看來源」恢復）', 'Do not collect these files from watched folders again (can be undone under Watched)')),
    h('p', { class: 'hint', text: L('勾選時，同一個位置的檔案（即使存了新版本）都不會再收進來，可到「監看來源」→「不再收錄的檔案」恢復。取消勾選的話，下次掃描會重新進入收件匣。檔案更新了不必刪卡片：程式會自動採用新版本。',
      'When ticked, files at these places are not collected again, even new versions; undo under Watched → Files not collected. Untick to have them come back to the inbox at the next scan. An updated file does not need a new card: the card follows the new version.') }));
  const ok = await dialog(L('刪除卡片', 'Delete cards'), body, [{ label: L('取消', 'Cancel'), value: false }, { label: L(`刪除 ${n} 張`, `Delete ${n}`), value: true, primary: true, danger: true }]);
  if (ok) runBatch({ delete: true, forget: skip.checked }, (d) => L(`已把 ${d} 張卡片移到「最近刪除」，原始檔案未變更。`, `${d} cards moved to Recently deleted; original files untouched.`));
}
function renderBatch() {
  const bar = $('batch'); if (!bar) return;
  const n = S.selected.size;
  const inbox = S.stateFilter === 'unclassified';
  if (!n && !inbox) { if (!bar.hidden) barOut(bar); return; }
  const shown = !bar.hidden && !bar.classList.contains('m-leaving');
  const interrupted = barStay(bar);
  const all = S.cards.length && n >= S.cards.length && S.cards.every((c) => S.selected.has(c.id));
  const selectAll = h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: all, disabled: !S.cards.length,
    onchange: (e) => { if (e.target.checked) { S.cards.forEach((c) => S.selected.set(c.id, c.revision)); renderResults(); } else clearSelection(); } }),
  n ? L(`已選 ${n} 張`, `${n} selected`) : L('全選', 'Select all'));
  const picked = Windowed.picked();
  const canMerge = picked.length >= 2 && picked.length <= 100;
  const buttons = !n ? [h('span', { class: 'hint', text: L('勾選卡片後可一次整理多張。按住 Shift 再勾選，可以選取一整段。', 'Tick cards to organise several at once. Shift-click ticks a whole range.') })] : [
    TakeFiles.batchButton(),
    picked.some((c) => c.organize_state !== 'classified') ? h('button', { class: 'btn btn-ink', type: 'button', onclick: () => runBatch({ state: 'classified' }, (d) => L(`${d} 張已完成整理。`, `${d} classified.`)) }, L('完成整理', 'Mark classified')) : null,
    h('button', { class: 'btn', type: 'button', onclick: () => batchAdd('category') }, L('加分類…', 'Add category…')),
    h('button', { class: 'btn', type: 'button', onclick: () => batchAdd('tag') }, L('加標籤…', 'Add tag…')),
    picked.some((c) => (c.categories || []).length) ? h('button', { class: 'btn', type: 'button', onclick: () => batchRemove('category') }, L('移除分類…', 'Remove category…')) : null,
    picked.some((c) => (c.tags || []).length) ? h('button', { class: 'btn', type: 'button', onclick: () => batchRemove('tag') }, L('移除標籤…', 'Remove tag…')) : null,
    n===2?Desk.launcher('batch',()=>Array.from(S.selected.keys())):null,
    canMerge ? h('button', { class: 'btn', type: 'button', onclick: () => mergeSelected(picked) }, L('合併成一張…', 'Merge into one…')) : null,
    picked.some((c) => c.organize_state !== 'ignored') ? h('button', { class: 'btn', type: 'button', onclick: () => runBatch({ state: 'ignored' }, (d) => L(`${d} 張已忽略。`, `${d} ignored.`)) }, L('忽略', 'Ignore')) : null,
    picked.some((c) => c.organize_state === 'ignored') ? h('button', { class: 'btn', type: 'button', onclick: () => runBatch({ state: 'unclassified' }, (d) => L(`${d} 張已移回收件匣。`, `${d} moved to the inbox.`)) }, L('移回收件匣', 'Back to inbox')) : null,
    h('button', { class: 'btn', type: 'button', title: L('產生列出這些卡片代號與檔名的提示詞，AI 回覆後能準確對回每張卡片', 'Make a prompt listing these cards’ codes and file names, so the AI’s answer maps back to each card'),
      onclick: () => { S.impCards = [...S.selected.keys()].slice(0, 100); S.impPrompt = null; go('import'); } }, L('交給 AI 整理…', 'Ask AI…')),
    h('button', { class: 'btn btn-danger-quiet', type: 'button', onclick: batchDelete }, L('刪除…', 'Delete…')),
    h('button', { class: 'link', type: 'button', onclick: clearSelection }, L('取消選取', 'Clear selection')),
  ];
  Desk.sync();
  bar.classList.toggle('lab-batch-picked', Boolean(n));
  fill(bar, selectAll, h('div', { class: 'batch-actions' }, buttons), n ? Studio.batchMenu(buttons) : null);
  if (!shown || interrupted) barIn(bar, interrupted);
}
// Merge cards in any state into one of them; the others' text is kept in its notes.
async function mergeSelected(picked) {
  picked = await guard(() => WallPages.forMerge(picked));
  if (!picked) return;
  let main = picked[0].id;
  const stateName = (s) => ({ classified: L('已整理', 'organized'), unclassified: L('未整理', 'not organized'), ignored: L('已忽略', 'ignored') })[s];
  const body = h('div', { class: 'stack' },
    h('p', { class: 'hint', text: L('選一張當主卡：合併後沿用它的標題、概括、日期、封面和整理狀態。其他卡片的標題、概括和備註會接在主卡的備註後面；分類、標籤和附件全部合在一起。原始檔案不會被移動或修改。',
      'Pick the card to keep: its title, summary, date, cover and state stay. The others’ titles, summaries and notes are added after its notes; categories, tags and files are combined. Originals are not moved or changed.') }),
    h('div', { class: 'stack merge-list' }, picked.map((c) => h('label', { class: 'check check-top' },
      h('input', { type: 'radio', name: 'merge-main', checked: c.id === main, onchange: () => { main = c.id; } }),
      h('span', {}, h('strong', { text: c.title }), h('span', { class: 'hint', text: ` · ${stateName(c.organize_state)} · ` + L(`${c.attachments.length} 份檔案`, `${c.attachments.length} files`) +
        (c.summary ? L(' · 有概括', ' · has a summary') : '') }))))));
  if (!(await dialog(L(`合併 ${picked.length} 張卡片`, `Merge ${picked.length} cards`), body,
    [{ label: L('取消', 'Cancel'), value: false }, { label: L('合併', 'Merge'), value: true, primary: true }], { wide: true }))) return;
  await guard(async () => {
    const result = await api('/api/cards/merge', { main, items: picked.map((c) => ({ id: c.id, revision: c.revision })) });
    S.selected.clear(); S.detailId = result.card.id; await refresh();
    toast(L('已合併。被併掉的卡片可以在「最近刪除」找回原本的樣子。', 'Merged. The cards merged in can be found as they were under Recently deleted.'));
  });
}

// Split files out of a card. Each new card chooses what it copies from this one; the rest starts empty.
const SPLIT_FIELDS = () => [['title', L('標題', 'Title')], ['categories', L('分類', 'Categories')], ['tags', L('標籤', 'Tags')],
  ['summary', L('概括', 'Summary')], ['notes', L('備註', 'Notes')]];
async function splitDialog(c) {
  const out = new Set();                 // attachment ids going out
  let together = false;                  // all ticked files into one new card
  let inbox = c.organize_state !== 'classified';
  const keep = new Map();                // new-card key -> Set of fields copied
  const defaults = () => new Set(['categories', 'tags']);
  const box = h('div', { class: 'stack split-form' });
  const keyOf = (ids) => (together ? 'together' : ids[0]);
  const parts = () => {
    const ids = c.attachments.filter((a) => out.has(a.id)).map((a) => a.id);
    if (!ids.length) return [];
    return together ? [{ key: 'together', ids }] : ids.map((id) => ({ key: id, ids: [id] }));
  };
  const fieldsOf = (key) => { if (!keep.has(key)) keep.set(key, defaults()); return keep.get(key); };
  const has = (f) => (f === 'title' ? true : f === 'summary' ? !!c.summary : f === 'notes' ? !!c.notes : f === 'categories' ? c.categories.length > 0 : c.tags.length > 0);
  const draw = () => {
    const ps = parts();
    const name = (id) => c.attachments.find((a) => a.id === id).name;
    fill(box,
      h('p', { class: 'hint', text: L('勾選要分出去的檔案。原卡片保留沒勾的檔案，標題、概括和備註都不變；檔案全部分出去的話，原卡片會刪除。', 'Tick the files to move out. This card keeps the others, with its title, summary and notes; if every file moves out, it is removed.') }),
      h('div', { class: 'stack split-files' }, c.attachments.map((a) => h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: out.has(a.id), onchange: (e) => { if (e.target.checked) out.add(a.id); else out.delete(a.id); draw(); } }),
        h('span', { class: 'file-path', text: a.name })))),
      h('div', { class: 'inline' },
        h('label', { class: 'check' }, h('input', { type: 'radio', name: 'split-how', checked: !together, onchange: () => { together = false; draw(); } }), L('每份各成一張', 'One card per file')),
        h('label', { class: 'check' }, h('input', { type: 'radio', name: 'split-how', checked: together, onchange: () => { together = true; draw(); } }), L('勾選的合成一張', 'Ticked files into one card'))),
      ps.length ? h('div', { class: 'stack' },
        h('div', { class: 'rule-head' }, h('span', { class: 'field-label', text: L('新卡片要沿用這張卡片的哪些內容（沒勾的就是空白，之後再寫）', 'What each new card copies from this one (unticked starts empty)') }),
          h('span', { class: 'inline rule-bulk' },
            h('button', { class: 'btn btn-small', type: 'button', onclick: () => { ps.forEach((p) => keep.set(p.key, new Set(SPLIT_FIELDS().map((f) => f[0])))); draw(); } }, L('全部沿用', 'Copy all')),
            h('button', { class: 'btn btn-small', type: 'button', onclick: () => { ps.forEach((p) => keep.set(p.key, new Set())); draw(); } }, L('全部清空', 'Clear all')))),
        h('table', { class: 'plain split-table' },
          h('tr', {}, h('th', { text: L('新卡片', 'New card') }), SPLIT_FIELDS().map(([, label]) => h('th', { text: label }))),
          ps.map((p) => h('tr', {}, h('td', { class: 'file-path', text: p.ids.map(name).join('、') }),
            SPLIT_FIELDS().map(([f]) => h('td', {}, h('input', { type: 'checkbox', disabled: !has(f), title: has(f) ? '' : L('原卡片沒有這項內容', 'This card has none'),
              checked: has(f) && fieldsOf(p.key).has(f), onchange: (e) => { if (e.target.checked) fieldsOf(p.key).add(f); else fieldsOf(p.key).delete(f); } })))))),
        h('p', { class: 'hint', text: L('概括和備註是整張卡片的那一段，沒辦法只挑出跟某份檔案有關的句子；不沿用標題時用檔名。', 'Summary and notes are the whole card’s text; without the title the file name is used.') }),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: inbox, onchange: (e) => { inbox = e.target.checked; } }),
          L('新卡片放進收件匣（之後再整理）', 'Put the new cards in the inbox (organize later)'))) : null);
  };
  draw();
  if (!(await dialog(L('拆開：', 'Split: ') + c.title, box, [{ label: L('取消', 'Cancel'), value: false }, { label: L('拆開', 'Split'), value: true, primary: true }], { wide: true }))) return;
  const ps = parts();
  if (!ps.length) { toast(L('沒有勾選要分出去的檔案。', 'No files were ticked.')); return; }
  await guard(async () => {
    const r = await api('/api/card/split', { id: c.id, revision: c.revision, parts: ps.map((p) => ({ attachments: p.ids,
      keep: [...fieldsOf(p.key)].filter(has), state: inbox ? 'unclassified' : (c.organize_state === 'ignored' ? 'ignored' : 'classified') })) });
    S.detailId = r.card ? r.card.id : r.made[0]; await refresh();
    toast(L(`已拆出 ${r.made.length} 張卡片。`, `${r.made.length} new cards.`) + (r.card ? '' : L('原卡片的檔案都分出去了，已刪除。', ' The original had no files left and was removed.')));
  });
}

// ---------------------------------------------------------------- filter popovers
function popover(anchor, content) {
  closeLayer();
  const pop = h('div', { class: 'popover', role: 'dialog' }, content);
  $('layer').append(pop);
  // Open below the button when it fits, otherwise above it; never past the window edge.
  const r = anchor.getBoundingClientRect(), gap = 6, margin = 8;
  const below = window.innerHeight - r.bottom - gap - margin, above = r.top - gap - margin;
  const up = pop.offsetHeight > below && above > below;
  pop.style.maxHeight = Math.max(160, up ? above : below) + 'px';
  pop.style.top = (up ? Math.max(margin, r.top - gap - pop.offsetHeight) : r.bottom + gap) + 'px';
  pop.style.left = Math.max(margin, Math.min(r.left, window.innerWidth - pop.offsetWidth - margin)) + 'px';
  setTimeout(() => document.addEventListener('mousedown', popClose, true), 0);
  popIn(pop, up);
  const first = pop.querySelector('input'); if (first) first.focus();
}
function openFilter(key, anchor) {
  // All popover checkboxes replace their array. Keep their draft local until
  // Apply so that Escape or a click elsewhere cannot leak an invisible filter.
  const f = { ...S.filters }, o = S.overview.options;
  const apply = async () => {
    if (f.date_from && f.date_to && f.date_from > f.date_to) {
      toast(L('起始日期不能晚於結束日期。', 'The start date cannot follow the end date.'), 'error');
      return;
    }
    closeLayer();
    Object.assign(S.filters, f);
    await guard(async () => { if (await loadCards(true)) renderAll(); });
  };
  const footer = (clear) => h('div', { class: 'pop-foot' }, h('button', { class: 'link', type: 'button', onclick: () => { clear(); apply(); } }, L('清除', 'Clear')),
    h('button', { class: 'btn btn-ink', type: 'button', onclick: apply }, L('套用', 'Apply')));
  const checklist = (items, isOn, toggle, labelOf, groupOf) => {
    const list = h('div', { class: 'pop-list' });
    const draw = (needle) => {
      let last = null; const rows = [];
      items.filter((it) => !needle || labelOf(it).toLowerCase().includes(needle)).forEach((it) => {
        const g = groupOf ? (plainGroup(groupOf(it)) ? L('未分組', 'No group') : groupOf(it)) : null;
        if (g && g !== last) { rows.push(h('div', { class: 'micro pop-group', text: g })); last = g; }
        rows.push(h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: isOn(it), onchange: (e) => toggle(it, e.target.checked) }), labelOf(it)));
      });
      fill(list, ...(rows.length ? rows : [h('div', { class: 'hint', text: L('沒有可選的項目。', 'Nothing to choose.') })]));
    };
    draw('');
    const find = items.length > 8 ? h('input', { class: 'input', type: 'search', placeholder: L('篩選清單…', 'Filter this list…'), oninput: (e) => draw(e.target.value.trim().toLowerCase()) }) : null;
    return [find, list];
  };
  const rule = h('p', { class: 'hint pop-rule', text: L('勾選多個時，符合其中任一個即可。不同篩選之間需要同時符合。', 'Ticking several matches any of them. Different filters must all match.') });
  if (key === 'categories') {
    // Sidebar counts are for the work wall; elsewhere they would not match what the filter shows.
    const counts = S.stateFilter === 'all' ? new Map(S.overview.categories.map((c) => [c.name, c.count])) : new Map();
    const none = h('label', { class: 'check check-none' }, h('input', { type: 'checkbox', checked: f.uncategorized, onchange: (e) => { f.uncategorized = e.target.checked; } }),
      L('（沒有分類）', '(No category)'));
    popover(anchor, [none, ...checklist(treeOrder(o.categories), (c) => f.categories.includes(c), (c, on) => { f.categories = on ? [...f.categories, c] : f.categories.filter((x) => x !== c); },
      (c) => c + (counts.has(c) ? '  ·  ' + counts.get(c) : '')), rule, footer(() => { f.categories = []; f.uncategorized = false; })]);
  } else if (key === 'tags') {
    popover(anchor, [...checklist(o.tags, (t) => f.tags.some((x) => sameTag(x, t)), (t, on) => { f.tags = on ? [...f.tags, t] : f.tags.filter((x) => !sameTag(x, t)); }, (t) => '#' + t.name, (t) => t.group),
      rule, footer(() => { f.tags = []; })]);
  } else if (key === 'folders') {
    const box = h('div', { class: 'pop-list folder-tree' }, h('p', { class: 'hint', text: L('讀取中…', 'Loading…') }));
    const where = { all: L('工作牆', 'the wall'), unclassified: L('收件匣', 'the inbox'), ignored: L('已忽略', 'Ignored') }[S.stateFilter];
    popover(anchor, [h('p', { class: 'hint', text: L(`只顯示附件放在勾選資料夾（含子資料夾）裡的卡片，範圍是目前的「${where}」；已經整理到工作牆的卡片不會出現在收件匣。`, `Shows cards with files inside the ticked folders (and below), within ${where}. Cards already filed to the wall do not appear in the inbox.`) }), box,
      h('p', { class: 'hint pop-rule', text: L('篩選後按「全選」，就能一次加分類、忽略或刪除。', 'Then use Select all to classify, ignore or delete them at once.') }), footer(() => { f.folders = []; })]);
    guard(async () => {
      const r = await api('/api/folders?' + new URLSearchParams({ state: S.stateFilter }));
      const on = (p) => f.folders.some((x) => x.toLowerCase() === p.toLowerCase());
      const inside = (p) => f.folders.some((x) => p.toLowerCase().startsWith(x.toLowerCase().replace(/[\\/]+$/, '') + (p.includes('\\') ? '\\' : '/')));
      const node = (n, depth) => {
        const kids = h('div', { class: 'folder-kids' }, n.children.map((c) => node(c, depth + 1)));
        kids.hidden = depth >= 1 && !n.children.some((c) => on(c.path));
        const caret = n.children.length ? h('button', { class: 'folder-caret', type: 'button', 'aria-label': L('展開', 'Expand'),
          onclick: (e) => { e.preventDefault(); kids.hidden = !kids.hidden; e.currentTarget.textContent = kids.hidden ? '▸' : '▾'; } }, kids.hidden ? '▸' : '▾') : h('span', { class: 'folder-caret' });
        return h('div', { class: 'folder-node' },
          h('div', { class: 'folder-row' }, caret, h('label', { class: 'check', title: n.path },
            h('input', { type: 'checkbox', checked: on(n.path) || inside(n.path), disabled: inside(n.path),
              onchange: (e) => { f.folders = e.target.checked ? [...f.folders.filter((x) => !x.toLowerCase().startsWith(n.path.toLowerCase())), n.path] : f.folders.filter((x) => x.toLowerCase() !== n.path.toLowerCase()); redrawTree(); } }),
            h('span', { class: 'folder-label', text: n.label }), h('span', { class: 'hint', text: inside(n.path) ? L(`${n.count}（已包含）`, `${n.count} (included)`) : String(n.count) }))), kids);
      };
      const redrawTree = () => fill(box, ...(r.tree.length ? r.tree.map((n) => node(n, 0)) : [h('p', { class: 'hint', text: L('沒有附件。', 'No files.') })]));
      redrawTree();
    });
  } else if (key === 'kinds') {
    // Also the colour key: each type with the colour its cards carry on the left edge.
    const rows = S.overview.kinds.map((k) => h('label', { class: 'check kind-' + k.key },
      h('input', { type: 'checkbox', checked: f.kinds.includes(k.key), onchange: (e) => { f.kinds = e.target.checked ? [...f.kinds, k.key] : f.kinds.filter((x) => x !== k.key); } }),
      h('span', { class: 'kind-legend' }, h('span', { class: 'kind-swatch' }), L(k.zh, k.en))));
    popover(anchor, [h('p', { class: 'hint', text: L('卡片左邊的色條代表檔案類型：', 'The band on each card’s left edge shows its file type:') }), h('div', { class: 'pop-list' }, rows),
      rule, footer(() => { f.kinds = []; })]);
  } else {
    const from = h('input', { class: 'input', type: 'date', value: f.date_from, onchange: (e) => { f.date_from = e.target.value; } });
    const to = h('input', { class: 'input', type: 'date', value: f.date_to, onchange: (e) => { f.date_to = e.target.value; } });
    popover(anchor, [h('p', { class: 'hint', text: L('依卡片日期篩選，含起訖日。沒填內容日期的卡片用檔案日期（再沒有就用建立日期）。', 'Filters by each card\'s date, inclusive: its content date, otherwise its file date (or the day it was made).') }),
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: L('從', 'From') }), from),
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: L('到', 'To') }), to),
      footer(() => { f.date_from = ''; f.date_to = ''; })]);
  }
}
