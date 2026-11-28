/* Engineering Archive — AI summary import.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// ---------------------------------------------------------------- AI summary import
const IMPORT_HOW = { path: ['ok', '找到', 'found'], name_linked: ['ok', '依檔名找到（已在資料庫裡）', 'found by name (already linked)'],
  name_folder: ['ok', '依檔名在資料夾裡找到', 'found by name in the folder'] };
const IMPORT_PROBLEM = { file_missing: ['找不到這個檔案', 'file not found'], file_ambiguous: ['有好幾個同名檔案，沒有猜', 'several files share this name; not guessed'],
  file_moved: ['資料庫有這個連結，但原檔不在原位', 'linked in the archive, but the original has moved'], file_empty: ['檔名是空的', 'empty file name'] };
const IMPORT_WARN = { card_code_unknown: ['代號對不到任何卡片，改用檔名對應', 'card code not found; matched by file name instead'], date_dropped: ['日期看不懂，已留空', 'date not understood; left blank'], title_trimmed: ['標題太長，已截斷', 'title trimmed'],
  summary_trimmed: ['摘要太長，已截斷', 'summary trimmed'], notes_trimmed: ['筆記太長，已截斷', 'notes trimmed'],
  tags_trimmed: ['標籤超過 100 個，多的略過', 'over 100 tags; extra ignored'], categories_trimmed: ['分類超過 30 個，多的略過', 'over 30 categories; extra ignored'],
  tag_dropped: ['有標籤格式不對，已略過', 'a malformed tag was ignored'], category_dropped: ['有分類格式不對，已略過', 'a malformed category was ignored'],
  files_trimmed: ['檔案超過 50 個，多的略過', 'over 50 files; extra ignored'] };

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (_) {
    const area = h('textarea', { class: 'offscreen' }, text); document.body.append(area); area.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    area.remove(); return ok;
  }
}
function setImport(preview) {
  if (!preview || preview.cancelled) return;
  const choices = {};
  for (const it of preview.items) choices[it.index] = (it.action === 'new' || it.action === 'update') ? it.action : 'skip';
  S.imp = { preview, choices, assign: {}, edits: {}, editing: {}, drafts: {}, review: S.imp ? S.imp.review : false }; S.impResults = null;
  renderImport();
}
const loadImport = (body) => guard(async () => setImport(await api('/api/import/preview', body)));
const loadPrompt = () => guard(async () => {
  const q = S.impCards && S.impCards.length ? '?' + new URLSearchParams({ cards: S.impCards.join(',') }) : '';
  S.impPrompt = (await api('/api/import/prompt' + q)).text; if (S.route === 'import') renderImport();
});

// What an entry will import: the AI's text, with anything the user changed in the preview on top.
const importValues = (it) => ({ ...it, ...((S.imp && S.imp.edits[it.index]) || {}) });
const EDIT_KEYS = ['title', 'summary', 'notes', 'content_date', 'categories', 'tags'];
function importEditor(it, redraw) {
  const imp = S.imp, i = it.index;
  const e = imp.edits[i] || (imp.edits[i] = { title: it.title || '', summary: it.summary || '', notes: it.notes || '', content_date: it.content_date || '',
    categories: [...(it.categories || [])], tags: (it.tags || []).map((t) => ({ name: t.name, group: t.group })) });
  const draft = imp.drafts[i] || (imp.drafts[i] = { pendingTag: '', pendingGroup: '', pendingCategory: '' });
  const text = (key, el) => { el.addEventListener('input', () => { e[key] = el.value; }); return el; };
  const update = imp.choices[i] === 'update';
  const chips = (list, label) => h('div', { class: 'chips' }, list.map((x, k) => h('button', { class: 'chip chip-on', type: 'button', title: L('移除', 'Remove'),
    onclick: () => { list.splice(k, 1); redraw(); } }, label(x), icon('close', 10))));
  return h('div', { class: 'imp-edit stack' },
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: L('標題', 'Title') }),
      text('title', h('input', { class: 'input', type: 'text', value: e.title, maxlength: '200' }))),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: L('資料日期', 'Content date') }),
      text('content_date', h('input', { class: 'input input-narrow', type: 'date', value: e.content_date || '' }))),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: update ? L('摘要（會取代卡片原本的摘要）', 'Summary (replaces the card’s summary)') : L('摘要', 'Summary') }),
      text('summary', h('textarea', { class: 'input area', rows: '4' }, e.summary))),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: update ? L('備註（會加在卡片原本的備註後面）', 'Notes (added after the card’s notes)') : L('備註', 'Notes') }),
      text('notes', h('textarea', { class: 'input area', rows: '3' }, e.notes))),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: update ? L('分類（會加到卡片原有的分類）', 'Categories (added to the card’s)') : L('分類', 'Categories') }),
      chips(e.categories, (c) => c), categoryPicker(e.categories, redraw, draft)),
    h('div', { class: 'field' }, h('span', { class: 'field-label', text: update ? L('標籤（會加到卡片原有的標籤）', 'Tags (added to the card’s)') : L('標籤', 'Tags') }),
      chips(e.tags, tagLabel), tagPicker(e.tags, redraw, draft, { inDialog: true })),
    h('div', { class: 'inline' },
      h('button', { class: 'btn btn-ink', type: 'button', onclick: () => { commitImportDraft(i); imp.editing[i] = false; renderImport(); showImportItem(i); } }, L('完成', 'Done')),
      h('button', { class: 'btn', type: 'button', onclick: () => { delete imp.edits[i]; delete imp.drafts[i]; imp.editing[i] = false; renderImport(); showImportItem(i); } }, L('還原成 AI 寫的', 'Back to the AI’s version'))));
}
// The entry just closed stays in view when the editor above it folds away.
const showImportItem = (i) => { const n = document.querySelector(`.imp-item[data-imp="${i}"]`); if (n) n.scrollIntoView({ block: 'nearest' }); };
// Text typed in a picker but not added yet counts, as in the card editor.
function commitImportDraft(i) {
  const e = S.imp.edits[i], d = S.imp.drafts[i];
  if (!e || !d) return;
  const cat = typedText(d, 'category').replace(/\s*›\s*|\s+>\s+/g, CAT_SEP);
  if (cat && !e.categories.some((c) => fold(c) === fold(cat))) e.categories.push(cat);
  const tg = typedText(d, 'tag').replace(/^#/, '');
  if (tg && !e.tags.some((x) => sameTag(x, { name: tg, group: d.pendingGroup || '自訂' }))) e.tags.push({ name: tg, group: d.pendingGroup || '自訂' });
  d.pendingCategory = ''; d.pendingTag = '';
}
function importItem(it) {
  let node = null;
  const redraw = () => { const next = importItem(it); node.replaceWith(next); };
  node = importItemNode(it, redraw);
  return node;
}
function importItemNode(it, redraw) {
  const imp = S.imp, act = imp.choices[it.index], off = act === 'skip';
  const editable = it.action !== 'invalid' && !off, editing = editable && imp.editing[it.index], changed = !!imp.edits[it.index];
  const raw = it; it = importValues(it);
  const options = [];
  if (it.action === 'update' || imp.assign[it.index]) options.push(['update', L('更新既有卡片', 'Update existing card')]);
  if (it.action !== 'invalid') options.push(['new', L('建立新卡', 'Create new card')]);
  options.push(['skip', L('略過', 'Skip')]);
  const sel = h('select', { class: 'select', 'aria-label': L('動作', 'Action'), disabled: it.action === 'invalid',
    onchange: (e) => { imp.choices[it.index] = e.target.value; renderImport(); } },
  options.map(([v, t]) => h('option', { value: v, selected: act === v ? '' : null }, t)));
  const knownCat = new Set(S.overview.options.categories.map(fold)), knownTag = new Set(S.overview.options.tags.map((t) => fold(t.group) + '\u0000' + fold(t.name)));
  const newCat = new Set((it.categories || []).filter((c) => !knownCat.has(fold(c))));
  const newTag = new Set((it.tags || []).filter((t) => !knownTag.has(fold(t.group) + '\u0000' + fold(t.name))).map((t) => t.group + '\u0000' + t.name));
  const files = (it.files || []).map((f) => {
    const good = f.path && !f.problem;
    const how = good ? IMPORT_HOW[f.how] || IMPORT_HOW.path : null, pb = f.problem ? IMPORT_PROBLEM[f.problem] || [f.problem, f.problem] : null;
    return h('li', { class: 'imp-file' + (good ? '' : ' imp-file-bad') },
      h('span', { class: 'dot ' + (good ? 'dot-on' : 'dot-bad') }),
      h('span', { class: 'imp-file-name', text: f.given }),
      h('span', { class: good ? 'hint' : 'warn', text: good ? L(how[1], how[2]) : L(pb[0], pb[1]) }),
      good && f.path !== f.given ? h('span', { class: 'file-path', text: f.path }) : null,
      f.choices ? h('span', { class: 'file-path', text: f.choices.join('\n') }) : null);
  });
  const notes = (it.warnings || []).filter((w) => IMPORT_WARN[w]).map((w) => L(IMPORT_WARN[w][0], IMPORT_WARN[w][1]));
  const err = it.error ? ({ entry_not_object: L('這一筆不是卡片格式。', 'Not a card object.'), entry_empty: L('這一筆沒有任何內容。', 'This entry is empty.'),
    files_in_several_cards: L('這些檔案分屬好幾張既有卡片：', 'These files belong to several cards: ') + (it.choices || []).map((c) => c.title).join('、') + L('。預設略過，也可以改成建立新卡。', '. Skipped by default; you can create a new card instead.') })[it.error] || it.error : null;
  const target = it.action === 'update' && act === 'update' ? L(`→ 更新 ${it.target.code}「${it.target.title}」` + (it.target.state === 'unclassified' ? '（收件匣）' : ''), `→ updates ${it.target.code} “${it.target.title}”` + (it.target.state === 'unclassified' ? ' (inbox)' : '')) : null;
  const originals = it.action === 'update' && act === 'update' && it.target.files && it.target.files.length
    ? h('div', { class: 'imp-orig' }, h('span', { class: 'hint', text: L('原檔：', 'Files: ') }), h('span', { class: 'mono', text: it.target.files.join('、') }),
      h('span', { class: 'hint', text: it.target.by === 'code' ? L('（依代號對應）', ' (matched by code)') : L('（依檔名對應）', ' (matched by file name)') })) : null;
  // No card found for this entry: it can still be pointed at an inbox card by hand.
  const inbox = imp.preview.inbox || [];
  const assign = it.action !== 'update' && it.action !== 'invalid' && inbox.length ? h('label', { class: 'imp-assign' },
    h('span', { class: 'hint', text: L('對應到收件匣的卡片：', 'Apply to inbox card: ') }),
    h('select', { class: 'select', onchange: (e) => { if (e.target.value) { imp.assign[it.index] = e.target.value; imp.choices[it.index] = 'update'; } else { delete imp.assign[it.index]; imp.choices[it.index] = 'new'; } renderImport(); } },
      h('option', { value: '' }, L('（不對應，照上面的動作）', '(none; use the action above)')),
      inbox.map((c) => h('option', { value: c.id, selected: imp.assign[it.index] === c.id ? '' : null }, `${c.code}｜${c.files.join('、') || c.title}`)))) : null;
  return h('div', { class: 'imp-item' + (off ? ' imp-off' : ''), 'data-imp': String(raw.index) },
    h('div', { class: 'imp-head' },
      h('span', { class: 'micro imp-no', text: String(it.index + 1).padStart(2, '0') }),
      h('div', { class: 'imp-title' }, h('strong', { text: it.title || L('（沒有標題，會用第一個檔名）', '(no title; the first file name will be used)') }),
        target ? h('span', { class: 'hint', text: target }) : null,
        changed ? h('span', { class: 'imp-new', text: L('已修改', 'edited') }) : null),
      editable && !editing ? h('button', { class: 'btn', type: 'button', onclick: () => { imp.editing[raw.index] = true; redraw(); } }, icon('edit', 13), L('編輯', 'Edit')) : null,
      sel),
    editing ? importEditor(raw, redraw) : null,
    !editing && it.summary ? h('p', { class: 'imp-summary' }, mathText(it.summary)) : null,
    !editing && it.notes ? h('p', { class: 'hint imp-notes', text: L('備註：', 'Notes: ') + it.notes }) : null,
    !editing && (it.content_date || (it.categories || []).length || (it.tags || []).length) ? h('div', { class: 'tag-row' },
      it.content_date ? h('span', { class: 'tag', text: it.content_date }) : null,
      (it.categories || []).map((c) => h('span', { class: 'cat' }, h('span', { class: 'cat-mark' }), c, newCat.has(c) ? h('span', { class: 'imp-new', text: L('新', 'new') }) : null)),
      (it.tags || []).map((t) => h('span', { class: 'tag' }, plainGroup(t.group) ? '#' + t.name : t.group + ' · ' + t.name, newTag.has(t.group + '\u0000' + t.name) ? h('span', { class: 'imp-new', text: L('新', 'new') }) : null))) : null,
    originals,
    (it.absorb || []).length && act !== 'skip' ? h('p', { class: 'hint imp-absorb', text: L(`收件匣裡的「${it.absorb.map((x) => x.title).join('」「')}」只放著這些檔案，匯入後會併進這張卡片（原卡片移除，檔案不變）。`, `Inbox card(s) “${it.absorb.map((x) => x.title).join('”, “')}” hold only these files and will be folded into this card (the old card goes; files stay).`) }) : null,
    files.length ? h('ul', { class: 'imp-files' }, files) : originals ? null : h('div', { class: 'hint', text: L('沒有附檔案。', 'No files.') }),
    assign,
    notes.length ? h('div', { class: 'hint', text: notes.join('；') }) : null,
    err ? h('div', { class: 'warn', text: err }) : null);
}

function renderImport() {
  const page = $('page'), imp = S.imp;
  const pasted = h('textarea', { class: 'input area mono', rows: '6', placeholder: L('把 AI 回覆的 JSON 貼在這裡…', 'Paste the JSON from the AI here…') }, S.impPaste || '');
  pasted.addEventListener('input', () => { S.impPaste = pasted.value; });
  const promptArea = h('textarea', { class: 'input area mono', rows: '9', readonly: '' }, S.impPrompt || L('讀取中…', 'Loading…'));
  const step1 = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', { text: L('1 · 請 AI 寫摘要', '1 · Ask the AI for summaries') }),
      h('button', { class: 'btn btn-ink', type: 'button', disabled: !S.impPrompt, onclick: async () => {
        toast(await copyText(S.impPrompt) ? L('已複製提示詞。', 'Prompt copied.') : L('無法自動複製，請在框內按 Ctrl+A、Ctrl+C。', 'Could not copy; select the text and press Ctrl+C.'));
      } }, L('複製提示詞', 'Copy prompt'))),
    S.impCards && S.impCards.length ? h('p', { class: 'imp-cards' }, L(`提示詞最後列出了勾選的 ${S.impCards.length} 張卡片（代號、檔名、資料夾）。AI 回覆時會寫上代號，匯入時直接更新那張卡片。`, `The prompt ends with the ${S.impCards.length} ticked cards (code, file names, folder). The AI writes the code back and each answer updates its card.`),
      h('button', { class: 'link', type: 'button', onclick: () => { S.impCards = null; loadPrompt(); } }, L('改回不列卡片', 'Leave cards out'))) :
      h('p', { class: 'hint', text: L('提示：先在收件匣勾選要整理的卡片，按「交給 AI 整理…」，提示詞會列出每張卡片的代號和檔名，AI 的回覆就能準確對回卡片。', 'Tip: tick cards in the inbox and choose “Ask AI…”: the prompt then lists each card’s code and files, so answers map back exactly.') }),
    h('p', { class: 'hint', text: L('在 Copilot（或其他 AI）裡附上檔案，貼上這段提示詞。AI 會回一段 JSON；可以存成 .json 檔，或直接複製回來貼到下面。提示詞已經放進你目前的分類和標籤，AI 會盡量沿用。上傳檔案給 AI 前，請先確認符合公司規定。',
      'Attach the files in Copilot (or another AI) and paste this prompt. The AI answers with JSON: save it as a .json file or copy it back below. The prompt already lists your categories and tags so the AI reuses them. Check your company’s rules before sending files to an AI.') }),
    promptArea);
  const step2 = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', { text: L('2 · 讀入 AI 的回覆', '2 · Load the AI’s answer') }),
      h('button', { class: 'btn btn-ink', type: 'button', onclick: () => loadImport({ source: 'file', title: L('選擇 AI 產生的 JSON 檔', 'Choose the JSON file') }) }, L('選擇 JSON 檔…', 'Choose JSON file…'))),
    h('p', { class: 'hint', text: L('選檔案時，會在 JSON 所在的資料夾（含子資料夾）找檔名；也會比對資料庫裡已經連結的檔案，例如監看資料夾收進收件匣的卡片，找到就直接更新那張卡。',
      'With a file, names are looked up in its folder and subfolders, and among files the archive already links — inbox cards from watched folders, for example, are then updated in place.') }),
    pasted,
    h('div', { class: 'inline' }, h('button', { class: 'btn', type: 'button', onclick: () => {
      if (!pasted.value.trim()) { toast(L('請先貼上 JSON。', 'Paste the JSON first.'), 'error'); return; }
      loadImport({ source: 'text', text: pasted.value });
    } }, L('讀取貼上的內容', 'Read pasted text'))));
  let step3 = null;
  if (imp) {
    const p = imp.preview, sm = p.summary;
    const chosen = Object.values(imp.choices).filter((a) => a !== 'skip').length;
    // What will be created, from the entries as edited, among those that will be imported.
    const kc = new Set(S.overview.options.categories.map(fold)), kt = new Set(S.overview.options.tags.map((t) => fold(t.group) + '\u0000' + fold(t.name)));
    const newCats = [], newTags = [], seenC = new Set(), seenT = new Set();
    for (const it of p.items.filter((x) => imp.choices[x.index] && imp.choices[x.index] !== 'skip').map(importValues)) {
      for (const c of it.categories || []) if (!kc.has(fold(c)) && !seenC.has(fold(c))) { seenC.add(fold(c)); newCats.push(c); }
      for (const tg of it.tags || []) { const k = fold(tg.group) + '\u0000' + fold(tg.name); if (!kt.has(k) && !seenT.has(k)) { seenT.add(k); newTags.push(tg); } }
    }
    step3 = h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', { text: L(`3 · 檢查後匯入 · ${sm.total} 筆`, `3 · Check, then import · ${sm.total}`) }),
        h('span', { class: 'hint', text: L(`新卡 ${sm.new}　更新 ${sm.update}　有問題 ${sm.problems}`, `new ${sm.new} · update ${sm.update} · issues ${sm.problems}`) })),
      h('div', { class: 'imp-base' },
        h('span', { class: 'hint', text: L('找檔名的資料夾：', 'Folder searched for names: ') }),
        h('span', { class: 'file-path', text: p.base || L('（沒有，只比對資料庫裡的檔案）', '(none; only files already in the archive)') }),
        h('button', { class: 'link', type: 'button', onclick: () => loadImport({ id: p.id, base: 'pick', title: L('檔案所在的資料夾', 'Folder with the files') }) }, L('換資料夾…', 'Change…'))),
      newCats.length || newTags.length ? h('p', { class: 'hint', text: L('會新建：', 'Will be created: ') +
        [...newCats.map((c) => L('分類「', 'category “') + c + L('」', '”')), ...newTags.map((t) => (plainGroup(t.group) ? '#' : t.group + ' · ') + t.name)].join('、') +
        L('。之後可以在「分類與標籤管理」改名或合併。', '. You can rename or merge them later under Manage.') }) : null,
      (p.warnings || []).includes('extra_text') ? h('p', { class: 'hint', text: L('JSON 前後有其他文字，已自動略過。', 'Text around the JSON was ignored.') }) : null,
      h('div', { class: 'rows' }, p.items.map(importItem)),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: imp.review, onchange: (e) => { imp.review = e.target.checked; } }),
        L('匯入後先放進收件匣，讓我逐張確認（已整理好的卡片不受影響）', 'Put imported cards in the inbox for me to check (already classified cards stay as they are)')),
      h('div', { class: 'inline' },
        h('button', { class: 'btn btn-primary', type: 'button', disabled: !chosen, onclick: () => applyImport() }, L(`匯入 ${chosen} 筆`, `Import ${chosen}`)),
        h('button', { class: 'btn', type: 'button', onclick: () => { S.imp = null; renderImport(); } }, L('清除預覽', 'Clear preview'))));
  }
  let results = null;
  if (S.impResults) {
    const ok = S.impResults.filter((r) => r.ok), bad = S.impResults.filter((r) => !r.ok);
    results = h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', { text: L(`匯入完成：成功 ${ok.length}，失敗 ${bad.length}`, `Imported: ${ok.length} ok, ${bad.length} failed`) }),
        h('button', { class: 'btn btn-ink', type: 'button', onclick: () => go('wall') }, L('到工作牆查看', 'See them on the wall'))),
      bad.length ? h('ul', { class: 'problems' }, bad.map((r) => h('li', { text: L(`第 ${r.index + 1} 筆：`, `#${r.index + 1}: `) + (r.message || r.error) }))) : null);
  }
  fill(page, 
    h('header', { class: 'page-head' },
      h('div', { class: 'title-block' }, h('div', { class: 'micro eyebrow' }, h('span', { class: 'hatch-mark' }), 'AI IMPORT'), h('h1', { text: L('AI 摘要匯入', 'Import AI summaries') })),
      h('p', { class: 'hint', text: L('讓 AI 幫你把一批檔案寫成卡片：標題、摘要、日期、分類和標籤。匯入前會先顯示預覽，確認後才寫入；原始檔案不會被修改。', 'Let an AI turn a batch of files into cards — title, summary, date, categories and tags. You see a preview first and nothing is written until you confirm; original files are never changed.') })),
    h('div', { class: 'form' }, results, step3, step1, step2),
    h('footer', { class: 'page-foot' }, h('button', { class: 'btn', type: 'button', onclick: () => go('wall') }, icon('back', 14), L('返回工作牆', 'Back to work wall'))));
}
async function applyImport() {
  const imp = S.imp, choices = {};
  for (const it of imp.preview.items) {
    const a = imp.choices[it.index];
    const hand = imp.assign[it.index] && (imp.preview.inbox || []).find((c) => c.id === imp.assign[it.index]);
    if (a && a !== 'skip') choices[it.index] = imp.assign[it.index] && a === 'update' ? { action: 'update', card: imp.assign[it.index], revision: hand ? hand.revision : undefined }
      : { action: a, revision: a === 'update' ? it.target.revision : undefined };
    if (choices[it.index] && imp.edits[it.index]) {
      commitImportDraft(it.index);
      choices[it.index].fields = Object.fromEntries(EDIT_KEYS.map((k) => [k, imp.edits[it.index][k]]));
    }
  }
  await guard(async () => {
    const r = await api('/api/import/apply', { id: imp.preview.id, choices, review: imp.review });
    S.impResults = r.results.map((x) => (x.ok ? x : { ...x, message: (ERRS[x.error] ? L(ERRS[x.error][0], ERRS[x.error][1]) : x.error) }));
    S.imp = null; S.impPaste = '';
    await loadOverview(); renderAll();
    const n = r.results.filter((x) => x.ok).length, folded = r.results.reduce((s, x) => s + (x.absorbed || 0), 0);
    toast(L(`已匯入 ${n} 筆。`, `${n} imported.`) + (folded ? L(`另有 ${folded} 張收件匣的重複卡片已併入。`, ` ${folded} duplicate inbox card(s) folded in.`) : ''));
  });
}
const ERRS = { conflict: ['預覽之後這張卡片被改過，沒有覆蓋。請重新讀取 JSON。', 'The card changed after the preview; nothing was overwritten. Load the JSON again.'],
  missing: ['檔案不見了。', 'A file is missing.'], unreadable: ['檔案讀不到。', 'A file could not be read.'], internal_attachment: ['不能連結資料庫自己的檔案。', 'Cannot link the archive’s own files.'],
  invalid_attachments: ['附件超過 300 份。', 'Over 300 files.'], entry_empty: ['沒有內容。', 'Empty entry.'], entry_not_object: ['不是卡片格式。', 'Not a card.'] };
