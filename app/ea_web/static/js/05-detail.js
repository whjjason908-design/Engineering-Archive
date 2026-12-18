/* Engineering Archive — The detail panel, splitting a card, finding text in one file, the card editor.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// ---------------------------------------------------------------- detail
// Navigation supersedes a detail read still in flight. An already open
// detail stays available for side-by-side reference as before.
function stopPendingDetail(){
  clearTimeout(followTimer);
  if(!S.detailPending)return;
  S.detailSeq++;
  S.detailPending=false;
  Bridge.cancel();
}
async function showCard(id) {
  const seq = ++S.detailSeq;
  const trip=Space.leave('record',id);
  S.detailPending = true;
  await guard(async () => {
    // A later click, Escape or navigation wins even if reads finish out of order.
    let card;
    try { ({ card } = await api('/api/card?id=' + encodeURIComponent(id))); }
    catch (e) { Bridge.cancel(trip); if (seq === S.detailSeq) throw e; return; }
    finally { if (seq === S.detailSeq) S.detailPending = false; }
    if (seq !== S.detailSeq || S.route !== 'wall') { Bridge.cancel(trip);return; }
    S.detail = card; S.detailId = id;
    SearchHistory.remember();
    if(typeof ReadingPlace!=='undefined')ReadingPlace.note(id);
    document.querySelectorAll('.card-active').forEach((n) => n.classList.remove('card-active'));
    const node = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`); if (node) node.classList.add('card-active');
    const flight=Bridge.live(trip);
    detailIn(renderDetail,flight&&trip.source||node?.getBoundingClientRect(),flight?76:0);
    if(flight)Bridge.show(trip,$('detail'));
    markRecent();
  });
}
// "Recently opened" in the rail lists cards whose file was actually opened (Open original / saved copy),
// not every card that was clicked to check whether it is the right one. The server records it while
// opening the file and answers with the new list (kept by the archive, so it survives a restart).
function applyRecent(recent) {
  if (!S.overview || !Array.isArray(recent)) return;
  const same = JSON.stringify(S.overview.recent || []) === JSON.stringify(recent);
  S.overview.recent = recent;
  if (!same) renderRail(); else markRecent();
}
function markRecent() {
  document.querySelectorAll('.nav-recent').forEach((b) => b.classList.toggle('nav-active', b.dataset.card === S.detailId));
}
function closeDetail() {
  Bridge.cancel();
  S.detailSeq++; S.detailPending = false;
  clearTimeout(followTimer);
  const closedId=S.detailId;
  S.detailId = null; S.detail = null; if (typeof Inspector !== 'undefined') Inspector.reset(); markRecent();
  SearchHistory.remember();
  document.querySelectorAll('.card-active').forEach((n) => n.classList.remove('card-active'));
  // The stage owns the visible cards. Expanding its bounds must not play a
  // second card-wall transition, or route focus back to a hidden result.
  if (Space.active()) {
    Folio.settle();
    renderDetail();
    Space.detailClosed();
    return;
  }
  detailOut(() => { if (!S.detailId){renderDetail();if(typeof Ink!=='undefined')Ink.back(closedId)} });
}
function menuButton(label, items) {
  const btn = h('button', { class: 'btn', type: 'button', 'data-pop': 'menu', onclick: () => popover(btn, h('div', { class: 'menu' }, items.filter(Boolean).map((it) => h('button', {
    class: 'menu-item' + (it.danger ? ' menu-danger' : ''), type: 'button', onclick: () => { closeLayer(); it.run(); } }, it.label)))) }, label, icon('down', 12));
  return btn;
}
async function setState(state, text) {
  const c = S.detail;
  await guard(async () => { await api('/api/card/state', { id: c.id, revision: c.revision, state }); toast(text); await refresh(); });
}
// Programs the user chose to always run without asking (1.9.3): kept per path, in this browser profile only.
const TRUST_KEY = 'ea.trustedPrograms';
const PROGRAM = /\.(exe|com|bat|cmd|ps1|vbs|vbe|js|jse|wsf|wsh|scr|msi|msp|hta|lnk|url|desktop|sh|py|pyw|jar|reg|pif|cpl|msc|appref-ms|appx|msix|scf|website|psm1|wsc|msixbundle|appxbundle|application|gadget|inf|sct)$/i;
function trustedPrograms() { try { return JSON.parse(localStorage.getItem(TRUST_KEY) || '[]'); } catch (_) { return []; } }
function trustProgram(path) {
  try { const all = trustedPrograms().filter((p) => p !== path); all.push(path); localStorage.setItem(TRUST_KEY, JSON.stringify(all.slice(-200))); } catch (_) { /* only a convenience */ }
}
// A menu can refer to a different card from the open inspector. Carry its
// identity through every dialog, including a second request after consent.
async function openAttachment(att, folder, {card = S.detail, confirmedHash, copySha, run, batch, ask=false} = {}) {
  if (!att || !card) return;
  const program = !att.folder && PROGRAM.test(att.name);
  if (batch && (att.folder || program || folder || copySha || run)) return {ok:false, message:L('請個別開啟。','Open separately.')};
  if (!folder && !copySha && !ask && !run && program && trustedPrograms().includes(att.path)) run = true;
  try {
    const eligible = !folder && !att.folder && !copySha && !program && !run && (!batch || batch.last());
    const windowKey = eligible && typeof AppWindow !== 'undefined' ? AppWindow.key() : undefined;
    const result = await api('/api/attachment/open', { card: card.id, revision: card.revision, att: att.id, folder,
      confirmed_hash: confirmedHash, copy_sha: copySha, run: !!run, batch:batch ? true : undefined, window_key:windowKey });
    if (!folder) applyRecent(result.recent);
    if (windowKey && result.minimize_requested === false) AppWindow.failed();
    if (!batch) toast(folder ? (result.path === att.path
      ? L('已開啟所在資料夾並選取項目。', 'Opened the folder with the item selected.')
      : L('已開啟所在資料夾。', 'Opened the containing folder.'))
      : att.folder ? L('已開啟資料夾。', 'Opened the folder.')
      : result.copy_sha ? L('已要求系統開啟唯讀副本。', 'Asked the system to open the read-only copy.')
        : run ? L('已啟動程式。', 'Started the program.')
          : L('已要求系統開啟原檔。', 'Asked the system to open the original file.'));
    return {ok:true, original:!folder && !att.folder && !program && !run && !result.copy_sha, card};
  } catch (e) {
    if (!batch && e.code === 'executable_confirm') {
      const pick = await dialog(L('要執行這個程式嗎？', 'Run this program?'),
        h('div', {}, [
          h('p', { text: L('這個連結指向程式、腳本或捷徑，開啟就會直接執行它（會在它自己的資料夾裡啟動，跟在檔案總管雙擊一樣）。只執行你信任的檔案。',
            'This link points to a program, script or shortcut; opening it runs it (started in its own folder, as a double-click in Explorer would). Only run files you trust.') }),
          h('p', { class: 'hint', text: att.path || att.name })]),
        [{ label: L('取消', 'Cancel'), value: null }, { label: L('開啟所在資料夾', 'Open folder'), value: 'folder' },
          { label: L('執行這一次', 'Run once'), value: 'once' },
          { label: L('執行，以後不再問', 'Run, don’t ask again'), value: 'always', primary: true }]);
      if (pick === 'always') trustProgram(att.path);
      if (pick === 'always' || pick === 'once') return openAttachment(att, false, {card, run:true});
      if (pick === 'folder') return openAttachment(att, true, {card});
    } else if (e.code === 'source_changed' && e.info.sha256) {
      const pick = await dialog(L('原檔已變更', 'Source changed') + (batch ? ' · ' + att.name : ''),
        h('p', { text: L('這份檔案在收錄後被修改過（例如存了新版本）。如果是你自己更新的，選「採用新版本」，之後就不會再問。',
          'This file was modified after it was linked (a new version was saved, say). If you updated it yourself, choose “Use new version” and you will not be asked again.') }),
        [{ label: L('取消', 'Cancel'), value: null }, { label: L('只開這一次', 'Open once'), value: 'once' },
          { label: L('採用新版本並開啟', 'Use new version and open'), value: 'accept', primary: true }]);
      if (pick === 'accept') {
        const updated = await acceptVersion(att, card);
        if (updated) {
          if (batch) batch.update(updated);
          return openAttachment(att, folder, {card:updated, batch, ask});
        }
        return {ok:false,message:L('未採用新版本。','New version not accepted.')};
      }
      if (pick === 'once') return openAttachment(att, folder, {card, confirmedHash:e.info.sha256,batch,ask});
    } else {
      if (!batch) toast(e.message, 'error');
      return {ok:false,message:e.message,code:e.code};
    }
  }
  return {ok:false,cancelled:true,message:L('已取消。','Cancelled.')};
}

