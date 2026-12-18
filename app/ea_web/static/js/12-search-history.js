/* Search navigation shares the existing wall and its real filters. Only a
   query, its conditions and a return position are retained, never card data. */
'use strict';
const SearchHistory = (() => {
  const endpoint = '/api/lab/search-history';
  const limits = [30, 50, 100, 200, 500];
  let entries = [], index = -1, limit = 100, retain = false;
  let archive = null, store = null, shown = null, restoring = null;
  let draft = null, timer = 0, composing = null;
  let sessionOnly = new WeakSet();
  const current = () => entries[index];
  const snapshot = () => ({ entries, index, limit, retain, pending: !!draft, savedCount: store?.savedCount || 0 });
  const sync = () => { if ($('search')) SearchTools.sync(); };

  function filters(f) {
    return {
      categories: [...f.categories], uncategorized: !!f.uncategorized,
      tags: f.tags.map(t => ({ name: t.name, group: t.group })),
      kinds: [...f.kinds], folders: [...f.folders],
      date_from: f.date_from, date_to: f.date_to, sort: f.sort,
    };
  }
  function point(home = false) {
    return { query: S.query, filters: filters(S.filters), state: S.stateFilter, at: Date.now(),
      scroll: 0, detail: S.detailId || '', count: -1, ...(home ? { home } : {}) };
  }
  const same = (a, b) => a && b && a.query.trim() === b.query.trim() &&
    a.state === b.state && JSON.stringify(a.filters) === JSON.stringify(b.filters);

  // A launch page is a temporary stop. It does not consume a saved slot.
  function trim() {
    if (entries.length <= limit) return;
    let kept = 0;
    for (let n = entries.length - 1; n >= 0; n--) {
      if (entries[n].home || ++kept <= limit) continue;
      // If a limit change evicts the active step, keep it as the current
      // screen only. The saved record always contains the newest steps.
      if (index <= n) {
        current().home = true;
        entries = [current(), ...entries.slice(n + 1).filter(e => !e.home)];
        index = 0;
      } else {
        entries = entries.slice(n + 1);
        index -= n + 1;
      }
      break;
    }
  }

  // Serialize writes. Never replace a different window's revision with ours.
  // The archive token also keeps a delayed response out of a new archive.
  function failed(channel, error) {
    if (channel !== store) return;
    const conflict = error?.code === 'history_conflict';
    if (conflict || !channel.ready) channel.blocked = true;
    if (channel.warned || S.offline) return;
    channel.warned = true;
    toast(conflict
      ? L('另一個視窗已更新搜尋歷程。這次變更未儲存，請重新整理後再試。',
        'Another window changed search history. Your changes were not saved. Reload and try again.')
      : L('無法更新本機搜尋歷程。已存的紀錄可能仍然保留，仍可在此視窗搜尋與回溯。',
        'Could not update saved history. Prior entries may remain. Search and navigation still work in this window.'), 'error');
  }
  function payload(channel) {
    // Respect the server's 2 MiB request limit. Work backwards and reuse
    // encoded rows so scrolling one result never re-encodes 500 searches.
    const cache = new Map(), parts = [], max = 2 * 1024 * 1024;
    let bytes = 256, limited = false;
    for (let n = entries.length - 1; retain && n >= 0; n--) {
      const e = entries[n];
      if (e.home || sessionOnly.has(e)) continue;
      if (e.query.length > 8192 && [...e.query].length > 8192) { limited = true; continue; }
      let row = channel.cache?.get(e);
      if (!row || row.query !== e.query || row.filters !== e.filters || row.count !== e.count ||
          row.scroll !== e.scroll || row.detail !== e.detail) {
        const text = JSON.stringify(e);
        row = { ...e, text, size: new TextEncoder().encode(text).length + 1 };
      }
      if (bytes + row.size > max) { limited = true; break; }
      cache.set(e, row);
      parts.push(row.text);
      bytes += row.size;
    }
    channel.cache = cache;
    const count = parts.length;
    const past = entries.slice(0, index + 1).filter(e => cache.has(e)).length;
    const meta = JSON.stringify({ index: (past || count) - 1, limit, retain, revision: channel.revision });
    const body = meta.slice(0, -1) + ',"entries":[' + parts.reverse().join(',') + ']}';
    return { body, limited, count, keepalive: bytes < 60000 };
  }
  function write(channel) {
    if (!channel || store !== channel || !channel.ready || channel.blocked || !channel.dirty) return;
    if (channel.sending) return channel.sending;
    channel.sending = (async () => {
      while (channel === store && channel.dirty) {
        channel.dirty = false;
        try {
          const { body, limited, count, keepalive } = payload(channel);
          // Small outstanding writes can finish after this tab is closed.
          const reply = await fetch(endpoint, { method: 'POST', headers: { ...archiveHeaders(channel.generation), 'Content-Type': 'application/json' },
            body, keepalive });
          const data = await reply.json();
          if (!reply.ok || data.error || data.revision == null) throw data.error || new Error();
          channel.revision = data.revision;
          channel.savedCount = count;
          if (limited && !channel.limited && store === channel) {
            toast(L('搜尋歷程超過儲存大小上限。本次仍可完整回溯，重新開啟後會保留其中 ' + count + ' 筆。',
              'Search history exceeds local storage limits. All steps are available now. ' + count + ' will remain after reopening.'));
          }
          channel.limited = limited;
          channel.warned = false;
        } catch (e) {
          failed(channel, e);
          // Retry a transient failure on the next save or when leaving,
          // but never retry with a revision another window has changed.
          channel.dirty = !channel.blocked;
          break;
        }
      }
    })().finally(() => { channel.sending = null; });
    return channel.sending;
  }
  function save(delay = 65, force = false) {
    const channel = store;
    if (!channel || channel.blocked || (!retain && !force)) return;
    channel.dirty = true;
    clearTimeout(channel.timer);
    if (!delay) return write(channel);
    channel.timer = setTimeout(() => write(channel), delay);
  }
  async function start(o) {
    const key = JSON.stringify([!!o.lab_history, o.generation, o.archive?.path, o.archive?.name]);
    if (archive === key) return;
    archive = key;
    if (store) clearTimeout(store.timer);
    composing = shown = restoring = store = null;
    sessionOnly = new WeakSet();
    endInput();
    entries = [point(true)]; index = 0; limit = 100;
    retain = !!(o.lab_history && o.archive);
    if (!retain) return;
    const channel = store = { ready: false, dirty: false, generation:o.generation };
    try {
      const data = await requestData(endpoint);
      if (channel !== store) return;
      if (!Array.isArray(data.entries) || data.revision == null) throw new Error();
      channel.revision = data.revision;
      channel.savedCount = data.entries.length;
      if (!channel.configured) {
        if (limits.includes(data.limit)) limit = data.limit;
        retain = data.retain !== false;
        if (!retain) channel.dirty = false;
      }
      if (retain && !channel.cleared && data.entries.length) {
        const rows = data.entries.map(e => ({ ...e, filters: filters(e.filters) }));
        const at = Math.max(0, Math.min(rows.length - 1, data.index));
        const past = rows.slice(0, at + 1);
        // A prior reset may already be the empty stop. Avoid an extra click.
        if (same(past.at(-1), entries[0]) && entries[0].home) past.pop();
        const future = entries.length === 1 ? rows.slice(at + 1) : [];
        entries = [...past, ...entries, ...future];
        index += past.length;
        trim();
      }
      channel.ready = true;
      sync();
      if (channel.dirty) write(channel);
    } catch (e) { failed(channel, e); }
  }
  function canChangeSettings() {
    if (!store?.blocked) return true;
    toast(L('未變更已存的歷程與設定。請重新整理後再試。', 'Saved history and settings are unchanged. Reload and try again.'), 'error');
    return false;
  }
  function configure(options) {
    if (!canChangeSettings()) return;
    if (limits.includes(options.limit)) limit = options.limit;
    if (store && typeof options.retain === 'boolean') {
      // Re-enabling retention only affects future steps. Earlier ones can
      // still be visited in this window, even after a new write or resize.
      if (!retain && options.retain) sessionOnly = new WeakSet(entries);
      retain = options.retain;
    }
    if (store) store.configured = true;
    trim(); sync();
    return save(0, true);
  }
  function clearHistory() {
    if (!canChangeSettings()) return;
    if (store) store.cleared = true;
    const entry = { ...(current() || point()), home: true };
    if (shown === current()) shown = entry;
    entries = [entry]; index = 0;
    sync();
    return save(0, true);
  }

  // Scroll and inspector changes refine the current return position only.
  function remember() {
    const entry = current(), box = $('wall-scroll');
    if (!box || !entry || entry !== shown || restoring || S.route !== 'wall') return;
    const detail = S.detailId || '', scroll = Math.max(0, box.scrollTop);
    if (entry.scroll === scroll && entry.detail === detail) return;
    entry.scroll = scroll; entry.detail = detail;
    if (!entry.home) save(320);
  }
  function record(editing = false) {
    const next = point();
    if (same(current(), next)) return false;
    remember();
    restoring = null;
    if (editing && draft === current() && next.query.trim()) entries[index] = next;
    else {
      entries.splice(index + 1, entries.length, next);
      index++;
      trim();
    }
    save(editing ? SEARCH_PAUSE + 65 : 65);
    return true;
  }
  function beforeLoad(user) {
    if (!current()) return;
    if (user) {
      endInput();
      record();
      syncInput();
    }
  }
  function loaded() {
    const entry = current();
    if (!entry) return;
    shown = entry;
    if (entry.count !== S.cards.length) {
      entry.count = S.cards.length;
      if (!entry.home) save();
    }
    sync();
  }

  // Publish a single editable stop as soon as text appears. Backend reads
  // still wait for SEARCH_PAUSE. Clearing or filtering immediately after a
  // keystroke therefore has the right previous state, without stale timers.
  function endInput() {
    clearTimeout(timer); timer = 0;
    // Typing over a selection can end on the same text the user started
    // with. Do not leave a duplicate step behind when the burst settles.
    if (draft && draft === current() && same(draft, entries[index - 1])) {
      entries.splice(index, 1); index--;
      save();
    }
    draft = null;
    S.searchSeq++;
    $('search')?.closest('.search')?.classList.remove('searching');
  }
  function syncInput() {
    const input = $('search');
    if (input && input !== composing && input.value !== S.query) input.value = S.query;
    sync();
  }
  function run(confirm = false) {
    if ((!draft && !confirm) || composing) return;
    const box = $('search')?.closest('.search');
    guard(async () => {
      const read = loadCards(true, false), mine = S.searchSeq;
      const busy = setTimeout(() => {
        if (mine === S.searchSeq) box?.classList.add('searching');
      }, 150);
      try {
        if (await read && mine === S.searchSeq && S.route === 'wall') renderAll();
      } finally {
        clearTimeout(busy);
        if (mine === S.searchSeq) box?.classList.remove('searching');
      }
    });
  }
  function bind(input) {
    composing = null;
    const update = (confirm = false) => {
      if (input !== $('search') || composing === input) return;
      clearTimeout(timer);
      const value = input.value, changed = value.trim() !== S.query.trim();
      S.query = value;
      if (changed) {
        stopPendingDetail();
        // Invalidate any older read, including cooperative decoding between
        // fetch and publication. The previous wall stays visible until ready.
        S.loadSeq++; S.searchSeq++; wallRequest?.abort();
        input.closest('.search')?.classList.remove('searching');
        record(true);
        draft = current();
      } else if (current()) current().query = value;
      sync();
      if (confirm || !value.trim()) run(confirm);
      else if (draft) timer = setTimeout(run, SEARCH_PAUSE);
    };
    input.addEventListener('compositionstart', () => {
      composing = input; clearTimeout(timer);
    });
    input.addEventListener('compositionend', () => {
      if (composing !== input) return;
      composing = null; update();
    });
    input.addEventListener('input', e => { if (!e.isComposing) update(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !composing) {
        e.preventDefault(); update(true);
      }
    });
    input.clearText = () => {
      if (input !== $('search')) return;
      composing = null;
      input.value = ''; update();
      input.focus({ preventScroll: true });
    };
  }

  function reset() {
    if (S.route !== 'wall') return;
    composing = null;
    endInput();
    S.query = '';
    S.filters = { ...EMPTY_FILTERS(), sort: S.filters.sort };
    const changed = record();
    syncInput();
    $('search')?.focus({ preventScroll: true });
    if (!changed) return;
    current().detail = '';
    return restore(current());
  }
  function jump(next) {
    if (S.route !== 'wall' || !Number.isInteger(next) || !entries[next] || index === next) return;
    remember();
    composing = null;
    endInput();
    index = next;
    return restore(current());
  }
  function restore(entry) {
    const token = restoring = {};
    const y = entry.scroll, id = entry.detail;
    S.query = entry.query; S.filters = filters(entry.filters); S.stateFilter = entry.state;
    // Tags/categories removed from the vocabulary since the previous session
    // cannot be replayed. Skip them as saved views do, without a new stop.
    pruneFilters();
    entry.filters = filters(S.filters);
    S.selected.clear();
    syncInput();
    save();
    stopPendingDetail();
    Folio.settle();
    if (S.detailId !== id) {
      S.detailId = S.detail = null;
      renderDetail();
    }
    return guard(async () => {
      const read = loadCards(true);
      const seq = ++S.detailSeq;
      const request = id && !S.detail ? requestData('/api/card?id=' + encodeURIComponent(id))
        .then(r => r.card, () => null) : null;
      S.detailPending = !!request;
      try {
        if (!await read || token !== restoring || S.route !== 'wall') return;
        renderAll();
        Windowed.restoreScroll(y);
        if (request) {
          const card = await request;
          if (seq !== S.detailSeq || token !== restoring || S.route !== 'wall') return;
          S.detailPending = false;
          S.detail = card;
          S.detailId = card ? id : null;
          renderDetail(); markRecent();
          Windowed.remeasure();
          Windowed.restoreScroll(y);
          document.querySelectorAll('#grid .card').forEach(n => n.classList.toggle('card-active', n.dataset.id === S.detailId));
        }
      } finally {
        if (seq === S.detailSeq) S.detailPending = false;
        if (token === restoring) { restoring = null; remember(); }
      }
    });
  }
  const flush = () => { remember(); write(store); };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  return { snapshot, reset, jump, configure, clearHistory, start, bind, syncInput, beforeLoad, loaded, remember };
})();
