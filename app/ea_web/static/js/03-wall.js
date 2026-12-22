/* Engineering Archive — The work wall: results, cards, covers, formulas, dragging cards.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// ---------------------------------------------------------------- wall
const SORTS = () => [['relevance', L('最相關', 'Most relevant')], ['updated', L('最近更新', 'Recently updated')], ['content_newest', L('日期：新到舊', 'Date: newest')],
  ['content_oldest', L('日期：舊到新', 'Date: oldest')], ['title', L('標題', 'Title')]];
const kindLabel = (key) => { const k = S.overview.kinds.find((x) => x.key === key); return k ? L(k.zh, k.en) : key; };

function wallSignature() {
  const f = S.filters;
  return JSON.stringify([S.lang, S.theme, S.style, !!S.overview?.lab_history, S.stateFilter, f.categories.length + (f.uncategorized ? 1 : 0), f.tags.length, f.kinds.length, f.folders.length, f.date_from, f.date_to]);
}
const SEARCH_PAUSE = 600;          // ms without typing before the wall searches
function renderWall() {
  const wall = $('wall');
  SearchHistory.syncInput();
  // Rebuild the header only when it would look different, so typing in the search box is never interrupted.
  if ($('grid') && wall.dataset.sig === wallSignature()) { renderResults(); renderWallHeadState(); return; }
  wall.dataset.sig = wallSignature();
  S.cardShot = captureCards();                 // what is on screen now, for the motion afterwards
  S.chipShot = $('active') ? [captureChips(), $('active').offsetHeight] : null;   // the filter row is rebuilt too
  const oldTitle = S.animateCards ? captureTitle() : null;
  const keep = $('wall-scroll') && !S.animateCards ? $('wall-scroll').scrollTop : 0;
  // The selection bar is carried over to the new header (not made again), so that going from the inbox to the
  // wall folds it away (renderBatch → barOut) instead of it vanishing with the old header.
  const batch = $('batch') || h('div', { id: 'batch', class: 'batch', hidden: true });
  const titles = { all: [L('工作牆', 'Work wall'), 'WORK WALL'], classified: [L('工作牆', 'Work wall'), 'WORK WALL'], unclassified: [L('收件匣', 'Inbox'), 'INBOX'], ignored: [L('已忽略', 'Ignored'), 'IGNORED'] }[S.stateFilter];
  // Leave the actual search row attached while rebuilding the filter header.
  // This preserves IME composition, keyboard focus and a held history button.
  // Studio.updateButtons refreshes the theme labels in place on every draw.
  const keptRow = wall.dataset.searchLang === S.lang && !!$('search-reset') === !!S.overview?.lab_history &&
    wall.querySelector(':scope > .lab-search-row');
  const buildRow = () => {
    const search = h('input', { id: 'search', class: 'search-input', type: 'search', value: S.query, autocomplete: 'off',
      placeholder: L('搜尋標題、筆記、標籤、分類、檔名、資料夾，以及附件裡的文字', 'Search titles, notes, tags, categories, file and folder names, and the text inside files'),
      'aria-label': L('搜尋', 'Search') });
    SearchHistory.bind(search);
    wall.dataset.searchLang = S.lang;
    return Studio.toolbar(SearchTools.bar(h('div', { class: 'search' }, icon('search', 18), search, h('kbd', { class: 'kbd', text: 'Ctrl K' }))));
  };
  const filterButton = (key, label, active) => h('button', { class: 'chip-btn' + (active ? ' chip-btn-on' : ''), type: 'button', 'data-pop': key,
    onclick: (e) => openFilter(key, e.currentTarget) }, label, icon('down', 12));
  const f = S.filters;
  const sort = h('select', { id: 'wall-sort', class: 'select', 'aria-label': L('排序', 'Sort'),
    onchange: async (e) => { S.filters.sort = e.target.value; await guard(async () => { if (await loadCards(true)) renderAll(); }); } },
  SORTS().map(([v, t]) => h('option', { value: v, selected: f.sort === v ? '' : null }, t)));
  // 全部 / 只看已整理: the wall with or without the cards still in the inbox; remembered per archive.
  const classified = S.stateFilter === 'classified';
  const wallScope = () => h('div', { class: 'segs', role: 'group', 'aria-label': L('工作牆範圍', 'Wall scope') },
    [[false, L('全部', 'All'), L('已整理和收件匣裡的卡片', 'Organized cards and inbox cards')],
     [true, L('已整理', 'Organized'), L('只列已完成整理的卡片', 'Only cards marked classified')]].map(([only, label, tip]) =>
      h('button', { class: 'seg seg-text' + (classified === only ? ' seg-on' : ''), type: 'button', title: tip, 'aria-pressed': classified === only ? 'true' : 'false',
        onclick: async () => {
          if (classified === only) return;
          S.wallOnly = only; S.stateFilter = wallState(); S.selected.clear();
          guard(() => api('/api/settings', { wall_only: only }));
          await guard(async () => { if (await loadCards(true)) renderAll(); });
        } }, label)));
  const viewBtn = (mode, name, label) => h('button', { class: 'seg' + (viewKind() === mode ? ' seg-on' : ''), type: 'button', 'aria-label': label, title: label, 'data-view': mode,
    onclick: async () => { if(S.view===mode)return; Windowed.remember(); S.view = mode; renderResults(); renderWallHeadState(); guard(() => api('/api/settings', { view: mode })); } }, icon(name));
  const header =
    h('header', { class: 'wall-head' },
      h('div', { class: 'title-block' },
        h('div', { class: 'micro eyebrow' }, h('span', { class: 'hatch-mark' }), titles[1]),
        h('div', { class: 'title-row' }, h('h1', { text: titles[0] }), h('span', { id: 'count', class: 'count' }))),
      h('div', { class: 'head-actions' },
        h('button', { id: 'lab-light', class: 'btn lab-light', type: 'button', onclick: toggleTheme }, icon('theme'), isDark() ? L('淺色', 'Light') : L('深色', 'Dark')),
        h('button', { class: 'btn', type: 'button', title: L('寫一則筆記，不需要附件', 'Write a note; no files needed'), onclick: openNote }, icon('edit', 14), L('新筆記', 'New note')),
        h('button', { class: 'btn btn-primary btn-cut', type: 'button', onclick: () => openEditor(null) }, icon('plus', 14), L('新增內容', 'Add content'))));
  const toolbar =
    h('div', { class: 'toolbar' },
      h('div', { class: 'toolbar-group' },
        filterButton('categories', L('分類', 'Categories'), f.categories.length || f.uncategorized),
        filterButton('tags', L('標籤', 'Tags'), f.tags.length),
        filterButton('kinds', L('類型', 'Types'), f.kinds.length),
        filterButton('folders', L('資料夾', 'Folders'), f.folders.length),
        filterButton('date', L('日期', 'Dates'), f.date_from || f.date_to)),
      h('div', { class: 'toolbar-group' }, isWall() ? wallScope() : null, sort,
        h('div', { id: 'view-toggle', class: 'segs view-toggle' }, viewBtn('compact', 'grid', L('大卡片', 'Large cards')), viewBtn('dense', 'dense', L('精簡（字多的簡報與文件不放封面）', 'Compact (no covers for text-heavy decks and documents)')), viewBtn('list', 'list', L('清單檢視', 'List view')))));
  if (keptRow) {
    wall.querySelector(':scope > .wall-head').replaceWith(header);
    wall.querySelector(':scope > .toolbar').replaceWith(toolbar);
  } else {
    fill(wall, header, buildRow(), toolbar,
      h('div', { id: 'active', class: 'active-filters' }), batch,
      h('div', { id: 'wall-scroll', class: 'wall-scroll' }, h('div', { id: 'grid' })));
  }
  SearchTools.sync();
  renderResults();
  $('wall-scroll').scrollTop = keep;
  playTitle(oldTitle);
  // Fold the title row away once the cards are scrolled (search and filters stay), unfold at the top.
  const scroller = $('wall-scroll'), wallEl = $('wall');
  if (scroller && !scroller.dataset.fold) {
    scroller.dataset.fold = '1';
    scroller.addEventListener('scroll', () => {
      SearchHistory.remember();
      const y = scroller.scrollTop;
      if(WallFlow.keepsHeading(scroller))return;
      if (y > 120 && !wallEl.classList.contains('wall-folded')) {
        // how far the title row moves up as it folds away (its height and the gap under it)
        const head = wallEl.querySelector('.wall-head');
        if (head) wallEl.style.setProperty('--fold', -(head.offsetHeight + (parseFloat(getComputedStyle(wallEl).rowGap) || 0)) + 'px');
        wallEl.classList.add('wall-folded');
      }
      else if (y < 4 && wallEl.classList.contains('wall-folded')) wallEl.classList.remove('wall-folded');
    }, { passive: true });
  }
}
const viewKind = () => (S.view === 'list' || S.view === 'dense' ? S.view : 'compact');
function renderWallHeadState() {
  const sort = $('wall-sort');
  if (sort && sort.value !== S.filters.sort) sort.value = S.filters.sort;
  const toggle = $('view-toggle'); if (!toggle) return;
  [...toggle.children].forEach((b) => b.classList.toggle('seg-on', b.dataset.view === viewKind()));
}
const isDark = () => S.theme === 'dark' || S.theme === 'warmdark';
async function toggleTheme() {
  // Light ↔ dark, keeping warm or cool as it is.
  return Studio.change({theme: { light: 'dark', dark: 'light', warm: 'warmdark', warmdark: 'warm' }[S.theme] || 'dark'});
}
// While searching: how many results of each file type, so the right kind is one click away.
function kindCounts() {
  if (!S.query || S.filters.kinds.length || S.cards.length < 2) return [];
  const counts = new Map();
  for (const c of S.cards) counts.set(c.kind || 'file', (counts.get(c.kind || 'file') || 0) + 1);
  if (counts.size < 2) return [];
  return [h('span', { class: 'kind-counts-label', text: L('結果類型', 'Result types') }),
    ...[...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => h('button', { class: 'chip kind-' + k + ' kind-count', type: 'button',
      title: L('只看這種檔案', 'Show only this kind'),
      onclick: async () => { S.filters.kinds = [k]; await guard(async () => { if (await loadCards(true)) renderAll(); }); } },
    h('span', { class: 'kind-dot' }), kindLabel(k) + ' ' + n))];
}
function activeFilterChips() {
  const f = S.filters, chips = [];
  const drop = (fn) => async () => { fn(); await guard(async () => { if (await loadCards(true)) renderAll(); }); };
  const chip = (text, fn) => h('button', { class: 'chip chip-on', type: 'button', title: L('移除這個條件', 'Remove this filter'), onclick: drop(fn) }, text, icon('close', 10));
  if (f.uncategorized) chips.push(chip(L('沒有分類', 'No category'), () => { f.uncategorized = false; }));
  f.categories.forEach((c) => chips.push(chip(c, () => { f.categories = f.categories.filter((x) => x !== c); })));
  f.tags.forEach((t) => chips.push(chip('#' + t.name, () => { f.tags = f.tags.filter((x) => !sameTag(x, t)); })));
  f.kinds.forEach((k) => chips.push(chip(kindLabel(k), () => { f.kinds = f.kinds.filter((x) => x !== k); })));
  f.folders.forEach((d) => chips.push(h('span', { title: d }, chip('▸ ' + d.split(/[\\/]/).filter(Boolean).slice(-2).join('\\'), () => { f.folders = f.folders.filter((x) => x !== d); }))));
  if (f.date_from || f.date_to) chips.push(chip((f.date_from || '…') + ' → ' + (f.date_to || '…'), () => { f.date_from = ''; f.date_to = ''; }));
  if (chips.length) chips.push(h('button', { class: 'link', type: 'button', onclick: drop(() => { Object.assign(f, { ...EMPTY_FILTERS(), sort: f.sort }); }) }, L('清除篩選', 'Clear filters')));
  if (chips.length || S.query.trim()) chips.push(h('button', { class: 'link', type: 'button', title: L('把現在的搜尋和篩選存到左側欄，之後一鍵回來', 'Keep this search and these filters in the side rail'), onclick: saveView },
    (S.overview.views || []).some(viewIsActive) ? L('更新常用篩選…', 'Update saved view…') : L('儲存成常用篩選…', 'Save as a view…')));
  return chips;
}
// Short results use ordinary document flow. Larger sets keep a bounded row
// window with the same card identity, absolute selection indices and actions.
const CARD_PAGE = 150;
function renderResults() {
  WallFlow.reset();
  Space.beforeResults();
  const shot = S.cardShot !== undefined && S.cardShot !== null ? S.cardShot : captureCards();
  const user = S.animateCards; S.cardShot = null; S.animateCards = false;
  if(user)Windowed.reset();
  if (user && shot) markSwap();
  renderResultsNow();
  Studio.updateButtons();
  if (user && $('wall-scroll')) $('wall-scroll').scrollTop = 0;     // a new list starts at its top
  queueMicrotask(() => playCards(shot, user));   // after the caller has put the scroll position back
}
function renderResultsNow(scrollOnly = false, measured = null) {
  const grid = $('grid'); if (!grid) return;
  if(!scrollOnly){
    $('count').textContent = L(`${pad2(S.cards.length)} 張卡片`, `${pad2(S.cards.length)} card${S.cards.length === 1 ? '' : 's'}`);
    const [chipShot, chipHeight] = S.chipShot || [captureChips(), $('active').offsetHeight]; S.chipShot = null;
    fill($('active'), ...kindCounts(), ...activeFilterChips());
    playChips(chipShot, chipHeight);
  }
  // A moving viewport keeps its layout class and row height. Temporarily
  // removing lab-window here forced another full grid layout on each pass.
  if(!scrollOnly)grid.className = S.view === 'list' ? 'rows' : S.view === 'dense' ? 'grid grid-dense' : 'grid';
  const range=Windowed.range(grid,measured);
  if (!S.cards.length) {
    const f = S.filters;
    const filtered = S.query.trim() || f.categories.length || f.uncategorized || f.tags.length || f.kinds.length || f.folders.length || f.date_from || f.date_to;
    const text = filtered ? L('沒有符合條件的卡片。', 'No cards match.')
      : S.stateFilter === 'unclassified' ? L('收件匣是空的。監看資料夾發現的新檔案會出現在這裡。', 'The inbox is empty. New files from watched folders appear here.')
        : S.stateFilter === 'ignored' ? L('沒有已忽略的卡片。', 'No ignored cards.')
          : S.stateFilter === 'classified' && (S.overview.counts || {}).unclassified ? L('還沒有整理好的卡片。收件匣裡的卡片按「完成整理」後會出現在這裡；也可以切回「全部」一起看。', 'No organized cards yet. Cards appear here once marked classified in the inbox; or switch back to All.')
          : L('還沒有卡片。按「新增內容」建立第一張，或到「監看來源」加入資料夾。', 'No cards yet. Use Add content, or add a folder under Watched.');
    const c = S.overview.counts || {}, brandNew = !filtered && isWall() && !((c.classified || 0) + (c.unclassified || 0) + (c.ignored || 0));
    // 1.8.7: the reason is written out (it used to be only a tooltip), and when search or filters left nothing,
    // one button clears them all.
    const clearAll = () => SearchHistory.reset();
    fill(grid, brandNew ? onboarding() : h('div', { class: 'empty' }, h('div', { class: 'empty-code', text: 'EMPTY', 'aria-hidden': 'true' }),
      h('p', { class: 'empty-text', text }),
      S.query.trim() ? h('p',{class:'hint',text:L('輸入 Excel 找試算簿，輸入「Excel」（含引號）找文字。','Type Excel for workbooks or "Excel" for the word.')}) : null,
      filtered ? h('button', { class: 'btn', type: 'button', onclick: clearAll }, icon('close', 12), L('清除搜尋和篩選', 'Clear search and filters')) : null));
  } else {
    // Reuse the card elements that have not changed. Rebuilding every card on each refresh (the wall refreshes
    // while folders are scanned and files are read) made the browser decode every cover picture again,
    // which showed up as stutter when searching or clicking.
    const old = S.cardNodes || new Map(), next = new Map();
    const nodes = S.cards.slice(range.start, range.end).map((card, localIndex) => {
      const i=localIndex+range.start;
      const row = card;
      card = WallPages.view(row);
      const identity = [i, S.view, S.lang, S.filters.categories.join('\u0000'), S.stateFilter,
        card.proof||card.attachments?.length>1?S.query+'|'+S.filters.kinds.join(','):''].join('|');
      const frame = 'window|' + row.id + '|' + row.revision + '|' + identity;
      const key = card.cover ? [card.id, card.revision, JSON.stringify(card.cover), JSON.stringify(card.proof||card.matches||null), identity].join('|') : frame;
      const node = old.get(key) || cardNode(card, i, old.get(frame));
      node.archiveIndex=i; // Absolute index even on a compressed scroll track.
      next.set(key, node);
      // Selection and the open card change without a rebuild: bring a reused element up to date.
      const picked = S.selected.has(card.id);
      node.classList.toggle('card-active', S.detailId === card.id);
      node.classList.toggle('card-picked', picked);
      const box = node.querySelector('input.pick'); if (box&&box.checked!==picked) box.checked = picked;
      return node;
    });
    S.cardNodes = next;
    WallPages.prefetch(range.start, range.end);
    if (S.view === 'list') {
      S.listHead = S.listHead && S.listHead.dataset.lang === S.lang ? S.listHead
        : h('div', { class: 'row-head', 'data-lang': S.lang }, h('span', { text: L('類型', 'Type') }), h('span', { text: L('日期', 'Date') }),
          h('span', { text: L('標題 · 內容', 'Title · contents') }), h('span', { text: L('分類 · 標籤', 'Category · tags') }), h('span'));
      nodes.unshift(S.listHead);
    }
    if (grid.children.length !== nodes.length || nodes.some((n, i) => grid.children[i] !== n)) {
      const focus=grid.contains(document.activeElement)?document.activeElement:null;
      if(scrollOnly){
        // A width or scroll change often replaces just a handful of cells.
        // Leave the common interval, decoded images, focus and any running
        // disclosure animation in the tree instead of detaching the wall.
        const wanted=new Set(nodes);
        for(const child of [...grid.children]){
          if(wanted.has(child))continue;
          if(coverObserver)for(const n of child.querySelectorAll('[data-excerpt], [data-facts]'))coverObserver.unobserve(n);
          child.remove();
        }
        let at=grid.firstElementChild;
        for(const node of nodes){
          if(node===at)at=at.nextElementSibling;
          else grid.insertBefore(node,at);
        }
      }else{
        if (coverObserver) for (const n of grid.querySelectorAll('[data-excerpt], [data-facts]'))coverObserver.unobserve(n);
        fill(grid, ...nodes);
      }
      if(focus?.isConnected)focus.focus({preventScroll:true});
    }
    if (range.virtual) Windowed.mounted(grid);
    observeCovers(grid);
    watchFit(grid); queueFit();
  }
  syncWaterCovers(grid);
  if(!scrollOnly)renderBatch();
}

// ---------------------------------------------------------------- cards
function typeCode(card) {
  if (!card.attachments.length) return 'NOTE';
  if (card.attachments.length > 1) return 'SET';
  return (card.attachments[0].ext || 'FILE').slice(0, 5);
}
function glyphCover(card) {
  const many = card.attachments.length > 1;
  const exts = [...new Set(card.attachments.map((a) => a.ext || 'FILE'))].slice(0, 3).join(' + ');
  return h('div', { class: 'cover-glyph' },
    h('div', { class: 'glyph', text: many ? '×' + card.attachments.length : typeCode(card) }),
    h('div', { class: 'glyph-note', text: many ? exts : kindLabel(card.kind) }));
}
// Long file names: a line may break after _ . - / \ (so "sweep_" / "fictional.xlsx", not "fictiona" / "l.xlsx").
// Built from text nodes and <wbr> elements only.
function breakable(text) {
  const out = [];
  for (const part of String(text).split(/(?<=[_.\-\/\\])/)) { if (out.length) out.push(h('wbr')); out.push(part); }
  return out;
}
// A card the program named after its only file: the type is already on the card, so leave out ".xlsx".
function displayTitle(card) {
  const a = card.attachments.length === 1 ? card.attachments[0] : null;
  if (a && card.title === a.name) { const dot = a.name.lastIndexOf('.'); if (dot > 0) return a.name.slice(0, dot); }
  return card.title;
}
const looseText = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/\.[a-z0-9]{2,5}$/, '').replace(/[^\p{L}\p{N}]/gu, '');
// title: the card's own title; the document's first heading is left out when it says the same thing,
// and so is the type label, which is already on the card's top line.
function excerptNode(ex, title) {
  if (ex.kind === 'table') {
    const z = ex.size;
    return h('div', { class: 'cover-sheet' }, h('table', { class: 'mini' }, ex.rows.map((row, r) => h('tr', { class: r === 0 ? 'mini-head' : null }, row.map((cell) => h('td', { text: cell }))))),
      z && z.rows !== null ? h('div', { class: 'mini-size', text: L(`${z.rows}${z.more ? '+' : ''} 列 × ${z.cols} 欄`, `${z.rows}${z.more ? '+' : ''} rows × ${z.cols} columns`) }) : null);
  }
  if (ex.kind === 'data') {
    // A measurement log: what it records and how much, instead of a wall of numbers.
    const amount = ex.rows === null ? L('很多筆', 'many rows') : L(`${ex.rows} 筆`, `${ex.rows} rows`);
    return h('div', { class: 'cover-sheet cover-data' },
      ex.channels.length ? h('div', { class: 'data-chans', text: ex.channels.join(' · ') }) : null,
      h('div', { class: 'data-fields' }, ex.fields.map((f) => h('span', { class: 'data-field', text: f }))),
      h('div', { class: 'data-meta', text: [amount, ex.span ? ex.span.join('–') : null].filter(Boolean).join('  ·  ') }));
  }
  if (ex.kind === 'doc') {
    const same = title !== undefined && looseText(ex.title) && looseText(ex.title) === looseText(title);
    const body = ex.lines && ex.lines.length ? ex.lines.join('\n') : ex.text;
    return h('div', { class: 'cover-sheet cover-doc' + (same ? ' cover-doc-bare' : '') },
      same ? null : h('div', { class: 'cover-doc-title', text: ex.title }),
      body ? h('div', { class: 'cover-doc-text', text: body }) : (same ? h('div', { class: 'cover-doc-title', text: ex.title }) : null));
  }
  if (ex.lines && ex.lines.length) return h('div', { class: 'cover-sheet cover-text cover-page' }, pageLines(ex.lines, ex.label === 'MD', title));
  return h('div', { class: 'cover-sheet cover-text', text: ex.text });
}
// The first lines of a text file laid out as a page: Markdown headings as headings, list items as list items,
// the rest as paragraphs; ** and ` marks are dropped. A first heading that repeats the card's title is left out.
function pageLines(lines, md, title) {
  const plain = (t) => (md ? t.replace(/\*\*|__|`/g, '') : t);
  return lines.map((line, i) => {
    let m;
    if (md && (m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      if (i === 0 && title !== undefined && looseText(m[2]) && looseText(m[2]) === looseText(title)) return null;
      return h('div', { class: 'pl-h pl-h' + Math.min(m[1].length, 3), text: plain(m[2]) });
    }
    if ((m = /^[-*+•]\s+(.*)$/.exec(line))) return h('div', { class: 'pl-li', text: plain(m[1]) });
    if ((m = /^(\d{1,3}[.)、])\s*(.*)$/.exec(line))) return h('div', { class: 'pl-li pl-num', 'data-n': m[1] }, plain(m[2]));
    if (md && (m = /^>\s?(.*)$/.exec(line))) return h('div', { class: 'pl-quote', text: plain(m[1]) });
    return h('div', { class: 'pl-p', text: plain(line) });
  });
}
const failedCovers = new Set();
const smallPptxCovers = new Set();
function coverAddress(card) {
  const c=card.cover;
  return '/api/cover?card=' + encodeURIComponent(card.id) + (c.att ? '&att=' + encodeURIComponent(c.att) : '') + '&r=' + card.revision + (c.g ? '&g=' + c.g : '');
}
function coverNode(card, large, eager) {
  const box = h('div', { class: 'cover' + (large ? ' cover-large' : '') });
  const c = card.cover;
  const fallbackToText = () => {
    const key = c.att ? (card.id + '|' + c.att + '|' + card.revision) : '';
    if (c.mode === 'pptx' && key && excerptCache.has(key)) {
      box.append(excerptCache.get(key) ? excerptNode(excerptCache.get(key), card.title) : glyphCover(card));
      return;
    }
    box.append(glyphCover(card));
    if (c.mode === 'pptx' && c.att) { box.dataset.excerpt = card.id + '|' + c.att + '|' + card.revision; fillExcerpt(box); }
  };
  if (c.mode === 'manual' || c.mode === 'image' || c.mode === 'pptx') {
    const src = coverAddress(card);
    if (failedCovers.has(src) || (large && c.mode === 'pptx' && c.pref !== 'preview' && smallPptxCovers.has(src))) {
      fallbackToText();
      return box;
    }
    const img = h('img', { class: 'cover-img' + (large ? ' cover-contain' : ''), alt: '', draggable: 'false', loading: large || eager ? 'eager' : 'lazy', decoding: 'async', src });
    // In the detail panel the frame takes the picture's own shape (no grey bars beside a narrow picture, no
    // empty box while it loads): the picture fades in when it is there (1.8.6).
    if (large) {
      box.classList.add('cover-pic');
      const ready = () => { if (img.naturalWidth) box.classList.add('cover-ready'); };
      img.addEventListener('load', ready);
      if (img.complete) ready();
    }
    const toText = (small) => {
      if (small) smallPptxCovers.add(src); else failedCovers.add(src);
      delete box.dataset.src; box.classList.remove('cover-zoom', 'cover-pic'); box.title = '';
      const key = c.att ? (card.id + '|' + c.att + '|' + card.revision) : '';
      if (c.mode === 'pptx' && key && excerptCache.has(key)) {
        img.replaceWith(excerptCache.get(key) ? excerptNode(excerptCache.get(key), card.title) : glyphCover(card));
        return;
      }
      img.replaceWith(glyphCover(card));
      if (c.mode === 'pptx' && c.att) { box.dataset.excerpt = card.id + '|' + c.att + '|' + card.revision; fillExcerpt(box); }
    };
    // No picture (no PowerPoint here and no preview saved in the deck): show the first slide's text instead.
    img.addEventListener('error', () => toText(false));
    // A deck's stored preview is often tiny; enlarged in the detail panel it is a blur, so the text reads better there.
    if (large && c.mode === 'pptx' && c.pref !== 'preview') img.addEventListener('load', () => { if (img.naturalWidth && img.naturalWidth < 480) toText(true); });
    box.append(img); box.dataset.src = src;
  } else if (c.mode === 'excerpt') {
    // Already read once: draw it now. Otherwise every refresh of the wall (e.g. while files are indexed)
    // would show the type cover for a moment before the text comes back, and the cards would flicker.
    const key = card.id + '|' + c.att + '|' + card.revision;
    if (excerptCache.has(key)) box.append(excerptCache.get(key) ? excerptNode(excerptCache.get(key), card.title) : glyphCover(card));
    else { box.append(glyphCover(card)); box.dataset.excerpt = key; }
  } else if (c.mode === 'note' && c.pair && typeof Evidence!=='undefined') {
    box.append(Evidence.cover(c));
  } else if (c.mode === 'note') {
    const note = (card.notes ? mdPlain(card.notes) : '') || card.summary || card.title;
    box.append(hasMath(note) ? h('div', { class: 'cover-sheet cover-note' }, mathText(note.slice(0, 400)))
      : h('div', { class: 'cover-sheet cover-text', text: note.slice(0, 300) }));
  } else box.append(glyphCover(card));
  return box;
}
const excerptCache = new Map();
// The blue theme's file-type covers have several overlapping gradients.
// Prepare the ones in view before they tilt or move with the inspector.
// Drop the hint on exit, including when virtual rows are recycled.
let waterWatch=null;
const waterCovers=new Set();
function syncWaterCovers(grid){
  const enabled=grid&&S.style==='reload'&&S.view==='compact'&&Studio.enabled();
  if(!enabled&&!waterWatch)return;
  const visible=new Set(enabled?grid.querySelectorAll(':scope > .card .cover-glyph'):[]);
  for(const cover of waterCovers){
    if(visible.has(cover))continue;
    waterWatch.unobserve(cover);
    cover.removeAttribute('data-water-ready');
    waterCovers.delete(cover);
  }
  if(!visible.size){
    waterWatch?.disconnect();waterWatch=null;
    return;
  }
  if(!waterWatch)waterWatch=new IntersectionObserver((entries,observer)=>{
    if(observer!==waterWatch)return;
    for(const {target,isIntersecting} of entries){
      if(waterCovers.has(target))target.toggleAttribute('data-water-ready',isIntersecting);
    }
  });
  for(const cover of visible)if(!waterCovers.has(cover)){
    waterCovers.add(cover);waterWatch.observe(cover);
  }
}
let coverObserver = null;
function observeCovers(root) {
  if (!coverObserver) {
    coverObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        coverObserver.unobserve(entry.target);
        if (entry.target.dataset.facts) fillFacts(entry.target); else fillExcerpt(entry.target);
      }
    }, { rootMargin: '300px' });
  }
  root.querySelectorAll('[data-excerpt], [data-facts]').forEach((n) => coverObserver.observe(n));
}
async function getExcerpt(key) {
  const [card, att] = key.split('|');
  if (!excerptCache.has(key)) {
    try { excerptCache.set(key, (await api(`/api/excerpt?card=${encodeURIComponent(card)}&att=${encodeURIComponent(att)}`)).excerpt); }
    catch (_) { excerptCache.set(key, null); }
  }
  return excerptCache.get(key);
}
// "What is in it", for a card without an overview: a table's columns, a log's quantities, a document's
// headings or a deck's slide titles. Read lazily, like the covers; null when there is nothing useful.
const FACT_TYPES = /\.(xlsx|csv|tsv|txt|md|log|tex|docx|pptx|pptm|ppsx|pdf)$/i;
function factsText(ex, card) {
  if (!ex) return null;
  if (ex.kind === 'table') {
    const cols = ex.rows[0].filter(Boolean).slice(0, 4).join(' · ');
    const z = ex.size && ex.size.rows !== null ? L(`${ex.size.rows}${ex.size.more ? '+' : ''} 列`, `${ex.size.rows}${ex.size.more ? '+' : ''} rows`) : '';
    return [cols, z].filter(Boolean).join('  ｜ ') || null;
  }
  if (ex.kind === 'data') {
    return [ex.channels.join(' '), ex.fields.join(' '), ex.rows !== null ? L(`${ex.rows} 筆`, `${ex.rows} rows`) : ''].filter(Boolean).join(' · ');
  }
  const own = new Set([looseText(card.title), looseText(ex.title || '')]);
  const heads = (ex.outline || []).filter((t) => !own.has(looseText(t)));
  const count = ex.count && ex.count.slides ? L(`${ex.count.slides} 張投影片`, `${ex.count.slides} slides`) : '';
  if (heads.length) return [heads.join(' · '), count].filter(Boolean).join('  ｜ ');
  return count || null;
}
function applyFacts(node, ex, card) {
  const text = factsText(ex, card);
  if (text) { fill(node, h('span', { class: 'facts-text', text })); node.classList.add('has-facts'); }
}
async function fillFacts(node) {
  const key = node.dataset.facts; delete node.dataset.facts;
  const ex = await getExcerpt(key);
  const card = S.cards.find((c) => c.id === key.split('|')[0]);
  if (ex && card) applyFacts(node, ex, card);
}
async function fillExcerpt(box) {
  const key = box.dataset.excerpt, [card] = key.split('|');
  try {
    await getExcerpt(key);
    if (!excerptCache.get(key)) return;
    const keepTags = [...box.querySelectorAll(':scope > .tag-type, :scope > .card-no, :scope > .state-badge')];
    const owner = S.cards.find((c) => c.id === card) || (S.detail && S.detail.id === card ? S.detail : null);
    fill(box, excerptNode(excerptCache.get(key), owner ? owner.title : undefined), ...keepTags);
  } catch (_) { excerptCache.set(key, null); /* keep the type cover, and do not ask again */ }
}
// Keep the exact category under the title, including after filtering.
// A child of a filtered parent may use its short name. Tags stay whole.
function topicNode(card) {
  const row = h('div', { class: 'topic' });
  const chosen = S.filters.categories.map((c) => c.toLowerCase());
  const cats = [];
  // Parents the filter is about: the chosen category itself, or the parent of a chosen subcategory.
  const parents = chosen.map((x) => (x.includes(CAT_SEP.toLowerCase()) ? x.split(CAT_SEP.toLowerCase())[0] : x));
  for (const c of card.categories) {
    const k = c.toLowerCase();
    // A selected classification still belongs to the record. Keep its chip and the
    // space it occupies stable when entering or leaving that exact filter.
    if (chosen.includes(k)) { cats.unshift(c); continue; }
    const parent = parents.find((x) => k.startsWith(x + CAT_SEP.toLowerCase()));
    cats.push(parent ? c.slice(parent.length + CAT_SEP.length) : c);
  }
  if (cats.length) row.append(h('span', { class: 'cat', title: cats.join('、') }, h('span', { class: 'cat-mark' }), h('span', { class: 'cat-text', text: cats[0] + (cats.length > 1 ? ' +' + (cats.length - 1) : '') })));
  // Every tag goes in; fitTopics() hides the ones that do not fit on the line and shows "+n" for them.
  for (const t of card.tags) row.append(h('span', { class: 'tag tag-fit', text: '#' + t.name, title: tagLabel(t) }));
  if (card.tags.length) row.append(h('span', { class: 'tag tag-more', hidden: true }));
  row._tags = card.tags;
  return row;
}
// Show as many tags as the card's width allows, measured, not guessed from the number of characters.
// Read everything first and write afterwards, so the browser lays the wall out once, not once per card.
// A card that keeps its width keeps its result, so refreshes while scanning cost almost nothing.
const MORE_ROOM = 44;                                          // the "+n" chip and the gap before it
function fitTopics(root) {
  // WallFlow queues a final pass at the end of the transition. Measuring
  // each intermediate width here would interrupt motion and flip tag counts.
  if (!root||root.hasAttribute('data-flowing')) return;
  const rows = [...root.querySelectorAll(':scope > .card .topic')].filter((r) => r._tags && r._tags.length);
  const style = [S.style,S.lang,S.view,devicePixelRatio].join('|');
  const todo=[],plans=[];
  for(const r of rows){
    const width=r.clientWidth;
    if(!width)continue;
    if(r._fitStyle!==style){
      r._fitStyle=style;r._fitWidths=new Map();r._fitW=0;
    }
    if(r._fitW===width)continue;
    const tags=r.querySelectorAll('.tag-fit'),more=r.querySelector('.tag-more');
    if(r._fitWidths.has(width))plans.push([r,width,r._fitWidths.get(width),tags,more]);
    else todo.push([r,tags,more]);
  }
  for (const [,tags,more] of todo) {
    for (const tag of tags)if(tag.hidden)tag.hidden=false;
    if(!more.hidden)more.hidden=true;
  }
  // Measured from the layout (offsetLeft/offsetWidth, the row being their offset parent), not from the
  // screen: a card that is sliding or slanted in at the moment would otherwise look too narrow and keep
  // its tags hidden until the next refresh.
  for(const [r,tags,more] of todo){
    const limit = r.clientWidth;
    const last=tags[tags.length-1];
    let n=tags.length;
    if(last&&last.offsetLeft+last.offsetWidth>limit+.5){
      n=0;
      while(n<tags.length&&tags[n].offsetLeft+tags[n].offsetWidth+MORE_ROOM<=limit)n++;
    }
    // Keep just the open and closed inspector widths for this exact row.
    if(r._fitWidths.size>=2)r._fitWidths.delete(r._fitWidths.keys().next().value);
    r._fitWidths.set(limit,n);
    plans.push([r,limit,n,tags,more]);
  }
  for (const [r, limit, n, tags, more] of plans) {
    r._fitW = limit;
    tags.forEach((t, i) => { if(t.hidden!==(i>=n))t.hidden=i>=n; });
    if(more.hidden!==(n>=tags.length))more.hidden=n>=tags.length;
    if (n < tags.length&&more.textContent!=='+'+(tags.length-n)) {
      more.textContent = '+' + (tags.length - n); more.title = r._tags.slice(n).map(tagLabel).join('、');
    }
  }
}
let fitQueued = false;
function queueFit() {
  if (fitQueued) return;
  fitQueued = true;
  requestAnimationFrame(() => { fitQueued = false; fitTopics($('grid')); });
}
// The wall changes width with the window and when the side panel opens or closes.
const fitWatch = window.ResizeObserver ? new ResizeObserver(queueFit) : null, fitWatched = new WeakSet();
function watchFit(grid) { if (fitWatch && !fitWatched.has(grid)) { fitWatched.add(grid); fitWatch.observe(grid); } }
window.addEventListener('resize', queueFit);
function shortFolder(att) {
  const parts = att.path.slice(0, Math.max(0, att.path.length - att.name.length)).split(/[\\/]/).filter(Boolean);
  const sep = att.path.includes('\\') ? '\\' : '/';
  return ((parts.length > 3 ? '…' + sep : '') + parts.slice(-3).join(sep)).replaceAll(sep, sep + '\u200b');   // allow line breaks at separators
}
// Where inside a file a search hit is: line, cell, slide or speaker notes.
function locText(loc) {
  if (!loc) return '';
  if (loc.member) return L('壓縮檔內 ', 'in zip: ') + loc.member + ' · ' + locText({ ...loc, member: null });
  if (loc.type === 'names') return L('資料夾內的檔名', 'name inside the folder');
  if (loc.type === 'paras') return L(`第 ${loc.para || loc.start} 段`, `paragraph ${loc.para || loc.start}`);
  if (loc.type === 'table') {
    const [r, c] = String(loc.cell || '').split(',');
    return c ? L(`第 ${loc.table} 個表格，第 ${r} 列第 ${c} 欄`, `table ${loc.table}, row ${r}, column ${c}`) : L(`第 ${loc.table} 個表格`, `table ${loc.table}`);
  }
  if (loc.type === 'lines') return L(`第 ${loc.line || loc.start} 行`, `line ${loc.line || loc.start}`);
  if (loc.type === 'row') return loc.cell ? L(`儲存格 ${loc.cell}`, `cell ${loc.cell}`) : L(`第 ${loc.row} 列`, `row ${loc.row}`);
  if (loc.type === 'cells') return L(`工作表「${loc.sheet}」· ${loc.cell || '第 ' + loc.row + ' 列'}`, `sheet "${loc.sheet}" · ${loc.cell || 'row ' + loc.row}`);
  if (loc.type === 'slide') return L(`第 ${loc.n} 張投影片`, `slide ${loc.n}`);
  if (loc.type === 'page') return L(`第 ${loc.n} 頁`, `page ${loc.n}`);
  if (loc.type === 'notes') return L(`第 ${loc.n} 張投影片的備忘稿`, `notes of slide ${loc.n}`);
  if (loc.type === 'meta') return L('書籍／文件資料（書名、作者、簡介）', 'Details (title, author, description)');
  if (loc.type === 'toc') return L('目錄', 'Contents');
  if (loc.type === 'chapter') return L(`第 ${loc.n} 部分`, `part ${loc.n}`) + (loc.title ? L(`「${loc.title}」`, ` “${loc.title}”`) : '');
  return '';
}
const foldHighlight = (s) => s.normalize('NFKC').toLowerCase().replaceAll('μ', 'u');
// Same split as the search: spaces, 、 and commas, but a comma inside a number (1,000) stays.
const termsOf = (q) => q.normalize('NFKC').split(/[\s、]+|(?<![0-9]),|,(?![0-9])/).filter((t) => t && /[\p{L}\p{N}]/u.test(t));
// Text with every search term marked; built from text nodes only.
function marked(text, cls, own) {
  const terms = own || termsOf(S.query), folded = foldHighlight(text);
  const node = h('span', { class: cls || null });
  if (!terms.length || folded.length !== text.length) { node.textContent = text; return node; }
  const spans = [];
  // Same rule as the search: Chinese/Japanese match anywhere, other words only as whole words.
  const word = /[a-z0-9]/;
  for (const term of terms) {
    const prefix = term.endsWith('*');
    const t = foldHighlight(term).replace(/\*$/, '');
    if (!t) continue;
    const whole = !/[\u3400-\u9fff\u3040-\u30ff]/.test(t);
    let i = folded.indexOf(t);
    while (i >= 0) {
      const left = folded[i - 1] || '', right = folded[i + t.length] || '';
      const numeric = /^[+\-.]?\d/.test(t);
      const edgeOk = !whole || (!word.test(left) && !(numeric && /[+\-.]/.test(left)) && (prefix || !word.test(right)));
      if (edgeOk) spans.push([i, i + t.length]);
      i = folded.indexOf(t, i + t.length);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  let at = 0;
  for (const [a, b] of spans) {
    if (a < at) continue;
    node.append(text.slice(at, a), h('mark', { text: text.slice(a, b) }));
    at = b;
  }
  node.append(text.slice(at));
  return node;
}
const FIELD_LABELS = () => ({ title: L('標題', 'Title'), summary: L('概括', 'Overview'), notes: L('筆記', 'Notes'), tag: L('標籤', 'Tag'), category: L('分類', 'Category'), filename: L('檔名', 'Filename'), folder: L('資料夾', 'Folder'), content: L('內文', 'Content') });
function bestMatch(card) {
  // The title is already on the card, so show what else matched; text inside a file is the most useful.
  return card.matches.find((m) => m.field === 'content') || card.matches.find((m) => m.field !== 'title') || null;
}
function togetherLabel(loc) {
  return loc.type === 'slide' ? L('同張投影片', 'Same slide') : L('同列命中', 'Same row');
}
function summaryText(card) {
  return card.summary || (card.notes ? mdPlain(card.notes) : '');
}
// ---------------------------------------------------------------- LaTeX formulas (bundled KaTeX, loaded on first use)
// $$…$$ and \[…\] are display formulas; $…$ and \(…\) are inline. A lone "$5" or "$5 and $10" stays text:
// an inline formula may not start or end with a space and may not be glued to a word or number outside it.
const MATH_RE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$\w])\$(?![\s$])((?:\\\$|[^$\n])+?)(?<![\s\\])\$(?![\w$])/g;
const hasMath = (text) => typeof text === 'string' && /\$|\\\(|\\\[/.test(text) && new RegExp(MATH_RE.source).test(text);
let katexLoading = null;
function loadKatex() {
  if (window.katex) return Promise.resolve(window.katex);
  if (!katexLoading) {
    katexLoading = new Promise((resolve, reject) => {
      document.head.append(h('link', { rel: 'stylesheet', href: '/katex/katex.min.css' }));
      const script = h('script', { src: '/katex/katex.min.js' });
      script.addEventListener('load', () => resolve(window.katex));
      script.addEventListener('error', () => { katexLoading = null; reject(new Error('katex')); });
      document.head.append(script);
    });
  }
  return katexLoading;
}
function typeset(el) {
  loadKatex().then((katex) => {
    try {
      katex.render(el.dataset.tex, el, { displayMode: el.classList.contains('math-block'), throwOnError: true, strict: 'ignore',
        trust: false, maxExpand: 500, maxSize: 20, output: 'htmlAndMathml' });
      el.classList.add('math-done');
    } catch (e) {
      // A formula with a mistake stays as written, marked, with KaTeX's reason on hover.
      el.textContent = el.title; el.classList.add('math-bad');
      el.title = L('公式有誤：', 'Formula error: ') + (e && e.message ? e.message.replace(/^KaTeX parse error: /, '') : '');
    }
  }, () => {});                                   // without KaTeX the formula simply stays as written
}
// Text with formulas typeset; everything else stays plain text (never HTML).
function mathText(text, cls) {
  const node = h('span', { class: cls || null });
  if (!hasMath(text)) { node.textContent = text || ''; return node; }
  let last = 0;
  for (const m of text.matchAll(new RegExp(MATH_RE.source, 'g'))) {
    if (m.index > last) node.append(document.createTextNode(text.slice(last, m.index)));
    const block = m[1] !== undefined || m[2] !== undefined;
    const tex = (m[1] ?? m[2] ?? m[3] ?? m[4]).trim();
    const el = h('span', { class: block ? 'math math-block' : 'math', title: m[0] }, m[0]);
    el.dataset.tex = tex;
    node.append(el);
    typeset(el);
    last = m.index + m[0].length;
  }
  if (last < text.length) node.append(document.createTextNode(text.slice(last)));
  return node;
}
// Live preview under an editor field, shown only while the text contains a formula.
function mathPreview(textarea) {
  const box = h('div', { class: 'math-preview', hidden: true });
  const draw = () => {
    if (!hasMath(textarea.value)) { box.hidden = true; fill(box); return; }
    box.hidden = false;
    fill(box, h('div', { class: 'micro', text: L('公式預覽', 'Formula preview') }), mathText(textarea.value, 'd-text'));
  };
  let t = null;
  textarea.addEventListener('input', () => { clearTimeout(t); t = setTimeout(draw, 250); });
  draw();
  return box;
}

function summaryNode(card) {
  if (S.query&&card.proof) return SearchSources.summary(card);
  const m = S.query ? bestMatch(card) : null;
  if (m) {
    const label = h('span', { class: 'match-label', text: m.together ? togetherLabel(m.loc) : (FIELD_LABELS()[m.field] || m.field) });
    const location = m.field === 'content' ? locText(m.loc) + ' · ' + m.name : '';
    const source = m.copy_sha ? L('副本 · ', 'Saved copy · ') : '';
    const where = location ? h('span', { class: 'match-where', text: source + location, title: source + location }) : null;
    return h('div', { class: 'card-summary card-match' }, h('div', { class: 'match-head' }, label, where), marked(m.text));
  }
  const text = summaryText(card);
  if (text || !card.attachments.length) return h('div', { class: 'card-summary' }, mathText(text));
  // No overview: what is in the file (filled in when the card scrolls into view); until then, and when the
  // file has nothing to say, the last folder name. The full path is in the tooltip and the detail panel.
  const att = card.attachments[0];
  const more = card.attachments.length > 1 ? L(` 等 ${card.attachments.length} 份`, ` +${card.attachments.length - 1}`) : '';
  const folder = att.path.slice(0, Math.max(0, att.path.length - att.name.length)).split(/[\\/]/).filter(Boolean).pop() || '';
  const node = h('div', { class: 'card-summary card-facts', title: L('原始位置：', 'Location: ') + att.path },
    h('span', { class: 'facts-folder' }, icon('folder', 13), h('span', { text: folder + more })));
  if (FACT_TYPES.test(att.name)) {
    const key = card.id + '|' + att.id + '|' + card.revision;
    if (excerptCache.has(key)) applyFacts(node, excerptCache.get(key), card); else node.dataset.facts = key;
  }
  return node;
}
// Every card has a date: its content date when one was given, otherwise its newest file's date, otherwise the
// day it was made (the server works it out). A date that is not the content date is shown lighter, and says so.
function cardDate(card) {
  const d = card.date || card.content_date;
  if (!d) return null;
  const from = card.date_source || 'content';
  return { text: d, soft: from !== 'content',
    title: from === 'file' ? L('檔案修改日期（沒有填內容日期）', 'File date (no content date given)')
      : from === 'created' ? L('建立卡片的日期（沒有填內容日期）', 'Day the card was made (no content date given)') : L('內容日期', 'Content date') };
}
function stateBadge(card) {
  if (card.organize_state === 'classified') return null;
  return h('span', { class: 'state-badge', text: card.organize_state === 'unclassified' ? L('未整理', 'Not organized') : L('已忽略', 'Ignored') });
}
function cardNode(card, index, frame) {
  const selected = S.selected.has(card.id);
  const check = h('input', { type: 'checkbox', class: 'pick', checked: selected, 'aria-label': L('選取這張卡片', 'Select this card'),
    onclick: (e) => {
      e.stopPropagation();
      if (e.shiftKey && S.anchor !== null && S.anchor !== index) {     // Shift: tick every card between the last one and this one
        const [a, b] = [Math.min(S.anchor, index), Math.max(S.anchor, index)];
        S.cards.slice(a, b + 1).forEach((c) => S.selected.set(c.id, c.revision));
        S.anchor = index; e.preventDefault(); renderResults();
        // Cancelling a checkbox click restores its old checked property after
        // dispatch. Match the range again once the browser finishes that step.
        setTimeout(() => { if (check.isConnected) check.checked = S.selected.has(card.id); }, 0);
        return;
      }
      S.anchor = index;
    },
    onchange: (e) => { if (e.target.checked) S.selected.set(card.id, card.revision); else S.selected.delete(card.id); node.classList.toggle('card-picked', e.target.checked); renderBatch(); } });
  const attrs = (cls) => ({ class: cls + ' kind-' + (card.kind || 'file') + (S.detailId === card.id ? ' card-active' : '') + (selected ? ' card-picked' : ''), tabindex: '0', role: 'button', 'data-id': card.id, draggable: 'true',
    ondragstart: (e) => startCardDrag(e, card), ondragend: endCardDrag, 'aria-label': card.title,
    onclick:e=>{
      if (TakeFiles.enabled() && (e.ctrlKey || e.shiftKey) && !e.altKey && !e.metaKey) {
        // Use the original Shift-range and check/uncheck paths, including
        // the current checkbox retained by a virtualized card frame.
        const input=e.currentTarget.querySelector('.pick');
        input?.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,shiftKey:e.shiftKey}));
        e.currentTarget.focus({preventScroll:true});return;
      }
      showCard(card.id);
    },
    'aria-haspopup': S.overview?.lab_card_menu ? 'menu' : null,
    'aria-keyshortcuts': S.overview?.lab_card_menu ? 'Shift+F10 Control+C' : null,
    onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === node) { e.preventDefault(); showCard(card.id); } } });
  let node;
  const render = (cls, ...parts) => {
    if (!frame) return h('article', attrs(cls), ...parts);
    // Keep the original event handlers, drag payload, focus and the actual
    // checkbox, even when the user pressed a pointer between two chunks.
    const mark = frame.classList.contains('lab-found');
    const active = document.activeElement;
    const pick = frame.querySelector(':scope > .pick-wrap');
    const focused = pick && pick.contains(active);
    if (pick) parts[parts.length-1] = pick;
    frame.className = attrs(cls).class;
    if (mark) frame.classList.add('lab-found');
    frame.removeAttribute('aria-busy');
    fill(frame, ...parts);
    if (focused) active.focus({preventScroll:true});
    return frame;
  };
  if (!card.cover) {
    // The real title and ID are already here. Keep all actions available
    // without fabricating a date, file type, summary or thumbnail.
    const title = h('div', { class: 'card-title', title: card.title }, breakable(card.title));
    const pick = h('label', { class: 'pick-wrap', onclick: (e) => e.stopPropagation() }, check);
    node = S.view==='list' ? render('card row-card', h('span'), h('span'),
      h('div',{class:'row-main'}, title), h('div',{class:'row-topic'}, topicNode(card)), pick) :
      render('card', h('div',{class:'cover cover-none'}), h('div',{class:'card-body'},title,topicNode(card)), pick);
    node.setAttribute('aria-busy','true');
    return node;
  }
  if (S.view === 'list') {
    // List: a table of fixed columns, no pictures. Type and date line up for comparing versions.
    node = render('card row-card',
      h('span', { class: 'row-type' }, h('span',{class:'file-kind',text:typeCode(card)})),
      (() => { const d = cardDate(card); return h('span', { class: 'row-date' + (d && d.soft ? ' date-soft' : ''), title: d ? d.title : null, text: d ? d.text : '—' }); })(),
      h('div', { class: 'row-main' }, h('div', { class: 'card-title', title: card.title }, breakable(displayTitle(card))), summaryNode(card),TakeFiles.countButton(card)),
      h('div', { class: 'row-topic' }, S.stateFilter === 'all' ? stateBadge(card) : null, topicNode(card)),
      h('label', { class: 'pick-wrap', onclick: (e) => e.stopPropagation() }, check));
    Inspector.wallTools(card,node);
    return node;
  }
  // Compact view: a cover only where a picture tells you something (photos, scope shots, your own covers);
  // decks and documents full of text show their title instead.
  const dense = S.view === 'dense';
  const pictured = ['image', 'manual'].includes(card.cover.mode);
  // Compact cards are all the same height; a picture is a small square beside the title, not a banner.
  const cover = dense ? h('div', { class: 'cover cover-none' }) : coverNode(card, false, index < 30);   // the first screens load at once (1.9.4)
  const thumb = dense && pictured ? h('img', { class: 'dense-thumb', alt: '', loading: 'lazy', decoding: 'async', draggable: 'false',
    src: coverAddress(card),
    onerror: (e) => e.target.remove() }) : null;
  // Type, date and number of files sit together on the top line (in the type's colour); no footer row.
  const n = card.attachments.length;
  const when = cardDate(card);
  cover.append(h('span', { class: 'tag-type', title: kindLabel(card.kind) }, h('span',{class:'file-kind',text:typeCode(card)}),
    when ? h('span', { class: 'meta' + (when.soft ? ' date-soft' : ''), title: when.title, text: '  ·  ' + when.text }) : null,
    n > 1 && !TakeFiles.enabled() ? h('span', { class: 'meta', text: L(`  ·  ${n} 份`, `  ·  ${n} files`) }) : null,
    S.stateFilter === 'all' ? stateBadge(card) : null));        // on the top line, never over the cover's text
  const filesButton = TakeFiles.countButton(card);
  if (filesButton) cover.append(filesButton);
  node = render('card' + (thumb ? ' has-thumb' : ''),
  cover,
  h('div', { class: 'card-body' }, thumb,
    h('div', { class: 'card-title', title: card.title }, breakable(displayTitle(card))),
    summaryNode(card),
    topicNode(card)),

  h('label', { class: 'pick-wrap', onclick: (e) => e.stopPropagation() }, check));
  Inspector.wallTools(card,node);
  return node;
}

