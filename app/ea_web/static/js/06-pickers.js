/* Engineering Archive — Choosing tags and categories (shared by the editor, dialogs and rules).
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// ---------------------------------------------------------------- choosing tags and categories
// Everything that exists is on screen as a button; typing narrows the list or makes a new one.
const tagLabel = (t) => (plainGroup(t.group) ? '#' : t.group + ' · ') + t.name;
const fold = (x) => String(x || '').toLowerCase().normalize('NFKC');
// After a pick the editor is drawn again; the typing box gets the cursor back only if it had it, at the same place.
// Text left in the box counts as a new tag or category when saving, unless it was only used to search the list.
function typedText(draft, which) {
  const v = String((which === 'tag' ? draft.pendingTag : draft.pendingCategory) || '').trim();
  return draft.searched && draft.searched[which] === v ? '' : v;
}
function keepTyping(draft, which, input) {
  draft.searched = { ...(draft.searched || {}), [which]: input.value.trim() };
  draft.refocus = document.activeElement === input || input.value ? { which, at: input.selectionStart ?? input.value.length } : null;
}
function refocus(draft, which, input) {
  const r = draft.refocus;
  if (!r || r.which !== which) return;
  draft.refocus = null;
  requestAnimationFrame(() => { if (!input.isConnected) return; input.focus({ preventScroll: true }); try { input.setSelectionRange(r.at, r.at); } catch (e) { /* not a text box */ } });
}
function categoryPicker(chosen, redraw, draft) {
  const all = S.overview.options.categories;
  const input = h('input', { class: 'input', type: 'text', value: draft.pendingCategory, autocomplete: 'off',
    placeholder: L('輸入新分類（子分類寫成「大類 > 子類」），或在下面點選', 'Type a new category (“Parent > Sub” for a subcategory), or pick one below'), 'aria-label': L('分類', 'Category') });
  const list = h('div', { class: 'pick-list' });
  const has = (c) => chosen.some((x) => fold(x) === fold(c));
  const chip = (c, label, extra) => h('button', { class: 'chip opt' + (extra || '') + (has(c) ? ' opt-on' : ''), type: 'button', 'aria-pressed': String(has(c)), title: c,
    // Picking from the list keeps what was typed, so the narrowed list stays for the next pick.
    onclick: () => { if (has(c)) chosen.splice(chosen.findIndex((x) => fold(x) === fold(c)), 1); else chosen.push(c); keepTyping(draft, 'category', input); redraw(); } }, label);
  const draw = () => {
    const q = fold(input.value.trim());
    let rows;
    if (q) rows = all.filter((c) => fold(c).includes(q)).map((c) => chip(c, c));
    else {
      // Each parent on its own line with its subcategories after it; categories without subcategories share a line.
      const kids = (c) => all.filter((x) => parentOf(x) && fold(parentOf(x)) === fold(c));
      const plain = [], trees = [];
      for (const c of all.filter((x) => !parentOf(x))) {
        const k = kids(c);
        if (k.length) trees.push(h('div', { class: 'pick-tree' }, chip(c, c), h('span', { class: 'pick-sep', text: '›' }), ...k.map((x) => chip(x, x.slice(c.length + CAT_SEP.length), ' opt-child'))));
        else plain.push(chip(c, c));
      }
      rows = [...trees, ...plain];
    }
    fill(list, ...rows,
      ...(rows.length ? [] : [h('span', { class: 'hint', text: all.length ? L('沒有符合的分類，按 Enter 建立新的。', 'No match; press Enter to create it.') : L('還沒有分類。', 'No categories yet.') })]));
  };
  const add = () => {
    const v = input.value.trim().replace(/\s*›\s*|\s+>\s+/g, CAT_SEP);
    if (!v) return;
    const match = all.find((c) => fold(c) === fold(v));
    if (!has(match || v)) chosen.push(match || v);
    draft.pendingCategory = ''; redraw();
  };
  input.addEventListener('input', () => { draft.pendingCategory = input.value; draw(); });
  refocus(draft, 'category', input);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); add(); }
    else if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); input.value = draft.pendingCategory = ''; draw(); }
  });
  draw();
  return h('div', { class: 'picker' }, h('div', { class: 'inline' }, input, h('button', { class: 'btn', type: 'button', onclick: add }, L('加入', 'Add'))), list);
}
function tagPicker(chosen, redraw, draft, opts = {}) {
  const all = S.overview.options.tags, sets = S.overview.options.tag_sets || [];
  const groups = [...new Set(all.map((t) => t.group))].filter((g) => !plainGroup(g));
  const input = h('input', { class: 'input', type: 'text', value: draft.pendingTag || '', autocomplete: 'off',
    placeholder: L('輸入新標籤，或在下面點選', 'Type a new tag, or pick one below'), 'aria-label': L('標籤', 'Tag') });
  const groupSel = h('select', { class: 'select input-narrow', 'aria-label': L('新標籤的分組', 'Group for a new tag') },
    h('option', { value: '' }, L('不分組', 'No group')),
    groups.map((g) => h('option', { value: g, selected: draft.pendingGroup === g ? '' : null }, g)),
    opts.inDialog ? null : h('option', { value: '\u0000new' }, L('新分組…', 'New group…')));
  groupSel.addEventListener('change', async () => {
    if (groupSel.value !== '\u0000new') { draft.pendingGroup = groupSel.value; return; }
    const g = await promptBox(L('新分組', 'New group'), L('分組名稱，例如：地點、人物、年份', 'Group name, e.g. Place, Person, Year'), '', L('使用', 'Use'));
    if (g && g.trim()) { draft.pendingGroup = g.trim(); groupSel.append(h('option', { value: draft.pendingGroup, selected: '' }, draft.pendingGroup)); groupSel.value = draft.pendingGroup; }
    else groupSel.value = draft.pendingGroup || '';
  });
  const has = (t) => chosen.some((x) => sameTag(x, t));
  const toggle = (t) => { if (has(t)) chosen.splice(chosen.findIndex((x) => sameTag(x, t)), 1); else chosen.push({ name: t.name, group: t.group }); };
  const list = h('div', { class: 'pick-groups' });
  const draw = () => {
    const q = fold(input.value.trim().replace(/^#/, ''));
    const shown = all.filter((t) => !q || fold(t.name).includes(q) || fold(t.group).includes(q));
    const byGroup = new Map();
    for (const t of shown) { const k = plainGroup(t.group) ? '' : t.group; if (!byGroup.has(k)) byGroup.set(k, []); byGroup.get(k).push(t); }
    fill(list, ...[...byGroup.entries()].sort((a, b) => (a[0] === '') - (b[0] === '')).map(([g, tags]) => h('div', { class: 'pick-group' },
      h('span', { class: 'pick-group-name', text: g || L('不分組', 'No group') }),
      h('div', { class: 'pick-list' }, tags.map((t) => h('button', { class: 'chip opt' + (has(t) ? ' opt-on' : ''), type: 'button', 'aria-pressed': String(has(t)),
        onclick: () => { toggle(t); keepTyping(draft, 'tag', input); redraw(); } }, '#' + t.name))))),
      ...(shown.length ? [] : [h('span', { class: 'hint', text: all.length ? L('沒有符合的標籤，按 Enter 建立新的。', 'No match; press Enter to create it.') : L('還沒有標籤，輸入後按 Enter 建立。', 'No tags yet; type one and press Enter.') })]));
  };
  const ask = h('div', { class: 'tag-twins', hidden: true });
  const add = () => {
    const name = input.value.trim().replace(/^#/, '');
    if (!name) return;
    const group = draft.pendingGroup || '';
    const same = all.filter((t) => fold(t.name) === fold(name));
    const exact = same.find((t) => (group ? fold(t.group) === fold(group) : plainGroup(t.group)));
    const take = (tag) => { if (!has(tag)) chosen.push({ name: tag.name, group: tag.group }); draft.pendingTag = ''; redraw(); };
    if (exact || !same.length) { take(exact || { name, group: group || '自訂' }); return; }
    // The name exists, but only in other groups: one of those, or a new tag with the same name (a different meaning)?
    fill(ask, h('span', { class: 'hint', text: L(`已經有同名的標籤：`, 'Tags with this name already exist: ') }),
      same.map((t) => h('button', { class: 'chip opt', type: 'button', onclick: () => take(t) }, L('用 ', 'Use ') + tagLabel(t))),
      h('button', { class: 'chip opt', type: 'button', onclick: () => take({ name, group: group || '自訂' }) },
        L(`建立新的「${group ? group + ' · ' : ''}#${name}」（不同意思）`, `New “${group ? group + ' · ' : ''}#${name}” (different meaning)`)));
    ask.hidden = false;
  };
  input.addEventListener('input', () => { draft.pendingTag = input.value; draw(); });
  refocus(draft, 'tag', input);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); add(); }
    else if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); input.value = draft.pendingTag = ''; draw(); }
  });
  const setRow = h('div', { class: 'pick-sets' },
    h('span', { class: 'pick-group-name', text: L('標籤組合', 'Tag sets') }),
    sets.map((st) => h('span', { class: 'set-chip' },
      h('button', { class: 'chip set-btn', type: 'button', title: st.tags.map(tagLabel).join('  '),
        onclick: () => { st.tags.forEach((t) => { if (!has(t)) chosen.push({ name: t.name, group: t.group }); }); redraw(); } },
        icon('plus', 10), st.name, h('span', { class: 'pick-set-n', text: st.tags.map((t) => '#' + t.name).join(' ') })),
      opts.inDialog ? null : h('button', { class: 'set-x', type: 'button', 'aria-label': L('刪除組合 ', 'Delete set ') + st.name, title: L('刪除這個組合', 'Delete this set'),
        onclick: async () => {
          if (!(await confirmBox(L('刪除標籤組合', 'Delete tag set'), L(`刪除組合「${st.name}」？標籤本身和卡片都不受影響。`, `Delete the set “${st.name}”? Tags and cards are not affected.`), L('刪除', 'Delete')))) return;
          await guard(async () => { S.overview.options.tag_sets = (await api('/api/tagsets/delete', { id: st.id })).tag_sets; redraw(); });
        } }, icon('close', 9)))),
    opts.noSave || opts.inDialog ? null : h('button', { class: 'link', type: 'button', onclick: async () => {
      if (!chosen.length) { toast(L('先選好要放進組合的標籤。', 'Choose the tags for the set first.')); return; }
      const name = await promptBox(L('存成標籤組合', 'Save as a tag set'), L(`把目前的 ${chosen.length} 個標籤（${chosen.map((t) => '#' + t.name).join(' ')}）存成一個組合，之後點一下就能全部加上。組合名稱：`, `Save the ${chosen.length} current tags as a set you can add with one click. Name:`), '', L('儲存', 'Save'));
      if (!name || !name.trim()) return;
      await guard(async () => { S.overview.options.tag_sets = (await api('/api/tagsets/save', { name: name.trim(), tags: chosen })).tag_sets; toast(L('已存成組合。', 'Set saved.')); redraw(); });
    } }, sets.length ? L('＋ 把目前的標籤存成組合', '+ Save current tags as a set') : L('把目前的標籤存成組合，之後點一下就全部加上', 'Save the current tags as a set to add them in one click')));
  draw();
  return h('div', { class: 'picker' },
    h('div', { class: 'inline' }, input, groupSel, h('button', { class: 'btn', type: 'button', onclick: add }, L('加入', 'Add'))),
    ask, setRow, list);
}