function attachmentAction(att, { primary = false, copySha = '', compact = false } = {}) {
  const saved = copySha || (att.present === false && att.saved_copy?.sha256);
  const needsPath = att.present === false && !saved;
  const label = saved ? L('開啟保存副本', 'Open saved copy')
    : needsPath ? L('重新定位附件', 'Relocate file')
      : att.folder ? L('開啟資料夾', 'Open folder')
        : PROGRAM.test(att.name || '') ? L('啟動程式', 'Run program') : L('開啟原檔', 'Open original');
  return h('button', { class: 'btn' + (primary ? ' btn-primary' : '') + (compact ? ' btn-small' : ''),
    type: 'button', title: att.name, onclick: () => needsPath ? relocate(att) : openAttachment(att, false, {copySha:saved || undefined,ask:true}) },
  primary ? icon('folder', 15) : null, label);
}

function fileStatus(att) {
  if (att.folder) return L(`資料夾 · ${att.files || 0} 個檔案`, `Folder · ${att.files || 0} file${att.files === 1 ? '' : 's'}`);
  if (att.saved_copy) return att.saved_copy.current ? L('已保存副本', 'Saved copy') : L('有舊版副本', 'Older copy available');
  if (att.managed_drop) return L('EA 代存', 'Stored by EA');
  return L('僅連結', 'Link only');
}