// ---------------------------------------------------------------- dragging inside the window
// Cards onto the sidebar: a category adds it, Work wall / Inbox / Ignored change where the cards are.
// Categories within the sidebar: reorder. Ticked cards travel together.
function startCardDrag(e, card) {
  if (TakeFiles.dragCard(e,card)) return;
  const items = S.selected.has(card.id) ? selectedItems() : [{ id: card.id, revision: card.revision }];
  S.dragCards = items;
  S.dragOrigin=e.currentTarget;
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('application/x-ea-cards', JSON.stringify(items.map((x) => x.id)));
  if (!TakeFiles.enabled()) e.dataTransfer.setData('text/plain', card.title);
  if (items.length > 1) {
    const ghost = h('div', { class: 'drag-ghost', text: L(`${items.length} 張卡片`, `${items.length} cards`) });
    document.body.append(ghost); e.dataTransfer.setDragImage(ghost, 20, 20); setTimeout(() => ghost.remove(), 0);
  }
  document.body.classList.add('dragging-cards');
}
function endCardDrag() {
  S.dragCards = null; S.dragOrigin=null; document.body.classList.remove('dragging-cards');
  document.querySelectorAll('.drop-hot').forEach((x) => x.classList.remove('drop-hot'));
}
function cardDropTarget(el, apply) {
  el.addEventListener('dragover', (e) => { if (!S.dragCards) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; el.classList.add('drop-hot'); });
  el.addEventListener('dragleave', () => el.classList.remove('drop-hot'));
  el.addEventListener('drop', (e) => {
    if (!S.dragCards) return;
    e.preventDefault(); e.stopPropagation();
    const items = S.dragCards; endCardDrag(); apply(items);
  });
  return el;
}
async function moveCards(items, state, label) {
  await guard(async () => {
    const r = await api('/api/cards/batch', { items, state });
    toast(r.failed.length ? L(`${r.done} 張已移到「${label}」，${r.failed.length} 張未變更。`, `${r.done} moved to ${label}, ${r.failed.length} unchanged.`)
      : L(`已把 ${r.done} 張移到「${label}」。`, `Moved ${r.done} to ${label}.`), r.failed.length ? 'error' : undefined);
    S.selected.clear(); S.anchor = null; await refresh();
  });
}
let dragCategory = null;
const CAT_SEP = ' › ';
const parentOf = (name) => (name.includes(CAT_SEP) ? name.split(CAT_SEP)[0] : null);
function toggleCollapsed(name) {
  if (S.collapsed.has(name)) S.collapsed.delete(name); else S.collapsed.add(name);
  try { localStorage.setItem('ea.collapsed', JSON.stringify([...S.collapsed])); } catch (_) { /* storage off: remember for this session only */ }
}
function categoryDrag(btn, name) {
  cardDropTarget(btn, async (items) => {
    await guard(async () => {
      const r = await api('/api/cards/batch', { items, add_categories: [name] });
      toast(L(`已把 ${r.done} 張加入分類「${name}」。`, `Added ${r.done} to “${name}”.`) + (r.failed.length ? L(`${r.failed.length} 張未變更。`, ` ${r.failed.length} unchanged.`) : ''), r.failed.length ? 'error' : undefined);
      S.selected.clear(); S.anchor = null; await refresh();
    });
  });
  // Dragging a category reorders it among its siblings: top-level among top-level, subcategories within their parent.
  const sibling = () => dragCategory && dragCategory !== name && parentOf(dragCategory) === parentOf(name);
  btn.addEventListener('dragstart', (e) => {
    dragCategory = name; e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-ea-category', name); btn.classList.add('nav-dragging');
  });
  btn.addEventListener('dragend', () => { dragCategory = null; btn.classList.remove('nav-dragging'); document.querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before')); });
  btn.addEventListener('dragover', (e) => {
    if (!sibling()) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move'; btn.classList.add('drop-before');
  });
  btn.addEventListener('dragleave', () => btn.classList.remove('drop-before'));
  btn.addEventListener('drop', async (e) => {
    if (!sibling()) return;
    e.preventDefault(); e.stopPropagation();
    const moving = dragCategory, names = S.overview.categories.map((c) => c.name).filter((n) => parentOf(n) === parentOf(name));
    let target = names.indexOf(name);
    if (names.indexOf(moving) < target) target -= 1;          // it leaves its old place first
    dragCategory = null;
    await guard(async () => { await api('/api/category/place', { name: moving, index: target }); await loadOverview(); renderRail(); });
  });
  return btn;
}
