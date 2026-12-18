/* Engineering Archive — Loading data, switching pages, the side rail, Recently deleted.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// ---------------------------------------------------------------- data loading
function applyChrome() {
  document.documentElement.dataset.theme = S.theme;
  document.documentElement.dataset.palette = S.palette || 'orange';
  document.documentElement.dataset.style = S.style || 'standard';
  document.documentElement.lang = S.lang === 'zh-TW' ? 'zh-Hant' : S.lang === 'zh-CN' ? 'zh-Hans' : 'en';
  Studio.sync();
}
// The wall is stateFilter 'all' (organized and inbox cards) or 'classified' (organized only, "只看已整理").
const wallState = () => (S.wallOnly ? 'classified' : 'all');
const isWall = () => S.stateFilter === 'all' || S.stateFilter === 'classified';
async function loadOverview() {
  const previous = S.overview?.generation;
  const o = await api('/api/overview');
  if (S.overview?.generation !== previous && o.generation !== S.overview?.generation) {
    throw new ApiError({code:'archive_changed',zh:'已切換資料庫。',en:'The archive changed.'});
  }
  S.overview = o; S.rev = o.data_rev; S.lang = o.language; S.view = o.view; S.theme = o.theme; S.palette = o.palette || 'orange'; S.style = o.style || 'standard';
  S.wallOnly = !!o.wall_only;
  Studio.restore(o);
  if (o.archive) AppWindow.start(o);
  // The first overview of an archive puts the wall in the remembered mode; after that the user's choice stands.
  if (!S.wallSeen && o.archive) { S.wallSeen = true; if (S.stateFilter === 'all' && S.wallOnly) S.stateFilter = 'classified'; }
  SearchHistory.start(o);
  Recovery.start(o);
  applyChrome();
  return o;
}
// Large wall reads allow the browser to paint, edit and handle a newer query
// while data arrives. Never publish a partial set of rows to selection or search.
let wallRequest = null;
async function readWallBlocks(response, signal) {
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal:true });
  let cards, fields, revision, seed, n = 0, carry = '', lastYield = performance.now(), lastPaint = -1;
  const loading = document.querySelector('#lab-loading .lab-loader');
  let caption;
  const progress = () => {
    const percent = Math.floor(n * 100 / cards.length);
    if (percent === lastPaint || signal?.aborted) return;
    lastPaint = percent;
    if (loading && !caption) {
      caption = h('span', { class: 'lab-load-count', 'aria-hidden':'true' });
      loading.append(caption);
    }
    if (caption) caption.textContent = L('載入卡片', 'Loading cards') + '　' + n.toLocaleString() + ' / ' + cards.length.toLocaleString();
    const meter = loading || document.querySelector('.ea-progress');
    if (meter) meter.style.setProperty('--done', percent + '%');
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      carry += decoder.decode(value, { stream: !done });
      let start = 0, end;
      while ((end = carry.indexOf('\n', start)) !== -1) {
        if (signal?.aborted) throw signal.reason;
        const block = JSON.parse(carry.slice(start, end));
        start = end + 1;
        if (!fields) {
          if (!Number.isSafeInteger(block.count) || block.count < 1 || !Array.isArray(block.card_fields) ||
              !block.card_fields.includes('id') || block.card_fields.includes('__proto__')) throw Error('Invalid column header');
          if (block.window !== undefined) seed = WallPages.open(block);
          fields = block.card_fields;
          cards = new Array(block.count);
          revision = block.data_rev;
          continue;
        }
        if (!Array.isArray(block) || n + block.length > cards.length) throw Error('Bad wall block');
        for (const row of block) {
          if (!Array.isArray(row) || row.length !== fields.length) throw Error('Incomplete wall row');
          if (seed) { cards[n++] = WallPages.compact(row); continue; }
          const card = {};
          for (let j = 0; j < fields.length; j++) card[fields[j]] = row[j];
          cards[n++] = card;
        }
        const elapsed = performance.now() - lastYield;
        if (elapsed > 8) {
          progress();
          if (window.scheduler?.yield) await window.scheduler.yield();
          else await new Promise(resolve => setTimeout(resolve, 0));
          lastYield = performance.now();
        }
      }
      carry = carry.slice(start);
      if (done) break;
    }
    if (carry.length || !cards || cards.length !== n) throw Error('Incomplete result');
    progress();
    if (seed) WallPages.checkSeed(cards, seed);
    return { cards, seed, data_rev: revision };
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
// user: the user asked for this list (search, filter, navigation), so the change may be animated.
async function loadCards(user, supersede = user) {
  if (user) {QuickPages.close();TakeFiles.hide();SearchSources.hide();}
  SearchHistory.beforeLoad(user);
  if (supersede) stopPendingDetail();
  if (user) S.animateCards = true;
  const seq = ++S.loadSeq;
  const layout = window.ReadableStream && window.TextDecoder && 'body' in Response.prototype ? 'blocks' : 'rows';
  const params = new URLSearchParams({ q: S.query, state: S.stateFilter, filters: JSON.stringify(S.filters), layout });
  if (S.overview?.archive && layout === 'blocks' && !S.query) params.set('window', '1');
  wallRequest?.abort();
  const controller = wallRequest = new AbortController();
  let data;
  try {
    data = await api('/api/cards?' + params, undefined, controller.signal);
  } catch (error) {
    if (controller.signal.aborted || seq !== S.loadSeq) return false;
    if (error.code==='offline'||error.code==='incomplete') S.stale=true;
    throw error;
  } finally {
    if (wallRequest === controller) wallRequest = null;
  }
  if (seq !== S.loadSeq) return false;      // a newer request superseded this one
  // Large result sets share field names in transit. Reuse the outer array so
  // every subsequent EA component still receives its usual card objects.
  const fields = data.card_fields;
  if (fields) {
    // Hydrate large results cooperatively. Publish the array once, and leave
    // the previous wall interactive until the newest request has completed.
    let slice = performance.now();
    for (let i = 0; i < data.cards.length; i++) {
      if (i && !(i % 4096) && performance.now() - slice > 12) {
        if (window.scheduler?.yield) await window.scheduler.yield();
        else await new Promise(resolve => setTimeout(resolve, 0));
        if (seq !== S.loadSeq) return false;
        slice = performance.now();
      }
      const row = data.cards[i], card = {};
      for (let j = 0; j < fields.length; j++) card[fields[j]] = row[j];
      data.cards[i] = card;
    }
  }
  WallPages.publish(data);
  S.wallQuery = params.get('q').trim();
  S.cards = data.cards; S.rev = data.data_rev; S.anchor = null;
  SearchHistory.loaded();
  if (S.selected.size) {
    const alive = new Map();
    for (const card of S.cards) if (S.selected.has(card.id)) alive.set(card.id, card.revision);
    for (const id of S.selected.keys()) {
      if (alive.has(id)) S.selected.set(id, alive.get(id)); else S.selected.delete(id);
    }
  }
  return true;
}
function pruneFilters() {
  const o = S.overview && S.overview.options; if (!o) return;
  const cats = new Set(o.categories.map((c) => c.toLowerCase()));
  const tags = new Set(o.tags.map((t) => (t.group + '\u0000' + t.name).toLowerCase()));
  S.filters.categories = S.filters.categories.filter((c) => cats.has(c.toLowerCase()));
  S.filters.tags = S.filters.tags.filter((t) => tags.has((t.group + '\u0000' + t.name).toLowerCase()));
}
async function refresh(keepDetail) {
  await loadOverview();
  pruneFilters();
  if (!S.overview.archive) { S.route = 'setup'; try { await loadArchives(); } catch (_) { S.archives = null; } renderAll(); return; }
  if (!await loadCards()) return;
  if (S.detailId && keepDetail !== false) {
    const seq = S.detailSeq, id = S.detailId;
    try {
      const { card } = await api('/api/card?id=' + encodeURIComponent(id));
      if (seq === S.detailSeq && id === S.detailId) S.detail = card;
    } catch (_) {
      if (seq === S.detailSeq && id === S.detailId) { S.detailId = null; S.detail = null; }
    }
  }
  renderAll();
}
function renderAll() {
  renderRail();
  const paged = S.route !== 'wall';
  $('wall').hidden = paged; $('page').hidden = !paged;
  if (S.route === 'wall') renderWall();
  else if (S.route === 'editor') renderEditor();
  else if (S.route === 'watch') renderWatch();
  else if (S.route === 'settings') renderSettings();
  else if (S.route === 'vocab') renderVocab();
  else if (S.route === 'setup') renderSetup();
  else if (S.route === 'import') renderImport();
  else if (S.route === 'trash') renderTrash();
  renderDetail();
}
function clearSelection() {
  Gestures.releaseSelection();
  S.selected.clear(); S.anchor = null;
  if (S.stale && S.route === 'wall') { S.stale = false; guard(() => refresh()); } else renderResults();
}
async function go(route) {
  if (S.route === 'editor' && route !== 'editor' && !(await leaveEditor())) return;
  closeLayer();
  const from = S.route;
  if (route !== 'wall') { S.detailSeq++; S.detailPending = false; }
  S.route = route;
  if (route === 'watch') await guard(async () => { S.watch = await api('/api/watch'); });
  if (route === 'import') loadPrompt();
  if (route === 'trash') await guard(async () => { S.trash = await api('/api/trash'); });
  if (route === 'vocab') { S.vocabPick = { categories: new Set(), tags: new Set() }; await guard(async () => { S.vocab = await api('/api/vocabulary'); S.nameRules = await api('/api/namerules'); }); }
  if (route === 'settings') { S.update = null; S.backups = null; S.archives = null; S.index = null; S.renders = null; S.full = null; S.dups = null; S.vaultInfo = null; guard(async () => { await Promise.all([loadBackups(), loadArchives(), loadIndex(), loadRenders(), loadFull(), loadVault(), (async () => { S.update = await api('/api/update'); })()]); if (S.route === 'settings') renderSettings(); }); }
  if (route === 'wall' && S.stale) { await pageSlide(from, route, async () => { S.stale = false; await guard(() => refresh()); }); return; }
  if (S.route !== route) return;
  await pageSlide(from, route, async () => renderAll());
}

// ---------------------------------------------------------------- recently opened
// Cards whose file was opened lately (see applyRecent in 05-detail.js). The group folds away with a click on
// its title; whether it is open is kept in the archive (setting ui:recent), so it stays that way after a restart.
function recentGroup(o) {
  const open = o.recent_open !== false;
  const list = h('div', { class: 'rail-recent-list', hidden: !open },
    o.recent.map((r) => h('button', { class: 'nav nav-sub nav-recent' + (S.detailId === r.id ? ' nav-active' : ''), type: 'button', title: r.title, 'data-card': r.id,
      onclick: async () => { if (S.route !== 'wall') await go('wall'); showCard(r.id); } },
    h('span', { class: 'nav-mark' }), h('span', { class: 'nav-icon' }, icon('clock', 13)), h('span', { class: 'nav-label', text: r.title }))));
  const count = h('span', { class: 'rail-fold-count', text: pad2(o.recent.length), hidden: open });
  const toggle = h('button', { class: 'rail-fold', type: 'button', 'aria-expanded': String(open),
    title: open ? L('收起', 'Fold away') : L('展開', 'Show'),
    onclick: () => {
      const now = list.hidden;                       // hidden now → opening
      o.recent_open = now;
      group.classList.toggle('rail-folded', !now);
      toggle.setAttribute('aria-expanded', String(now)); toggle.title = now ? L('收起', 'Fold away') : L('展開', 'Show');
      count.hidden = now;
      if (now) { list.hidden = false; foldOpen(list); } else foldClose(list);
      guard(() => api('/api/settings', { recent_open: now }));
    } }, icon('down', 10), h('span', { class: 'micro rail-title', text: L('最近開過', 'RECENTLY OPENED') }), count);
  const group = h('div', { class: 'rail-group rail-recent' + (open ? '' : ' rail-folded') },
    h('div', { class: 'rail-title-row' }, toggle,
      h('button', { class: 'rail-link', type: 'button', title: L('清空這份清單（卡片不受影響）', 'Empty this list (cards are not affected)'),
        onclick: () => guard(async () => { S.overview.recent = (await api('/api/recent/clear', {})).recent; renderRail(); }) }, L('清除', 'Clear'))),
    list);
  return group;
}
// ---------------------------------------------------------------- recently deleted
function renderTrash() {
  const x = S.trash || { items: [], days: 30 };
  const why = (e) => (e.reason === 'merged' ? L(`合併到「${e.note}」時移除`, `removed when merged into “${e.note}”`)
    : e.reason === 'split' ? L('拆開後沒有剩下檔案', 'left empty by a split')
    : e.reason === 'files_deleted' ? L('原始檔案在監看資料夾裡被刪除', 'its files were deleted from a watched folder') : L('刪除', 'deleted'));
  const act = async (path, body, done) => guard(async () => { S.trash = await api(path, body); await refresh(); renderAll(); if (done) toast(done); });
  fill($('page'),
    h('header', { class: 'page-head' },
      h('div', { class: 'title-block' }, h('div', { class: 'micro eyebrow' }, h('span', { class: 'hatch-mark' }), 'RECENTLY DELETED'), h('h1', { text: L('最近刪除', 'Recently deleted') })),
      h('p', { class: 'hint', text: L(`刪除的卡片、合併時被併掉的卡片會在這裡保留 ${x.days} 天，可以還原（連同檔案連結、分類、標籤、封面）。原始檔案從來不會被刪除。`,
        `Deleted cards, and cards merged into another, stay here for ${x.days} days and can be restored with their files, categories, tags and cover. Original files are never deleted.`) })),
    h('div', { class: 'form' }, h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', { text: L(`卡片 · ${x.items.length}`, `Cards · ${x.items.length}`) }),
        x.items.length ? h('button', { class: 'btn btn-danger', type: 'button', onclick: async () => {
          if (await confirmBox(L('全部永久刪除', 'Delete all for good'), L(`永久刪除這 ${x.items.length} 張卡片？之後就不能還原了（原始檔案不受影響）。`, `Delete these ${x.items.length} cards for good? They cannot be restored afterwards (original files are not affected).`), L('永久刪除', 'Delete for good'), true))
            act('/api/trash/forget', { all: true }, L('已清空。', 'Emptied.'));
        } }, L('全部永久刪除', 'Delete all for good')) : null),
    x.items.length ? h('div', { class: 'vlist trash-list' }, x.items.map((e) => h('div', { class: 'vrow trash-row' },
      h('div', { class: 'nrule-text' },
        h('strong', { text: e.title }),
        h('span', { class: 'hint', text: stamp(e.deleted_at) + ' · ' + why(e) + ' · ' + L(`${e.file_count} 份檔案`, `${e.file_count} files`) + (e.categories.length ? ' · ' + e.categories.join('、') : '') }),
        e.files.length ? h('span', { class: 'file-path hint', text: e.files.slice(0, 4).join('、') + (e.file_count > 4 ? '…' : '') }) : null),
      h('div', { class: 'inline' },
        h('button', { class: 'btn btn-ink', type: 'button', onclick: () => act('/api/trash/restore', { id: e.id }, L('已還原。', 'Restored.')) }, L('還原', 'Restore')),
        h('button', { class: 'btn btn-small btn-danger', type: 'button', onclick: () => act('/api/trash/forget', { id: e.id }) }, L('永久刪除', 'Delete for good'))))))
      : h('p', { class: 'hint', text: L('沒有最近刪除的卡片。', 'Nothing deleted recently.') }))),
    h('div', { class: 'page-foot' }, h('button', { class: 'btn', type: 'button', onclick: () => go('wall') }, icon('back', 14), L('返回工作牆', 'Back to the wall'))));
}

// ---------------------------------------------------------------- saved views
// A search and its filters, kept under a name in the rail: one click brings them back.
const EMPTY_FILTERS = () => ({ categories: [], uncategorized: false, tags: [], kinds: [], folders: [], date_from: '', date_to: '', sort: 'relevance' });
const viewKey = (state, query, f) => JSON.stringify([state, (query || '').trim(), [...f.categories].sort(), !!f.uncategorized,
  f.tags.map((x) => (x.group + '\u0000' + x.name).toLowerCase()).sort(), [...f.kinds].sort(), [...f.folders].sort(), f.date_from || '', f.date_to || '']);
const viewIsActive = (v) => viewKey(v.state, v.query, { ...EMPTY_FILTERS(), ...v.filters }) === viewKey(S.stateFilter, S.query, S.filters);
function viewSummary(v) {
  const f = v.filters, bits = [];
  if (v.state !== 'all') bits.push(v.state === 'unclassified' ? L('收件匣', 'Inbox') : L('已忽略', 'Ignored'));
  if (v.query) bits.push(L('搜尋「', 'search “') + v.query + L('」', '”'));
  bits.push(...f.categories, ...f.tags.map((x) => '#' + x.name), ...f.kinds.map(kindLabel), ...f.folders.map((d) => '▸ ' + d.split(/[\\/]/).filter(Boolean).pop()));
  if (f.date_from || f.date_to) bits.push((f.date_from || '…') + ' → ' + (f.date_to || '…'));
  return bits.join(' · ');
}
async function openView(v) {
  if (S.route === 'editor' && !(await leaveEditor())) return;
  S.stateFilter = v.state; S.query = v.query || ''; S.filters = { ...EMPTY_FILTERS(), ...v.filters, sort: v.filters.sort || S.filters.sort };
  const from = S.route;
  S.selected.clear(); S.route = 'wall';
  pruneFilters();
  await pageSlide(from, 'wall', () => guard(async () => { if (await loadCards(true)) renderAll(); }));
}
async function saveView() {
  const input = h('input', { class: 'input', type: 'text', maxlength: '40', placeholder: L('例如：京都旅行的照片', 'e.g. Kyoto trip photos'), 'aria-label': L('名稱', 'Name') });
  const now = { name: '', state: S.stateFilter, query: S.query, filters: S.filters };
  const same = (S.overview.views || []).find((v) => viewIsActive(v));
  if (same) input.value = same.name;
  const ok = await dialog(L('儲存成常用篩選', 'Save as a view'), h('div', { class: 'stack' },
    h('p', { class: 'hint', text: L('現在的條件：', 'Current conditions: ') + (viewSummary(now) || L('全部卡片', 'all cards')) }),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: L('名稱（會出現在左側欄）', 'Name (shown in the side rail)') }), input),
    h('p', { class: 'hint', text: L('同名的會被取代。條件裡的分類或標籤之後被刪掉，那個條件就會略過。', 'A view with the same name is replaced. Conditions on categories or tags deleted later are skipped.') })),
  [{ label: L('取消', 'Cancel'), value: false }, { label: L('儲存', 'Save'), value: true, primary: true }]);
  if (!ok) return;
  await guard(async () => {
    const r = await api('/api/views/save', { name: input.value, state: S.stateFilter, query: S.query, filters: S.filters });
    S.overview.views = r.views; renderAll(); toast(L('已加到左側欄。', 'Added to the side rail.'));
  });
}
async function deleteView(v) {
  if (!(await confirmBox(L('刪除常用篩選', 'Delete saved view'), L(`刪除「${v.name}」？卡片不受影響。`, `Delete “${v.name}”? Cards are not affected.`), L('刪除', 'Delete'), true))) return;
  await guard(async () => { const r = await api('/api/views/delete', { id: v.id }); S.overview.views = r.views; renderAll(); });
}

// ---------------------------------------------------------------- rail
function navButton(label, count, active, onclick, hot, iconName, dropState) {
  const btn = h('button', { class: 'nav' + (active ? ' nav-active' : ''), type: 'button', onclick, title: label, 'aria-label': label, 'aria-current': active ? 'page' : null },
    h('span', { class: 'nav-mark' }), iconName ? h('span', { class: 'nav-icon' }, icon(iconName, 16)) : null, h('span', { class: 'nav-label', text: label }),
    count === null ? null : h('span', { class: 'nav-count' + (hot && count > 0 ? ' nav-count-hot' : ''), text: pad2(count) }));
  if (dropState) cardDropTarget(btn, (items) => moveCards(items, dropState, label));
  return btn;
}
function railButton(route, iconName, label) {
  return h('button', { class: 'btn btn-rail' + (S.route === route ? ' btn-rail-on' : ''), type: 'button', title: label, 'aria-label': label, onclick: () => go(route) },
    h('span', { class: 'btn-rail-icon' }, icon(iconName, 16)), h('span', { class: 'btn-rail-label', text: label }));
}
// Only local static resources from the verified official release.
async function openSupportDialog() {
  const host=$('layer'), route=S.route;
  const box=h('div',{class:'stack support-box','aria-busy':'true'});
  const unavailable=()=>fill(box,h('p',{class:'hint',text:L('暫時無法顯示支持資訊。','Support information is currently unavailable.')}));
  dialog(L('支持作者','Support the author'),box,[{label:L('關閉','Close'),value:true,primary:true}]);
  try {
    const response=await fetch('/support.json',{cache:'no-store',credentials:'same-origin',redirect:'error'});
    if(!response.ok)throw Error();
    const cfg=await response.json();
    if(!host.contains(box)||route!==S.route)return;
    if(cfg.qr_image!=='support_qr.png')throw Error();
    const image=h('img',{class:'support-qr-img',alt:L('贊助二維碼','Support QR')});
    image.addEventListener('error',unavailable,{once:true});
    fill(box,h('p',{class:'d-text',text:L(cfg.message_zh,cfg.message_en)}),
      h('figure',{class:'support-qr-wrap'},image,
        h('figcaption',{class:'hint',text:L(cfg.qr_caption_zh,cfg.qr_caption_en)})));
    image.src='/support_qr.png';
  } catch {unavailable();}
  finally {box.removeAttribute('aria-busy');}
}

function renderRail() {
  const o = S.overview, rail = $('rail');
  const brand = h('div', { class: 'brand' }, h('div', { class: 'brand-mark', 'aria-hidden': 'true' }, 'EA'),
    h('div', { class: 'brand-name' }, h('span', { text: 'ENGINEERING' }), h('span', { class: 'brand-sub', text: 'ARCHIVE' })));
  if (!o || !o.archive) { fill(rail, brand); return; }
  const c = o.counts, onWall = S.route === 'wall';
  // Replaying an older wall scope changes this view, not the saved preference.
  const scope = isWall() ? S.stateFilter : wallState();
  const setState = (state) => async () => {
    if (S.route === 'editor' && !(await leaveEditor())) return;
    const from = S.route;
    S.stateFilter = state; S.selected.clear(); S.route = 'wall'; S.stale = false;
    await pageSlide(from, 'wall', () => guard(async () => { if (await loadCards(true)) renderAll(); }));
  };
  const one = S.filters.categories.length === 1 ? S.filters.categories[0] : null;
  const catButton = (cat, kids) => {
    const leaf = cat.parent ? cat.name.slice(cat.parent.length + CAT_SEP.length) : cat.name;
    const closed = S.collapsed.has(cat.name);
    const caret = kids ? h('span', { class: 'nav-caret', role: 'button', title: closed ? L('展開子分類', 'Show subcategories') : L('收合子分類', 'Hide subcategories'),
      onclick: (e) => { e.stopPropagation(); toggleCollapsed(cat.name); renderRail(); } }, closed ? '▸' : '▾') : null;
    return categoryDrag(h('button', {
      class: 'nav nav-sub' + (cat.parent ? ' nav-child' : '') + (onWall && one === cat.name ? ' nav-active' : ''), type: 'button', draggable: 'true', title: cat.name,
      onclick: async () => {
        if (S.route === 'editor' && !(await leaveEditor())) return;
        S.filters.categories = one === cat.name && onWall ? [] : [cat.name];
        if (!onWall) S.stateFilter = wallState();    // in the inbox or ignored list, filter there instead of jumping to the wall
        const from = S.route;
        S.route = 'wall'; S.selected.clear();
        await pageSlide(from, 'wall', () => guard(async () => { if (await loadCards(true)) renderAll(); }));
      },
    }, caret || h('span', { class: 'nav-box' }), h('span', { class: 'nav-label', text: leaf }), h('span', { class: 'nav-count', text: pad2(cat.parent ? cat.count : (cat.total ?? cat.count)) })), cat.name);
  };
  const categories = [];
  for (const cat of o.categories.filter((x) => !x.parent)) {
    const kids = o.categories.filter((x) => x.parent && x.parent.toLowerCase() === cat.name.toLowerCase());
    categories.push(catButton(cat, kids.length));
    if (kids.length && !S.collapsed.has(cat.name)) kids.forEach((k) => categories.push(catButton(k, 0)));
  }
  const scan = o.scan;
  const ix = scan.indexing || {};
  const status = scan.scanning ? L('掃描中…', 'Scanning…')
    : ix.running ? L(`讀取附件內文 ${ix.done}/${ix.total}`, `Reading file text ${ix.done}/${ix.total}`)
    : scan.enabled ? L(`監看中 · ${scan.enabled} 個資料夾`, `Watching · ${scan.enabled} folder${scan.enabled > 1 ? 's' : ''}`)
      : L('未監看資料夾', 'No watched folders');
  fill(rail, 
    brand,
    Studio.rail(),
    h('div', { class: 'rail-group' }, h('div', { class: 'micro rail-title', text: L('工作空間', 'WORKSPACE') }),
      navButton(L('工作牆', 'Work wall'), scope === 'classified' ? c.classified : c.classified + c.unclassified, onWall && isWall(), setState(scope), false, 'wall', 'classified'),
      navButton(L('收件匣', 'Inbox'), c.unclassified, onWall && S.stateFilter === 'unclassified', setState('unclassified'), true, 'tray', 'unclassified'),
      navButton(L('已忽略', 'Ignored'), c.ignored, onWall && S.stateFilter === 'ignored', setState('ignored'), false, 'hidden', 'ignored'),
      navButton(Recovery.notesTitle(),null,false,()=>guard(Recovery.notes),false,'edit'),
      Recovery.rail(),
      c.trash ? navButton(L('最近刪除', 'Recently deleted'), c.trash, S.route === 'trash', () => go('trash'), false, 'bin') : null),
    (o.recent || []).length ? recentGroup(o) : null,
    (o.views || []).length ? h('div', { class: 'rail-group rail-views' }, h('div', { class: 'micro rail-title', text: L('常用篩選', 'SAVED VIEWS') }),
      o.views.map((v) => h('div', { class: 'view-row' },
        h('button', { class: 'nav' + (onWall && viewIsActive(v) ? ' nav-active' : ''), type: 'button', title: viewSummary(v), onclick: () => openView(v) },
          h('span', { class: 'nav-mark' }), h('span', { class: 'nav-icon' }, icon('pin', 14)), h('span', { class: 'nav-label', text: v.name })),
        h('button', { class: 'view-x', type: 'button', title: L('刪除這個常用篩選', 'Delete this saved view'), 'aria-label': L('刪除', 'Delete'), onclick: () => deleteView(v) }, icon('close', 10))))) : null,
    h('div', { class: 'rail-group rail-scroll' },
      h('div', { class: 'rail-title-row' }, h('div', { class: 'micro rail-title', text: L('內容分類', 'CATEGORIES') }),
        h('button', { class: 'rail-link' + (S.route === 'vocab' ? ' rail-link-on' : ''), type: 'button', onclick: () => go('vocab') }, L('管理', 'Manage'))),
      categories.length ? categories : h('div', { class: 'rail-empty', text: L('儲存卡片時填入分類，就會出現在這裡。', 'Categories you add to cards appear here.') })),
    h('div', { class: 'rail-foot' },
      h('div', { class: 'rail-status', title: status }, h('span', { class: 'dot' + (scan.enabled || ix.running ? ' dot-on' : '') }), h('span', { text: status })),
      h('div', { class: 'rail-meta-row' },
        h('div', { class: 'micro', text: 'LOCAL / OFFLINE' }),
        h('button', { class: 'rail-link rail-support-btn', type: 'button', onclick: openSupportDialog },
          L('支持作者', 'Support'))),
      h('div', { class: 'rail-buttons' },
        railButton('import', 'spark', L('AI 匯入', 'AI import')),
        railButton('watch', 'watch', L('監看來源', 'Watched')),
        railButton('settings', 'gear', L('設定', 'Settings')))));
  railSelect();
}