const INDEXABLE_TABLE = /\.(xlsx|csv|tsv)$/i;
async function editTableIndex(card, att) {
  await guard(async () => {
    const path = '/api/attachment/index-profile';
    const data = await api(path + '?' + new URLSearchParams({ card: card.id, att: att.id }));
    const current = data.profile;
    const sheets = data.sheets || [];
    const sheet = h('select', { class: 'select' },
      h('option', { value: '', text: L('全部工作表', 'All worksheets') }),
      sheets.map((name) => h('option', { value: name, text: name })),
      current?.sheet && !sheets.includes(current.sheet)
        ? h('option', { value: current.sheet, disabled: true, text: current.sheet + L('（目前找不到）', ' (missing)') }) : null);
    sheet.value = current?.sheet || '';
    const columns = h('input', { class: 'input', type: 'text', placeholder: 'A, C, AA', value: current?.columns.join(', ') || '' });
    const choices = [{ label: L('取消', 'Cancel'), value: null }];
    if (current) choices.push({ label: L('恢復預設', 'Use default'), value: 'reset' });
    if (data.sheets !== null) choices.push({ label: L('套用完整索引', 'Apply full indexing'), value: 'save', primary: true });
    const choice = await dialog(L('表格索引範圍', 'Table indexing'), h('div', { class: 'stack' },
      h('strong', { class: 'file-path', text: att.name }),
      h('p', { text: L('選定範圍的數字會索引到表格後段。其他欄位仍使用預設範圍。', 'Numbers in the selected area are indexed past the first 50 rows. Other columns keep the default range.') }),
      data.workbook ? h('label', { class: 'field' }, L('工作表', 'Worksheet'), sheet) : null,
      h('label', { class: 'field' }, L('欄位（留空代表全部）', 'Columns (blank for all)'), columns),
      h('p', { class: 'hint', text: L('多欄以逗號隔開。大型附件仍受索引大小上限限制。', 'Separate columns with commas. The index size limit still applies to large attachments.') }),
      data.sheets === null ? h('p', { class: 'warn', text: L('目前讀不到工作表。', 'The worksheets cannot be read right now.') }) : null), choices);
    if (!choice) return;
    const profile = choice === 'reset' ? null : { sheet: sheet.value,
      columns: columns.value.split(/[,，、]/).map((name) => name.trim()).filter(Boolean) };
    await api(path, { card: card.id, att: att.id, revision: card.revision, profile });
    toast(L('已更新範圍，正在背景重建這份附件的索引。', 'Range saved. This file is being reindexed in the background.'));
    if (S.detailId === card.id) await showCard(card.id);
  });
}
async function acceptVersion(att, card = S.detail) {
  return guard(async () => {
    const result = await api('/api/attachment/accept', { card: card.id, revision: card.revision, att: att.id });
    toast(L('已採用新版本。', 'Now using the new version.'));
    await refresh();
    return result.card;
  });
}
async function checkAttachment(att) {
  await guard(async () => {
    const r = await api('/api/attachment/check', { card: S.detail.id, att: att.id });
    if (r.state === 'changed') {
      if (await confirmBox(L('原檔已變更', 'Source changed'), att.name + L('：來源仍在，但內容在收錄後被修改過。如果是你自己更新的，可以採用新版本，之後開啟就不會再問。',
        ': the source exists but was modified after it was linked. If you updated it yourself, use the new version and you will not be asked again.'), L('採用新版本', 'Use new version'))) await acceptVersion(att);
      return;
    }
    const text = { ok: L('來源正常，內容與收錄時相同。', 'Source is fine and unchanged since it was linked.'), changed: L('來源仍在，但內容在收錄後被修改過。', 'Source exists but was modified after it was linked.'),
      missing: L('找不到原始檔案，可使用「重新定位」。', 'Source not found. Use Relocate.'), unreadable: L('無法讀取來源，請檢查權限或磁碟連線。', 'Cannot read the source. Check permissions or the drive.'),
      not_file: L('這個位置不是一般檔案。', 'This location is not a regular file.'), file_unstable: L('檔案正在變更，請稍後再試。', 'The file is changing. Try again later.') }[r.state] || r.state;
    toast(att.name + '：' + text, r.state === 'ok' ? '' : 'error');
  });
}
async function relocate(att, extra, c = S.detail) {
  try {
    const r = await api('/api/attachment/relocate', { card: c.id, att: att.id, revision: c.revision, folder: !!att.folder,
      title: att.folder ? L('選擇這個資料夾的新位置', 'Choose the new location of this folder') : L('選擇這份附件的新位置', 'Choose the new location of this file'), ...(extra || {}) });
    if (r.cancelled) return;
    toast(L('已更新連結位置。', 'Link updated.')); await refresh();
  } catch (e) {
    if (e.code === 'different_content' && e.info.sha256) {
      if (await confirmBox(L('內容不同', 'Different content'), e.message, L('仍要連結', 'Link anyway'))) await relocate(att, { path: e.info.path, confirmed_hash: e.info.sha256 }, c);
    } else if (e.code === 'picker_unavailable') {
      const path = await promptBox(L('重新定位', 'Relocate'), att.folder ? L('貼上資料夾的完整路徑', 'Paste the full path of the folder') : L('貼上檔案的完整路徑', 'Paste the full path of the file'), '', L('連結', 'Link'));
      if (path) await relocate(att, { path: cleanPath(path) }, c);
    } else toast(e.message, 'error');
  }
}
const cleanPath = (p) => p.trim().replace(/^"(.*)"$/, '$1');
// A picture as a card's cover: scaled to at most 1280×800, PNG when small enough, otherwise JPEG.
async function setCoverFrom(blob, cardId) {
  const bitmap = await createImageBitmap(blob);
  let scale = Math.min(1, 1280 / bitmap.width, 800 / bitmap.height), out = null;
  for (let i = 0; i < 6 && !out; i += 1) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);     // JPEG has no transparency
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const png = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    if (png && png.size <= 900 * 1024) out = png;
    else {
      const jpg = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.9));
      if (jpg && jpg.size <= 900 * 1024) out = jpg; else scale *= 0.75;
    }
  }
  if (!out) throw new Error(L('圖片太大。', 'The picture is too large.'));
  const bytes = new Uint8Array(await out.arrayBuffer()); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  await api('/api/cover/set', { card: cardId, png: btoa(bin) });
}
function pickCover() {
  const input = $('cover-file');
  input.value = '';
  const cardId = S.detail.id;
  input.onchange = async () => {
    const file = input.files[0]; if (!file) return;
    await guard(async () => { await setCoverFrom(file, cardId); toast(L('已設定封面。', 'Cover set.')); await refresh(); });
  };
  input.click();
}
// Paste a screenshot (Win+Shift+S, then Ctrl+V) while a card is open: it becomes the cover.
function setupCoverPaste() {
  document.addEventListener('paste', (e) => {
    if (S.route !== 'wall' || !S.detail || $('layer').children.length) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const item = [...(e.clipboardData ? e.clipboardData.items : [])].find((x) => x.kind === 'file' && x.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    const cardId = S.detail.id;
    guard(async () => { await setCoverFrom(item.getAsFile(), cardId); toast(L('已用貼上的圖片當封面。「更多操作」→「封面…」可以改回來。', 'Pasted picture set as the cover. Change it back under More → Cover…')); await refresh(); });
  });
}
async function coverMenu() {
  const c = S.detail, deck = c.attachments.find((a) => ['PPTX', 'PPTM', 'PPSX'].includes(a.ext));
  const now = c.cover.mode === 'manual' ? 'manual' : (c.cover.pref || 'auto');
  const opts = [['auto', L('自動', 'Automatic'), L('程式自己挑：清楚的圖、PowerPoint 產生的投影片圖，或開頭文字。', 'Picked for you: a sharp picture, a PowerPoint-made slide, or the opening text.')]];
  if (deck) {
    opts.push(['preview', L('簡報預覽圖', 'Slide preview'), L('簡報內附的預覽圖或 PowerPoint 產生的圖；內附的通常很小，放大會糊。', 'The preview stored in the deck or made by PowerPoint; a stored one is small and looks soft when enlarged.')]);
    opts.push(['text', L('開頭文字', 'Opening text'), L('第一張投影片的標題和文字，任何大小都清楚。', 'The first slide’s title and text, sharp at any size.')]);
  }
  opts.push(['manual', L('自訂圖片', 'Your own picture'), L('選一張圖片，或在卡片開著時直接按 Ctrl+V 貼上截圖（Win+Shift+S 截圖）。', 'Choose a picture, or paste a screenshot with Ctrl+V while the card is open (Win+Shift+S to capture).')]);
  let pick = now;
  const list = h('div', { class: 'stack' }, opts.map(([v, label, hint]) => h('label', { class: 'check cover-opt' },
    h('input', { type: 'radio', name: 'cover-mode', checked: v === now, onchange: () => { pick = v; } }),
    h('span', {}, h('strong', { text: label }), h('span', { class: 'hint', text: '　' + hint })))));
  const ok = await dialog(L('封面', 'Cover'), list, [{ label: L('取消', 'Cancel'), value: false }, { label: L('套用', 'Apply'), value: true, primary: true }]);
  if (!ok || (pick === now && pick !== 'manual')) return;
  if (pick === 'manual') { pickCover(); return; }
  await guard(async () => {
    if (c.cover.mode === 'manual') await api('/api/cover/clear', { card: c.id });
    if (deck || pick === 'auto') await api('/api/cover/pref', { card: c.id, mode: pick });
    await refresh();
  });
}
async function deleteCard() {
  const c = S.detail;
  const skip = h('input', { type: 'checkbox', checked: true });
  const body = h('div', { class: 'stack' },
    h('p', { text: L(`刪除「${c.title}」？只會刪除這張卡片與連結，原始檔案不會被刪除。`, `Delete "${c.title}"? Only the card and its links are removed. Original files are not deleted.`) }),
    c.watched ? h('label', { class: 'check' }, skip, L('之後掃描不要再收進這些檔案', 'Do not collect these files again')) : null,
    c.watched ? h('p', { class: 'hint', text: L('勾選時，同一個位置的檔案（即使存了新版本）都不會再收進來，可到「監看來源」→「不再收錄的檔案」恢復。取消勾選的話，下次掃描會重新收進收件匣。檔案更新了不必刪卡片：程式會自動採用新版本。',
      'When ticked, files at these places are not collected again, even new versions; undo under Watched → Files not collected. Untick to have them come back to the inbox at the next scan. An updated file does not need a new card: the card follows the new version by itself.') }) : null);
  const ok = await dialog(L('刪除卡片', 'Delete card'), body, [{ label: L('取消', 'Cancel'), value: false }, { label: L('刪除卡片', 'Delete card'), value: true, primary: true, danger: true }]);
  if (!ok) return;
  await guard(async () => { await api('/api/card/delete', { id: c.id, revision: c.revision, forget: !c.watched || skip.checked }); S.detailId = null; S.detail = null;
    toast(L('卡片已移到「最近刪除」，原始檔案未變更。', 'Card moved to Recently deleted. Original files untouched.'), null, { label: L('復原', 'Undo'), run: () => undoDelete([c.id]) }, 'remove'); await refresh(); });
}
function renderDetail() {
  const el = $('detail'), c = S.detail;
  const open = !!c && S.route === 'wall';
  el.hidden = !open;
  // while it slides in over the wall (12-motion.js detailIn) the wall keeps its width; the room is made via .wall-narrowing
  if (!open) { el.classList.remove('detail-arriving'); const w = $('wall'); if (w) w.classList.remove('wall-narrowing'); }
  $('app').classList.toggle('has-detail', open && !el.classList.contains('detail-arriving'));
  if (!open) { Inspector.reset(); delete el.dataset.sig; fill(el); return; }
  const result = S.query && S.wallQuery===S.query.trim() && S.cards.find(card=>card.id===c.id&&card.revision===c.revision);
  const sig = JSON.stringify([c.id,c.revision,c.organize_state,c.cover,c.attachments.map(f=>[f.id,f.present,f.saved_copy?.sha256]),
    S.lang,S.theme,S.palette,S.style,S.query,S.filters.kinds,result?.proof]);
  if (el.dataset.sig === sig && el.children.length) return;
  const previous = el.dataset.card === c.id ? el.querySelector('.d-body')?.scrollTop : 0;
  el.dataset.card = c.id;
  el.dataset.sig = sig;
  const stateText = { classified: L('已整理', 'Organized'), unclassified: L('未整理（在收件匣）', 'Not organized (inbox)'), ignored: L('已忽略', 'Ignored') }[c.organize_state];
  const section = (label, node, extra) => h('section', { class: 'd-section' }, h('h3', { class: 'd-label' }, h('span', { text: label }), extra ? h('span', { class: 'd-count', text: extra }) : null), node);
  const grouped = c.tags.some((t) => !plainGroup(t.group));
  const groups = [...new Set(c.tags.map((t) => (plainGroup(t.group) ? '' : t.group)))].sort((a, b) => (a === '') - (b === ''));
  const tags = grouped
    ? h('div', { class: 'tag-groups' }, groups.map((g) => h('div', { class: 'tag-row' }, h('span', { class: 'tag-group', text: g || L('其他', 'Other') }),
      c.tags.filter((t) => (plainGroup(t.group) ? '' : t.group) === g).map((t) => h('span', { class: 'tag', text: '#' + t.name })))))
    : h('div', { class: 'tag-row' }, c.tags.map((t) => h('span', { class: 'tag', text: '#' + t.name })));
  const stateActions = [];
  if (c.organize_state === 'unclassified') stateActions.push(h('button', { class: 'btn btn-ink', type: 'button', onclick: () => setState('classified', L('已完成整理。', 'Marked classified.')) }, icon('check', 14), L('完成整理', 'Mark classified')));
  const more = [
    c.organize_state === 'classified' ? { label: L('移回收件匣', 'Move back to inbox'), run: () => setState('unclassified', L('已移回收件匣。', 'Moved to the inbox.')) } : null,
    c.organize_state !== 'ignored' ? { label: L('忽略這張卡片', 'Ignore this card'), run: () => setState('ignored', L('已忽略。', 'Ignored.')) }
      : { label: L('取消忽略', 'Stop ignoring'), run: () => setState('unclassified', L('已移回收件匣。', 'Moved to the inbox.')) },
    c.attachments.length ? (c.keep ? { label: L('停止保存副本', 'Stop keeping copies'), run: () => setKeep(false) }
      : { label: L('保存副本（存一份在資料庫裡）', 'Keep copies (store one in the archive)'), run: () => setKeep(true) }) : null,
    c.attachments.length >= 2 ? { label: L('拆開成幾張卡片…', 'Split into cards…'), run: () => splitDialog(c) } : null,
    { label: L('封面…', 'Cover…'), run: coverMenu },
    c.cover.mode === 'manual' ? { label: L('取消自訂封面', 'Remove custom cover'), run: () => guard(async () => { await api('/api/cover/clear', { card: c.id }); await refresh(); }) } : null,
    { label: L('刪除卡片…', 'Delete card…'), danger: true, run: deleteCard },
  ];
  fill(el, 
    h('div', { class: 'd-head' },
      h('div', { class: 'micro d-code' }, h('span', { class: 'tag-type tag-static', text: typeCode(c) }), 'CARD'),
      typeof Pins==='undefined'?null:Pins.detail(c),
      Desk.launcher('detail',()=>[c.id]),
      h('button', { class: 'btn btn-icon detail-close', type: 'button', 'aria-label': L('關閉詳情', 'Close details'), onclick: closeDetail }, icon('close', 14))),
    h('div', { class: 'd-body' },
      h('div',{class:'i-heading'},Inspector.thumb(c),
        h('div', { class: 'd-title' }, h('h2', {title:c.title}, breakable(c.title)),
          h('div', { class: 'topic' }, h('span', { class: 'state-pill' + (c.organize_state === 'classified' ? '' : ' state-pill-open'), text: stateText }),
            c.categories.map((name) => h('span', { class: 'cat' }, h('span', { class: 'cat-mark' }), name))))),
      Inspector.personal(c),
      Inspector.files(c,result),
      Inspector.evidence(c,result),
      Inspector.summary(c),
      c.tags.length ? section(L('標籤', 'Tags'), tags) : null,
      h('div', { class: 'd-dates micro' }, h('span', { text: c.content_date ? L('內容日期 ', 'Content date ') + c.content_date
        : c.date ? (c.date_source === 'file' ? L('檔案日期 ', 'File date ') : L('建立 ', 'Made ')) + c.date : L('內容日期 —', 'Content date —') }), h('span', { text: L('更新 ', 'Updated ') + day(c.updated_at) }))),
    h('div', { class: 'd-foot' },
      h('button', { class: 'btn btn-primary btn-cut', type: 'button', onclick: () => openEditor(c) }, L('編輯卡片', 'Edit card')), stateActions, menuButton(L('更多操作', 'More'), more)));
  if (previous) el.querySelector('.d-body').scrollTop = previous;
  observeCovers(el);
}
async function loadHits(cardId) {
  const query = S.query, box = $('d-hits');
  let data;
  try { data = await api('/api/hits?' + new URLSearchParams({ id: cardId, q: query })); } catch (error) { if (box?.isConnected) fill(box,h('p',{class:'warn',text:error.message})); return; }
  if (!box || $('d-hits') !== box || S.detailId !== cardId || S.query !== query) return;
  const head = h('h3', { class: 'd-label' }, h('span', { text: L('搜尋命中', 'Search hits') }), h('span', { class: 'd-count', text: '“' + query + '”' }));
  if (!data.files.length) {
    fill(box, head, h('p', { class: 'hint', text: L('附件內文尚無索引命中。工作牆的搜尋來源可查看格式、檔名與卡片資訊。', 'No indexed text hits. Check the wall for file format, name and card field matches.') }));
    return;
  }
  const hitList = (hits) => h('ol', { class: 'hits' }, hits.map((hit) => h('li', {},
    h('span', { class: 'hit-where', text: locText(hit.loc) }),
    h('span', { class: 'hit-term', text: hit.term }),
    marked(hit.snippet, 'hit-text', [hit.term]))));
  fill(box, head, ...data.files.map((f) => {
    const att = S.detail.attachments.find((a) => a.id === f.att);
    const sha = f.together?.copy_sha || f.hits[0]?.copy_sha;
    return h('div', { class: 'hit-file' },
      h('div', { class: 'hit-file-head' }, h('span', { class: 'file-ext', text: (att && att.ext) || 'FILE' }), h('span', { class: 'hit-file-name', text: f.name }),
        att ? attachmentAction(att, { compact: true, copySha: sha }) : null),
      sha ? h('p', { class: 'file-kept-note hint', text: L('搜尋來源為保存副本', 'Matches in the saved copy') }) : null,
      f.together ? h('div', { class: 'hit-group' }, h('div', { class: 'hit-group-head' },
        h('strong', { text: togetherLabel(f.together.loc) }), h('span', { text: locText(f.together.loc) })),
      hitList(f.together.hits)) : null,
      f.hits.length ? hitList(f.hits) : null);
  }));
}

// ---------------------------------------------------------------- looking at pictures and PDFs inside the window
// The file is read by the local server and shown as it is (pictures fit the window, a click shows them
// at full size; PDFs use the browser's own viewer). ← and → move between the card's files, Esc closes.
const VIEWABLE = /\.(png|jpe?g|gif|bmp|webp|pdf|md|markdown|mdown|mkd)$/i;
function viewer(card, start) {
  const list = card.attachments.filter((a) => VIEWABLE.test(a.name));
  let at = Math.max(0, list.findIndex((a) => a.id === start.id));
  const stage = h('div', { class: 'viewer-stage', tabindex: '-1' });
  const title = h('span', { class: 'viewer-name' });
  const count = h('span', { class: 'viewer-count micro' });
  const anchor = document.activeElement;
  const exit = h('button', { class: 'btn btn-small viewer-close', type: 'button', onclick: () => close() }, icon('close', 12));
  const zoomLabel = (large) => {
    const label = large ? L('返回圖片預覽','Back to image preview') : L('關閉','Close');
    exit.setAttribute('aria-label', label); exit.title = label + ' (Esc)';
  };
  const close = () => {
    const full = stage.querySelector('.viewer-full');
    if (full) {
      full.classList.remove('viewer-full'); zoomLabel(false);
      stage.scrollTop = stage.scrollLeft = 0; stage.focus({preventScroll:true});
      return;
    }
    document.removeEventListener('keydown', keys, true); closeLayer();
    if (anchor?.isConnected) anchor.focus({preventScroll:true});
  };
  const show = () => {
    zoomLabel(false);
    const a = list[at], src = '/api/view?' + new URLSearchParams({ card: card.id, att: a.id });
    title.textContent = a.name; title.title = a.path;
    count.textContent = list.length > 1 ? `${at + 1} / ${list.length}` : '';
    stage.classList.toggle('viewer-doc', MARKDOWN_FILE.test(a.name));
    if (MARKDOWN_FILE.test(a.name)) {
      // Markdown is read as text and drawn by 12-markdown.js; pictures beside the file come from /api/markdown/image.
      fill(stage, h('p', { class: 'viewer-msg', text: L('讀取中…', 'Loading…') }));
      api('/api/markdown?' + new URLSearchParams({ card: card.id, att: a.id })).then((d) => {
        if (list[at] !== a) return;
        fill(stage, h('div', { class: 'md-page' },
          d.copy ? h('p', { class: 'md-note', text: L('原檔找不到，顯示的是保存的副本。', 'The original is missing; showing the saved copy.') }) : null,
          d.truncated ? h('p', { class: 'md-note', text: L('檔案很大，只顯示前 4 MB。', 'Large file: only the first 4 MB is shown.') }) : null,
          renderMarkdown(d.text, { card, att: a })));
        stage.scrollTop = 0; stage.focus({ preventScroll: true });
      }, (e) => { if (list[at] === a) fill(stage, h('p', { class: 'viewer-msg', text: e.message || String(e) })); });
    } else if (/\.pdf$/i.test(a.name)) {
      fill(stage, h('iframe', { class: 'viewer-pdf', src, title: a.name }));
    } else {
      const img = h('img', { class: 'viewer-img', src, alt: a.name });
      img.addEventListener('click', () => zoomLabel(img.classList.toggle('viewer-full')));
      img.addEventListener('error', () => fill(stage, h('p', { class: 'viewer-msg', text: L('這個檔案沒辦法在這裡顯示（可能不見了或太大），請用「開啟檔案」。', 'This file cannot be shown here (missing or too large); use Open file.') })));
      fill(stage, img);
    }
  };
  const step = (d) => { if (list.length > 1) { at = (at + d + list.length) % list.length; show(); } };
  const keys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) close(); }
    else if (e.key === 'ArrowRight' && !/\.pdf$/i.test(list[at].name) && !MARKDOWN_FILE.test(list[at].name)) { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft' && !/\.pdf$/i.test(list[at].name) && !MARKDOWN_FILE.test(list[at].name)) { e.preventDefault(); step(-1); }
  };
  const bar = h('div', { class: 'viewer-bar' },
    list.length > 1 ? h('button', { class: 'btn btn-small', type: 'button', title: L('上一個（←）', 'Previous (←)'), onclick: () => step(-1) }, '‹') : null,
    list.length > 1 ? h('button', { class: 'btn btn-small', type: 'button', title: L('下一個（→）', 'Next (→)'), onclick: () => step(1) }, '›') : null,
    count, title,
    h('span', { class: 'viewer-gap' }),
    h('button', { class: 'btn btn-small', type: 'button', onclick: () => openAttachment(list[at], false) }, L('用其他軟體開啟', 'Open in its program')),
    exit);
  fill($('layer'), h('div', { class: 'viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': L('預覽', 'Preview') }, bar, stage));
  document.addEventListener('keydown', keys, true);
  show();
  stage.focus({preventScroll:true});
}