// "Fill this card with AI": copy a prompt that names this card's files, paste the answer back, the fields fill in.
// Nothing is saved until Save is pressed, so the result can be checked and corrected first.
function editorAiPanel(d) {
  const ai = S.editorAi;
  const toggle = h('div', { class: 'segs', role: 'group' },
    h('button', { class: 'seg seg-text' + (!ai ? ' seg-on' : ''), type: 'button', 'aria-pressed': String(!ai), onclick: () => { S.editorAi = false; renderEditor(); } }, L('手動輸入', 'Type it myself')),
    h('button', { class: 'seg seg-text' + (ai ? ' seg-on' : ''), type: 'button', 'aria-pressed': String(ai), onclick: () => { S.editorAi = true; renderEditor(); } }, L('AI 幫我寫', 'Let AI write it')));
  if (!ai) return h('section', { class: 'panel panel-slim' }, h('div', { class: 'panel-head' }, h('h2', { text: L('怎麼填寫', 'How to fill it in') }), toggle));
  const names = d.attachments.map((a) => a.name);
  const paste = h('textarea', { class: 'input area mono', rows: '5', placeholder: L('把 AI 回覆的 JSON 貼在這裡…', 'Paste the JSON from the AI here…') }, S.editorAiPaste || '');
  paste.addEventListener('input', () => { S.editorAiPaste = paste.value; });
  const copy = () => guard(async () => {
    const r = await api('/api/import/card_prompt', { card: d.id || null, files: names });
    toast(await copyText(r.text) ? L('已複製提示詞。到 Copilot 附上檔案並貼上。', 'Prompt copied. Attach the files in Copilot and paste it.') : L('無法自動複製。', 'Could not copy.'));
  });
  const fillIn = () => guard(async () => {
    if (!paste.value.trim()) { toast(L('請先貼上 AI 的回覆。', 'Paste the AI’s answer first.'), 'error'); return; }
    const r = await api('/api/import/card_fill', { text: paste.value, card: d.id || null });
    const dd = S.draft;
    if (r.title) dd.title = r.title;
    if (r.summary) dd.summary = r.summary;
    if (r.notes) dd.notes = dd.notes && !dd.notes.includes(r.notes) ? dd.notes + '\n\n' + r.notes : r.notes;
    if (r.content_date) dd.content_date = r.content_date;
    for (const c of r.categories || []) if (!dd.categories.some((x) => x.toLowerCase() === c.toLowerCase())) dd.categories.push(c);
    for (const tg of r.tags || []) if (!dd.tags.some((x) => sameTag(x, tg))) dd.tags.push({ name: tg.name, group: tg.group });
    S.editorAi = false; S.editorAiPaste = ''; renderEditor();
    toast(L('已填入。檢查一下內容，沒問題就按「儲存」。', 'Filled in. Check it, then press Save.') + (r.count > 1 ? L(`（AI 回了 ${r.count} 筆，只用了第一筆）`, ` (the AI answered ${r.count}; the first was used)`) : ''));
  });
  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', { text: L('怎麼填寫', 'How to fill it in') }), toggle),
    h('ol', { class: 'steps' },
      h('li', {}, h('div', { class: 'inline' }, h('span', { text: L('複製提示詞：', 'Copy the prompt: ') }), h('button', { class: 'btn btn-ink', type: 'button', onclick: copy }, L('複製提示詞', 'Copy prompt'))),
        h('p', { class: 'hint', text: L('提示詞裡已經寫好這張卡片的檔案和你現有的分類、標籤。', 'It already names this card’s files and your categories and tags.') })),
      h('li', {}, h('span', { text: L('到 Copilot 附上這些檔案，再貼上提示詞：', 'In Copilot, attach these files and paste the prompt: ') }),
        names.length ? h('div', { class: 'chips' }, names.map((n) => h('span', { class: 'tag', text: n }))) : h('p', { class: 'warn', text: L('這張卡片還沒有檔案；可以先在上面加入，或直接把內容貼給 AI。', 'No files yet; add them above, or give the AI the content directly.') }),
        h('p', { class: 'hint', text: L('上傳檔案給 AI 前，請確認符合公司規定。', 'Check your company’s rules before sending files to an AI.') })),
      h('li', {}, h('span', { text: L('把 AI 的回覆貼回這裡：', 'Paste the answer back here: ') }), paste,
        h('div', { class: 'inline' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: fillIn }, L('填入這張卡片', 'Fill in this card')),
          h('span', { class: 'hint', text: L('只會填入下面的欄位，按「儲存」才會寫入。', 'Only fills the fields below; nothing is saved until you press Save.') })))));
}
function renderEditor() {
  const d = S.draft, page = $('page'), keep = page.scrollTop, o = S.overview.options;
  const bind = (key) => (e) => { d[key] = e.target.value; };
  const field = (label, node, hint) => h('label', { class: 'field' }, h('span', { class: 'field-label', text: label }), node, hint ? h('span', { class: 'hint', text: hint }) : null);
  const pathInput = h('input', { class: 'input', type: 'text', placeholder: L('或貼上檔案的完整路徑，按 Enter 加入', 'Or paste a full file path and press Enter'), 'aria-label': L('貼上檔案路徑', 'Paste a file path') });
  const addTyped = () => guard(async () => {
    const typed = cleanPath(pathInput.value); if (!typed) return;
    const r = await api('/api/intake/expand', { paths: [typed] });
    const folder = r.items.find((it) => it.kind === 'folder');
    if (folder) {
      const room = Math.max(0, MAX_CARD_FILES - S.draft.attachments.length);
      const files = folder.files.slice(0, room), left = folder.files.length - files.length + (folder.more || 0);
      if (!files.length) { toast(folder.files.length ? L(`這張卡片已有 ${MAX_CARD_FILES} 份附件。`, `This card already has ${MAX_CARD_FILES} files.`) : L('這個資料夾裡沒有檔案。', 'This folder has no files.'), 'error'); return; }
      addPaths(files);
      toast(L(`已加入資料夾「${folder.name}」裡的 ${files.length} 份檔案。`, `Added ${files.length} files from “${folder.name}”.`)
        + (left ? L(`另有 ${left} 份超過一張卡片 ${MAX_CARD_FILES} 份的上限，沒有加入；檔案很多的資料夾建議改用「監看來源」。`, ` ${left} more did not fit (a card holds ${MAX_CARD_FILES}); for large folders use Watched folders.`) : ''));
    } else addPaths([typed]);
    pathInput.value = ''; renderEditor();
  });
  pathInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTyped(); } });
  const files = d.attachments.map((a, i) => h('div', { class: 'file file-edit' },
    h('div', { class: 'file-main' }, h('div', { class: 'file-name', text: a.name }), h('div', { class: 'file-path', text: a.path })),
    h('button', { class: 'btn', type: 'button', onclick: () => { d.attachments.splice(i, 1); renderEditor(); } }, L('移除連結', 'Remove link'))));
  const chipList = (items, labelOf, remove) => h('div', { class: 'chips' }, items.map((it, i) => h('button', { class: 'chip chip-on', type: 'button', title: L('移除', 'Remove'), onclick: () => { remove(i); renderEditor(); } }, labelOf(it), icon('close', 10))));
  const enter = (fn) => (e) => { if (e.key === 'Enter') { e.preventDefault(); fn(); } };
  const addPending = () => { commitPending(); renderEditor(); };
  const catPicker = categoryPicker(d.categories, () => renderEditor(), d);
  const tagPick = tagPicker(d.tags, () => renderEditor(), d);
  const filesPanel = h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', { text: d.note ? L(`附加檔案（選用） · ${d.attachments.length}`, `Attached files (optional) · ${d.attachments.length}`) : L(`連結的檔案 · ${d.attachments.length}`, `Linked files · ${d.attachments.length}`) }),
          h('button', { class: 'btn btn-ink', type: 'button', onclick: async () => {
            await guard(async () => {
              const r = await api('/api/pick', { kind: 'files', title: L('選擇要連結的檔案', 'Choose files to link') });
              if (!r.paths.length) return;
              const d = S.draft, fresh = !d.note && !d.id && !d.attachments.length && !d.title.trim() && !d.summary.trim() && !d.notes.trim();
              if (fresh) {
                const split = await mixedTypes(r.paths);
                if (split === null) return;
                if (split !== 'one') { S.draft = null; await makeSplitCards(r.paths, split, ''); go('wall'); return; }
              }
              addPaths(r.paths); renderEditor();
            });
          } }, icon('plus', 14), L('選擇檔案…', 'Choose files…'))),
        h('p', { class: 'hint', text: L('只記錄檔案的原始位置，不會複製、移動或修改檔案。按下「選擇檔案」後，系統的選檔視窗可能出現在這個視窗後面。', 'Only the original location is recorded; files are never copied, moved or changed. The system file dialog may open behind this window.') }),
        files.length ? h('div', { class: 'files' }, files) : null,
        h('div', { class: 'inline' }, pathInput, h('button', { class: 'btn', type: 'button', onclick: addTyped }, L('加入', 'Add'))));
  const contentPanel = h('section', { class: 'panel' + (d.note ? ' panel-note' : '') },
        h('div', { class: 'panel-head' }, h('h2', { text: d.note ? L('筆記', 'Note') : L('卡片內容', 'Card content') })),
        h('div', { class: 'row' },
          field(d.note ? L('標題（留空就用第一行）', 'Title (first line if blank)') : L('標題（留空會自動產生）', 'Title (automatic if blank)'), h('input', { class: 'input', type: 'text', value: d.title, maxlength: '300', oninput: bind('title') })),
          h('div', { class: 'field-narrow' }, field(L('內容日期', 'Content date'), h('input', { class: 'input', type: 'date', value: d.content_date, oninput: bind('content_date') })))),
        ...(() => {
          const sum = h('textarea', { class: 'input area', rows: d.note ? '2' : '3', oninput: bind('summary') }, d.summary);
          const overview = field(L('簡要概括', 'Brief overview'), h('div', { class: 'stack' }, sum, mathPreview(sum)));
          const notes = field(d.note ? L('內容（Markdown）', 'Content (Markdown)') : L('個人備註（Markdown）', 'My notes (Markdown)'), notesField(d));
          return d.note ? [notes, overview] : [overview, notes];
        })());
  const catPanel = h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', { text: L('分類', 'Categories') })),
        h('p', { class: 'hint', text: L('粗略的大分類，例如「旅行」「帳單」「食譜」。一張卡片可以有多個。', 'Broad buckets such as Travel, Bills, Recipes. A card may have several.') }),
        chipList(d.categories, (c) => c, (i) => d.categories.splice(i, 1)),
        catPicker);
  const tagPanel = h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', { text: L('標籤', 'Tags') })),
        chipList(d.tags, (t) => '#' + t.name + (plainGroup(t.group) ? '' : ' · ' + t.group), (i) => d.tags.splice(i, 1)),
        tagPick);
  fill(page,
    h('header', { class: 'page-head' },
      h('div', { class: 'title-block' }, h('div', { class: 'micro eyebrow' }, h('span', { class: 'hatch-mark' }), d.id ? (d.note ? 'EDIT NOTE' : 'EDIT CARD') : (d.note ? 'NEW NOTE' : 'NEW CARD')),
        h('h1', { text: d.id ? (d.note ? L('編輯筆記', 'Edit note') : L('編輯卡片', 'Edit card')) : (d.note ? L('新筆記', 'New note') : L('新增內容', 'Add content')) })),
      h('p', { class: 'hint', text: d.note
        ? L('用 Markdown 寫：標題、清單、程式碼區塊、表格、公式都會排版。可以完全空白直接儲存，之後再補。Ctrl+S 儲存。', 'Write in Markdown: headings, lists, code blocks, tables and formulas are laid out. A blank note can be saved and filled in later. Ctrl+S saves.')
        : L('每一欄都可以留空。只放附件、只寫筆記或只加標籤都能儲存。', 'Every field is optional. A file, a note or a tag alone is enough to save.') })),
    h('div', { class: 'form' }, d.note ? [contentPanel, catPanel, tagPanel, filesPanel, editorAiPanel(d)] : [filesPanel, editorAiPanel(d), contentPanel, catPanel, tagPanel]),
    h('footer', { class: 'page-foot' },
      h('button', { class: 'btn btn-primary btn-cut', type: 'button', onclick: () => saveDraft(false) }, d.note ? L('儲存筆記', 'Save note') : L('儲存卡片', 'Save card')),
      d.id && d.organize_state === 'unclassified' ? h('button', { class: 'btn btn-ink', type: 'button', onclick: () => saveDraft(true) }, L('儲存並完成整理', 'Save and classify')) : null,
      h('button', { class: 'btn', type: 'button', onclick: () => go('wall') }, L('取消', 'Cancel'))));
  page.scrollTop = keep;
}

