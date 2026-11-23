/* Engineering Archive — Keyboard and window events, and starting up. Loaded last.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// ---------------------------------------------------------------- global events
document.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && (key === 'k' || key === 'f')) {
    if (!S.overview || !S.overview.archive || $('layer').querySelector('.scrim')) return;
    e.preventDefault();
    (async () => { if (S.route !== 'wall') await go('wall'); const s = $('search'); if (s && S.route === 'wall') { s.focus(); s.select(); } })();
  } else if ((e.ctrlKey || e.metaKey) && key === 'n' && S.overview && S.overview.archive && !$('layer').querySelector('.scrim')) {
    e.preventDefault(); openEditor(null);
  } else if ((e.ctrlKey || e.metaKey) && key === 's' && S.route === 'editor' && S.draft && !$('layer').querySelector('.scrim')) {
    e.preventDefault(); saveDraft(false);
  } else if (e.key.startsWith('Arrow') && moveAmongCards(e)) {
    e.preventDefault();
  } else if (e.key === 'Escape') {
    if ($('layer').children.length) closeLayer();
    else if (['editor', 'watch', 'settings', 'vocab', 'import'].includes(S.route)) go('wall');
    else if (S.detailId) closeDetail();
    else if (S.selected.size && S.route === 'wall') clearSelection();
  }
});
// Arrow keys move between cards by where they are on screen (works in every view); Enter opens the one in
// focus. While the detail panel is open it follows the focus, a moment after the key stops.
// From the search box, ArrowDown goes to the first card. Returns true when it moved.
let followTimer = 0;
function moveAmongCards(e) {
  if (S.route !== 'wall' || $('layer').children.length || e.altKey || e.ctrlKey || e.metaKey) return false;
  const grid = $('grid'); if (!grid) return false;
  const cards = [...grid.querySelectorAll(':scope > .card')]; if (!cards.length) return false;
  const here = document.activeElement;
  const typing = here && (here.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(here.tagName));
  let current = here && here.closest ? here.closest('#grid .card') : null;
  if (typing) {
    if (here.id !== 'search' || e.key !== 'ArrowDown') return false;
    current = null;
  }
  let next;
  if (!current) next = (S.detailId && grid.querySelector(`.card[data-id="${CSS.escape(S.detailId)}"]`)) || cards[0];
  else {
    const a = current.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    if (!dir) return false;
    let best = null, bestScore = Infinity;
    for (const n of cards) {
      if (n === current) continue;
      const b = n.getBoundingClientRect(), dx = b.left + b.width / 2 - ax, dy = b.top + b.height / 2 - ay;
      const along = dx * dir[0] + dy * dir[1];
      if (along <= 4) continue;                                  // not in that direction
      const across = Math.abs(dx * dir[1]) + Math.abs(dy * dir[0]);
      const score = along + across * 3;                          // prefer the same row or column
      if (score < bestScore) { bestScore = score; best = n; }
    }
    next = best;
  }
  if (!next) return true;                                        // at an edge: stay, but the key is used
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (S.detailId && next.dataset.id !== S.detailId) {
    clearTimeout(followTimer);
    followTimer = setTimeout(() => { if (document.activeElement === next) showCard(next.dataset.id); }, 180);
  }
  return true;
}
// Anything dropped that is not a file (text, a link) must not make the window navigate away.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());
window.addEventListener('beforeunload', (e) => {
  if (!S.offline && S.route === 'editor' && S.draft && draftKey() !== S.draftInitial) { e.preventDefault(); e.returnValue = ''; }
});

// One held-open connection: the program learns when this window closes, and this window learns when the program stops.
function showOffline() {
  if (S.offline) return;
  S.offline = true;
  const box = h('div', { class: 'offline', role: 'alert' },
    h('div', { class: 'micro', text: 'OFFLINE' }),
    h('h2', { text: L('程式已結束', 'The program has stopped') }),
    h('p', { text: L('這個視窗已經和本機程式斷開。要繼續使用，請重新執行 Launch_Windows.cmd。這個視窗可以直接關閉。', 'This window is no longer connected to the local program. Run Launch_Windows.cmd again to continue. You can close this window.') }));
  fill($('layer'), h('div', { class: 'scrim' }, box));
  setTimeout(() => window.close(), 1500);   // works for the app window; a normal browser tab keeps the notice
}
function connectEvents() {
  let failures = 0;
  const events = new EventSource('/api/events');
  events.addEventListener('open', () => { failures = 0; });
  events.addEventListener('rev', (e) => { if (Number(e.data) !== S.rev) pulse(); });
  events.addEventListener('error', async () => {
    try { await fetch('/api/pulse', { cache: 'no-store' }); failures = 0; } catch (_) {
      failures += 1;
      if (failures >= 2) { events.close(); showOffline(); }
    }
  });
}

async function pulse() {
  if (S.offline) return;
  try {
    const p = await api('/api/pulse');
    if (!S.overview || !S.overview.archive || !p.archive) return;
    const was = JSON.stringify([S.overview.counts, S.overview.scan]);
    p.scan = { ...p.scan, indexing: p.indexing };
    S.overview.counts = p.counts; S.overview.scan = { ...p.scan, indexing: p.indexing };
    if (p.data_rev !== S.rev || S.stale) {
      // Never rebuild under an open dialog or an active selection; catch up as soon as both are gone.
      if (S.route === 'wall' && !$('layer').children.length && !S.selected.size) { S.stale = false; await refresh(); }
      else { S.stale = true; S.rev = p.data_rev; renderRail(); }
    } else if (was !== JSON.stringify([p.counts, p.scan])) {
      renderRail();
      if (S.route === 'watch' && !$('layer').children.length) { S.watch = await api('/api/watch'); renderWatch(); }
    }
    if (p.intake && !$('layer').children.length) intakeDialog(await api('/api/intake/take', {}));
    if (p.indexing && p.indexing.running) setTimeout(pulse, 2000);       // follow reading progress closely
  } catch (_) { /* the next tick retries */ }
}

(async function boot() {
  try { await refresh(); } catch (e) { document.body.append(h('p', { class: 'fatal', text: e.message || String(e) })); return; }
  connectEvents();
  setupDrop(); setupCoverPaste();
  pulse();                                        // picks up files dropped on the shortcut that started us
  setInterval(pulse, 15000);
})();