// ---------------------------------------------------------------- one file, searched directly
// For books in a "contents only" folder and long measurement files whose numbers the index leaves out:
// the file is read now, from start to end, and nothing is stored.
const SEARCHABLE = /\.(txt|md|log|tex|csv|tsv|xlsx|pptx|docx|pdf|epub|zip)$/i;
async function findInFile(card, att) {
  const input = h('input', { class: 'input', type: 'search', placeholder: L('要找的字，例如：燈塔', 'Words to find, e.g. lighthouse'), 'aria-label': L('要找的字', 'Words to find') });
  const out = h('div', { class: 'findin-results' }, h('p', { class: 'hint', text: L('輸入後按 Enter。大檔案可能要幾秒鐘。', 'Type and press Enter. Big files can take a few seconds.') }));
  let seq = 0;
  const run = async () => {
    const q = input.value.trim();
    if (!q) return;
    const mine = ++seq;
    fill(out, h('p', { class: 'hint', text: L('正在讀這個檔案…', 'Reading the file…') }));
    try {
      const r = await api('/api/findin?' + new URLSearchParams({ card: card.id, att: att.id, q }));
      if (mine !== seq) return;
      const terms = termsOf(q);
      fill(out,
        r.copy_sha ? h('p', { class: 'hint', text: L('搜尋來源為保存副本', 'Searching the saved copy') }) : null,
        h('p', { class: 'hint', text: r.no_text ? L('這個檔案裡沒有讀得到的文字（例如掃描檔）。', 'No readable text in this file (a scan, for example).')
          : r.hits.length ? L(`找到 ${r.hits.length} 處`, `${r.hits.length} places`) + (r.complete ? '' : L('（只列出前面的，或檔案太大沒讀完）', ' (only the first ones, or the file was too big to finish)'))
          : L('沒有找到。', 'Not found.') }),
        r.hits.length ? h('ol', { class: 'hits' }, r.hits.map((hit) => h('li', {}, h('span', { class: 'hit-where', text: locText(hit.loc) }), marked(hit.snippet, 'hit-text', terms)))) : null);
    } catch (e) { if (mine === seq) fill(out, h('p', { class: 'hint', text: e.message })); }
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
  await dialog(L('在檔案裡找：', 'Find in: ') + att.name, h('div', { class: 'stack' },
    h('div', { class: 'inline' }, input, h('button', { class: 'btn btn-ink', type: 'button', onclick: run }, L('搜尋', 'Search'))), out),
  [{ label: L('關閉', 'Close'), value: true, primary: true }], { wide: true });
}

// Notes in a full-window reading page (same look as the Markdown viewer).
function notesReader(c) {
  const close = () => { document.removeEventListener('keydown', keys, true); closeLayer(); };
  const keys = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  const stage = h('div', { class: 'viewer-stage viewer-doc', tabindex: '-1' }, h('div', { class: 'md-page' }, renderMarkdown(c.notes, { card: c })));
  fill($('layer'), h('div', { class: 'viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': c.title },
    h('div', { class: 'viewer-bar' }, h('span', { class: 'viewer-name', text: c.title }), h('span', { class: 'viewer-gap' }),
      h('button', { class: 'btn btn-small', type: 'button', onclick: () => { close(); openEditor(c); } }, L('編輯', 'Edit')),
      h('button', { class: 'btn btn-small', type: 'button', 'aria-label': L('關閉', 'Close'), title: L('關閉（Esc）', 'Close (Esc)'), onclick: close }, icon('close', 12))),
    stage));
  document.addEventListener('keydown', keys, true);
  stage.focus();
}

// ---------------------------------------------------------------- editor
function openNote() { openEditor(null, { note: true }); }
function openEditor(card, opts) {
  const run = async () => {
    if (S.route === 'editor' && !(await leaveEditor())) return;
    S.editorAiPaste = '';
    S.draft = card ? { id: card.id, revision: card.revision, organize_state: card.organize_state, title: card.title, summary: card.summary, notes: card.notes,
      content_date: card.content_date, tags: card.tags.map((t) => ({ ...t })), categories: [...card.categories], attachments: card.attachments.map((a) => ({ id: a.id, name: a.name, path: a.path })) }
      : { id: null, revision: null, organize_state: 'classified', title: '', summary: '', notes: '', content_date: '', tags: [], categories: [], attachments: [] };
    S.draft.pendingCategory = ''; S.draft.pendingTag = ''; S.draft.pendingGroup = '';
    S.draft.note = !!(opts && opts.note) || !!(card && !card.attachments.length);   // a card without files is edited as a note
    if (card && opts?.fromWallMenu) S.draft.fromWallMenu = true;
    const from = S.route;
    S.draftInitial = draftKey(); S.route = 'editor';
    if (opts?.recovery) Recovery.restore(opts.recovery);
    closeLayer(); await pageSlide(from, 'editor', async () => renderAll());
    const first = document.querySelector(S.draft && S.draft.note && !card ? '#page .note-area' : '#page input[type="text"]'); if (first) first.focus();
  };
  return run();
}
const draftKey = () => JSON.stringify(S.draft);
async function leaveEditor() {
  if (!S.draft || (draftKey() === S.draftInitial && !S.editorAiPaste)) { Recovery.end(); S.draft = null; return true; }
  const ok = await confirmBox(L('放棄修改', 'Discard changes'), L('這張卡片有尚未儲存的修改，確定要離開嗎？', 'This card has unsaved changes. Leave anyway?'), L('放棄修改', 'Discard'), true);
  if (ok) { Recovery.end(); S.draft = null; S.editorAiPaste = ''; }
  return ok;
}
function addPaths(paths) {
  const d = S.draft;
  for (const raw of paths) {
    const path = cleanPath(raw); if (!path) continue;
    if (d.attachments.some((a) => a.path.toLowerCase() === path.toLowerCase())) continue;
    d.attachments.push({ path, name: path.split(/[\\/]/).pop() });
  }
}
function commitPending() {
  const d = S.draft;
  const cat = typedText(d, 'category');
  if (cat && !d.categories.some((c) => c.toLowerCase() === cat.toLowerCase())) d.categories.push(cat);
  const name = typedText(d, 'tag').replace(/^#/, '');
  if (name) {
    const known = S.overview.options.tags.filter((t) => t.name.toLowerCase() === name.toLowerCase());
    const tag = { name, group: d.pendingGroup.trim() || (known.length === 1 ? known[0].group : '自訂') };
    if (!d.tags.some((t) => sameTag(t, tag))) d.tags.push(tag);
  }
  d.pendingCategory = ''; d.pendingTag = ''; d.pendingGroup = '';
}
const draftSaves = new WeakSet();
async function saveDraft(complete) {
  const current=S.draft;
  if(!current || draftSaves.has(current)) return;
  draftSaves.add(current);
  try { await submitDraft(complete); }
  finally { draftSaves.delete(current); }
}
async function submitDraft(complete) {
  commitPending();
  const d = S.draft;
  if (!d.title.trim() && d.notes.trim()) d.title = mdPlain(d.notes).split('\n').find((l) => l.trim()) ?.trim().slice(0, 80) || '';
  if (d.note && !d.title.trim() && !d.summary.trim() && !d.notes.trim() && !d.attachments.length && !d.tags.length && !d.categories.length) {
    d.title = L('未命名筆記 ', 'Untitled note ') + ymd(new Date());     // a blank note is allowed: it gets a dated name
  }
  const sent=draftKey();
  await guard(async () => {
    const result = await api('/api/card/save', { id: d.id, revision: d.revision, complete: !!complete,
      data: { title: d.title, summary: d.summary, notes: d.notes, content_date: d.content_date, tags: d.tags, categories: d.categories,
        attachments: d.attachments.map((a) => (a.id ? { id: a.id } : { path: a.path })) } });
    if (S.draft !== d) return;
    if (draftKey()!==sent) {
      // A slow save must not drop edits typed after the user pressed Save.
      d.id=result.card.id; d.revision=result.card.revision;
      for(const a of d.attachments) {
        const saved=result.card.attachments.find(x=>x.path===a.path);
        if(saved)a.id=saved.id;
      }
      Recovery.changed();
      toast(L('已存下前一版。你剛才還有修改，請再按一次儲存。','Earlier version saved. Save again to include your latest edits.'));
      return;
    }
    Recovery.end(); S.draft = null; S.editorAiPaste = '';
    // A direct edit started on the wall returns to that same view. Keep
    // any side-by-side reference card, or leave the inspector closed.
    if (!d.fromWallMenu) S.detailId = result.card.id;
    toast(L('卡片已儲存。', 'Card saved.') + (result.absorbed ? L(`收件匣裡只放著同樣檔案的 ${result.absorbed} 張卡片已併進來。`, ` ${result.absorbed} inbox card(s) holding only the same files were folded in.`) : ''), null, null, d.id ? 'edit' : d.note ? 'note' : 'create');
    await pageSlide('editor', 'wall', async () => { S.route = 'wall'; await refresh(); });
  });
  if (S.draft) renderEditor();
}