// Notes box: Markdown with Write / Preview / Side by side, and Insert picture (the picture becomes one of the card's
// files and is referred to by name, so the note never points elsewhere on the disk).
const NOTE_VIEWS = () => [['write', L('編寫', 'Write')], ['split', L('並排', 'Side by side')], ['preview', L('預覽', 'Preview')]];
function notesField(d) {
  if (!S.noteView) S.noteView = window.innerWidth >= 1100 ? 'split' : 'write';
  const area = h('textarea', { class: 'input area note-area', rows: d.note ? '18' : '8', spellcheck: 'false',
    placeholder: L('# 標題\n\n- 重點\n\n```bash\n指令\n```', '# Heading\n\n- point\n\n```bash\ncommand\n```') }, d.notes);
  const preview = h('div', { class: 'note-preview d-notes', 'aria-live': 'off' });
  const draw = () => fill(preview, d.notes.trim() ? renderMarkdown(d.notes, { card: { id: d.id, attachments: d.attachments } })
    : h('p', { class: 'hint', text: L('預覽會出現在這裡。', 'The preview appears here.') }));
  let t = null;
  area.addEventListener('input', () => { d.notes = area.value; clearTimeout(t); t = setTimeout(draw, 200); });
  const box = h('div', { class: 'note-box nv-' + S.noteView });
  const tabs = h('div', { class: 'segs note-tabs', role: 'tablist' }, NOTE_VIEWS().map(([v, label]) => h('button', {
    class: 'seg seg-text' + (S.noteView === v ? ' seg-on' : ''), type: 'button', role: 'tab', 'aria-selected': S.noteView === v ? 'true' : 'false', 'data-note-view': v,
    onclick: (e) => { S.noteView = v; box.className = 'note-box nv-' + v;
      for (const b of tabs.children) { const on = b === e.currentTarget; b.classList.toggle('seg-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); }
      if (v !== 'write') draw(); } }, label)));
  const insertPicture = () => guard(async () => {
    const r = await api('/api/pick', { kind: 'files', title: L('選擇要插入的圖片', 'Choose pictures to insert') });
    const pics = (r.paths || []).filter((p) => /\.(png|jpe?g|gif|bmp|webp)$/i.test(p));
    if (!pics.length) { if ((r.paths || []).length) toast(L('只能插入圖片（PNG、JPG、GIF、BMP、WebP）。', 'Only pictures can be inserted (PNG, JPG, GIF, BMP, WebP).'), 'error'); return; }
    addPaths(pics);
    const at = area.selectionStart ?? d.notes.length;
    const text = pics.map((p) => { const name = p.split(/[\\/]/).pop(); return `![${name.replace(/\.[^.]+$/, '')}](${encodeURI(name)})`; }).join('\n');
    const before = d.notes.slice(0, at), after = d.notes.slice(at);
    d.notes = before + (before && !before.endsWith('\n') ? '\n' : '') + text + '\n' + after;
    renderEditor();
    const again = document.querySelector('#page .note-area');
    if (again) { const pos = d.notes.length - after.length; again.focus(); again.setSelectionRange(pos, pos); }
  });
  fill(box, area, preview);
  if (S.noteView !== 'write') draw();
  return h('div', { class: 'stack' },
    h('div', { class: 'note-toolbar' }, tabs, h('span', { class: 'viewer-gap' }),
      h('button', { class: 'btn btn-small', type: 'button', onclick: insertPicture }, L('插入圖片…', 'Insert picture…'))),
    box,
    h('p', { class: 'hint', text: L('Markdown：# 標題、- 清單、- [ ] 待辦、```語言 程式碼```、| 表格 |、$公式$。圖片用「插入圖片」。', 'Markdown: # heading, - list, - [ ] to-do, ```lang code```, | table |, $formula$. Use Insert picture for images.') }));
}
