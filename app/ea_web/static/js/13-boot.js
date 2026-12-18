/* Engineering Archive — Keyboard and window events, and starting up. Loaded last.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// ---------------------------------------------------------------- global events
document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  const key = e.key.toLowerCase();
  if (S.offline) {
    if ((e.ctrlKey || e.metaKey) && key === 's') e.preventDefault();
    return;
  }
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
    if (e.repeat) return;   // One physical press must not close the layer beneath.
    if ($('layer').children.length) closeLayer();
    else if (['editor', 'watch', 'settings', 'vocab', 'import'].includes(S.route)) go('wall');
    else if (S.detailId || S.detailPending) closeDetail();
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
  if (!current) next = (S.detailId && grid.querySelector(`.card[data-id="${CSS.escape(S.detailId)}"]`)) || Windowed.firstVisible() || cards[0];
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
  Windowed.reveal(next);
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
  if (recoverableText().length || (S.offline && document.querySelector('#lab-desk .dk-text')?.value)) { e.preventDefault(); e.returnValue = ''; }
});

// Manual recovery remains available even if the service cannot be restarted.
function recoverableText() {
  const fields = [];
  const keep = (name, value) => { if (value) fields.push([name, value]); };
  if (S.route === 'editor' && S.draft) {
    const d = S.draft;
    if (draftKey() !== S.draftInitial) {
      keep(L('筆記', 'Notes'), d.notes);
      keep(L('標題', 'Title'), d.title);
      keep(L('摘要', 'Summary'), d.summary);
      // Never duplicate attachment contents or absolute file paths.
      keep(L('分類、標籤與附件名稱', 'Categories, tags and file names'), JSON.stringify({
        content_date:d.content_date, categories:d.categories, tags:d.tags, attachments:d.attachments.map(a => a.name),
        pendingCategory:d.pendingCategory, pendingTag:d.pendingTag, pendingGroup:d.pendingGroup
      }, null, 2));
    }
    keep(L('編輯器中貼上的文字', 'Pasted editor text'), S.editorAiPaste);
  }
  if (S.route === 'import') {
    keep(L('匯入區的原文', 'Pasted import text'), S.impPaste);
    if (S.imp && Object.keys(S.imp.edits).length) keep(L('預覽中修改的欄位', 'Edited preview fields'), JSON.stringify(S.imp.edits, null, 2));
  }
  return fields;
}
// A stream carries change notices. An explicit page lifetime runs independently.
// Interrupted writes are never automatically repeated.
const Connection = (() => {
  const newID = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
    n => n.toString(16).padStart(2,'0')).join('');
  let client = newID(), current = null, leaving = false, testing = false;
  let timer = 0, reconnect = 0, errors = 0, changed = false, live = false;
  const url = path => path + '?client=' + client;
  function dismiss() {
    $('ea-connection')?.remove();
    S.offline = false;
  }
  function notify(switched = false) {
    if (leaving || ($('ea-connection') && !switched)) return;
    if (switched && changed) return;
    changed ||= switched;
    S.offline = true;
    $('ea-connection')?.remove();
    const title = changed ? L('另一個視窗已切換資料庫','The archive changed in another window') :
      L('連線暫停，正在重連…','Connection interrupted. Reconnecting…');
    const help = changed ? L('請先複製要保留的文字，再重新整理以進入目前的資料庫。','Copy any pending text before reloading the current archive.') :
      L('畫面會保留。若已關閉主程式，請用 Launch_Windows.cmd 重開。重開後可從同一個資料庫取回已暫存的草稿。','Your work stays on screen. If the service stopped, run Launch_Windows.cmd and look for saved drafts in this archive.');
    const retry = h('button', {class:'btn', type:'button', onclick:() => changed ? location.reload() : check()},
      changed ? L('重新整理','Reload') : L('立即重試','Retry'));
    const fields = h('div', {class:'ea-rescue'});
    const detail = h('details', {},h('summary', {text:L('保留文字與說明','Keep text and get help')}),
      h('p', {text:help}), fields);
    function showFields() {
      const items = recoverableText();
      const note = document.querySelector('#lab-desk .dk-text')?.value;
      if (note) items.push([L('對照筆記','Comparison notes'),note]);
      if (!items.length) { fill(fields); return; }
      const pick = h('select', {class:'select', 'aria-label':L('選擇要保留的欄位','Choose a field')},
        items.map(([label],i)=>h('option',{value:String(i),text:label})));
      const value = h('textarea', {id:'lab-recovery',class:'input',rows:6,readonly:true,spellcheck:'false'});
      const show = () => {
        const [label,text] = items[pick.selectedIndex];
        value.setAttribute('aria-label',label); value.value = text;
      };
      pick.addEventListener('change',show); show();
      fill(fields,h('div', {class:'ea-line'},pick,h('button',{class:'btn', type:'button',
        onclick:()=>{value.focus();value.select();}}, L('選取全文','Select all'))),value);
    }
    detail.addEventListener('toggle',()=>{ if (detail.open) showFields(); });
    const box = h('section',{id:'ea-connection',class:'ea-notice',popover:'manual'},
      h('div',{class:'ea-line'},h('strong',{role:'status',text:title}),retry),detail);
    document.body.append(box);
    try { box.showPopover?.(); } catch (_) { box.removeAttribute('popover'); }
  }
  function healthy(p) {
    if (leaving || changed || S.activating) return false;
    if (S.overview?.generation && p.generation !== S.overview.generation) {
      notify(true);
      return false;
    }
    clearTimeout(timer); errors = 0;
    if (S.offline) {
      dismiss();
      toast(L('已重新連線。若剛才曾送出操作，請先查看結果。','Reconnected. Check the result of any interrupted action.'));
      window.dispatchEvent(new Event('ea-reconnected'));
      if (live) setTimeout(pulse,0);
    }
    return true;
  }
  async function check() {
    if (leaving || testing || changed) return;
    testing = true;
    clearTimeout(timer);
    const id = client, archive=S.overview?.generation;
    try {
      const result = await fetch(url('/api/health'),{cache:'no-store',signal:AbortSignal.timeout(4000)});
      if (!result.ok) throw Error();
      const info = await result.json();
      if (info.ok !== true) throw Error();
      if (id === client && archive===S.overview?.generation && healthy(info) && (!current || current.readyState === EventSource.CLOSED)) {
        clearTimeout(reconnect);
        reconnect = setTimeout(stream,2000);
      }
    } catch (_) {
      if (id !== client || leaving) return;
      errors++;
      if (errors >= 2) notify();
      // A just-restored window should recover promptly, even if its first
      // probe arrives before the loopback service can answer.
      const ceiling = document.hidden ? 15000 : 3000;
      timer = setTimeout(check, Math.min(ceiling, errors === 1 ? 900 : 600 * 2 ** Math.min(5,errors-1)));
    } finally { testing = false; }
  }
  function stream() {
    if (leaving || changed || current && current.readyState !== EventSource.CLOSED) return;
    const events = current = new EventSource(url('/api/events'));
    events.addEventListener('open', () => { if (S.offline || errors) check(); });
    events.addEventListener('rev', e => { if (live && !leaving && Number(e.data) !== S.rev) pulse(); });
    events.addEventListener('error', () => { if (current === events) check(); });
  }
  function wake() {
    if (!leaving && !document.hidden) { check(); if (live && !S.offline) pulse(); }
  }
  function start() {
    stream();
    window.addEventListener('pagehide', () => {
      leaving = true;
      current?.close(); current = null;
      clearTimeout(timer); clearTimeout(reconnect);
      const data = new Blob([JSON.stringify({client})], {type:'application/json'});
      navigator.sendBeacon('/api/window/leave', data);
    });
    window.addEventListener('pageshow', e => {
      if (e.persisted) { client = newID(); leaving = false; stream(); wake(); }
    });
    document.addEventListener('visibilitychange', wake);
    document.addEventListener('resume', wake);
    window.addEventListener('online', wake);
    window.addEventListener('focus', wake);
  }
  return {check,start,healthy,url,ready:()=>{live=true;}};
})();

async function pulse() {
  if (S.offline || S.activating) return;
  const archive=S.overview?.generation;
  try {
    const p = await api(Connection.url('/api/pulse'), undefined, AbortSignal.timeout(16000));
    if (archive!==S.overview?.generation || !Connection.healthy(p)) return;
    if (!S.overview || !S.overview.archive || !p.archive) return;
    const was = JSON.stringify([S.overview.counts, S.overview.scan]);
    p.scan = { ...p.scan, indexing: p.indexing };
    S.overview.counts = p.counts; S.overview.scan = { ...p.scan, indexing: p.indexing };
    if (p.data_rev !== S.rev || S.stale) {
      // A background scan can finish during the first page turn. The active
      // scene owns the visible cards until it lands or the user interrupts it.
      if (S.route === 'wall' && !$('layer').children.length && !S.selected.size && !Space.active() && !Desk.active()) { S.stale = false; await refresh(); }
      else { S.stale = true; S.rev = p.data_rev; renderRail(); }
    } else if (was !== JSON.stringify([p.counts, p.scan])) {
      renderRail();
      if (S.route === 'watch' && !$('layer').children.length) { S.watch = await api('/api/watch'); renderWatch(); }
    }
    if (p.intake && !$('layer').children.length) intakeDialog(await api('/api/intake/take', {}));
    if (p.indexing && p.indexing.running) setTimeout(pulse, 2000);       // follow reading progress closely
  } catch (_) { Connection.check(); }
}

(async function boot() {
  const loading = $('lab-loading');
  Connection.start();
  for (;;) {
    try { await refresh(); break; }
    catch (e) {
      if (e.code !== 'offline') {
        loading.remove();
        document.body.append(h('p', {class:'fatal',text:e.message || String(e)},
          h('button',{class:'btn',type:'button',onclick:()=>location.reload()},L('重試','Retry'))));
        return;
      }
      await new Promise(ok=>setTimeout(ok,2200));
    }
  }
  Connection.ready();
  setupDrop(); setupCoverPaste();
  // Let the first real frame replace the launch mark. Never delay interaction,
  // including on slow graphics drivers or when a script can't be loaded.
  const firstFrame = Studio.ready();
  const reveal = () => {
    if (!loading.isConnected || loading.classList.contains('lab-revealed')) return;
    if (!Studio.enabled()) { loading.remove(); return; }
    loading.classList.add('lab-revealed');
    setTimeout(() => loading.remove(), 190);
  };
  Promise.resolve(firstFrame).then(reveal, reveal);
  setTimeout(reveal, 900);
  pulse();                                        // picks up files dropped on the shortcut that started us
  setInterval(pulse, 15000);
})();
