/* Engineering Archive — Dropping files and folders into the window.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// ---------------------------------------------------------------- drag and drop
// The browser hides where a dropped file lives, so the program looks for it on disk (by name, size and
// content) and links the original. Files it cannot find can be saved into the Dropped folder instead.
const MAX_DROP_FILES = 300, MAX_BROWSER_HASH = 256 * 1024 * 1024;
const skipName = (n) => n.startsWith('.') || /^(~\$|\.~lock|~WRL)|^(thumbs\.db|desktop\.ini)$|\.(tmp|crdownload|part)$/i.test(n);
function setupDrop() {
  const overlay = h('div', { class: 'drop-overlay', hidden: true }, h('div', { class: 'drop-box' },
    h('div', { class: 'micro eyebrow' }, h('span', { class: 'hatch-mark' }), 'DROP'),
    h('strong', { text: L('放開以加入', 'Drop to add') }),
    h('span', { class: 'hint', text: L('檔案或資料夾都可以。程式會找出它們在這台電腦上的位置並連結原檔，不會複製或搬動。', 'Files or folders. The program finds them on this computer and links the originals; nothing is copied or moved.') })));
  document.body.append(overlay);
  let depth = 0;
  const files = (e) => !S.dragCards && !dragCategory && !TakeFiles.dragging() && e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  const ready = () => S.overview && S.overview.archive && !S.offline;
  window.addEventListener('dragenter', (e) => { if (!files(e)) return; e.preventDefault(); if (!ready()) return; depth += 1; overlay.hidden = false; });
  window.addEventListener('dragover', (e) => { if (!files(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = ready() ? 'copy' : 'none'; });
  window.addEventListener('dragleave', (e) => { if (!files(e)) return; depth = Math.max(0, depth - 1); if (!depth) overlay.hidden = true; });
  window.addEventListener('drop', (e) => {
    if (!files(e)) return;
    e.preventDefault(); depth = 0; overlay.hidden = true;
    if (!ready()) return;
    // Entries must be taken now: the browser empties the drop data once this handler returns.
    const entries = [...e.dataTransfer.items].filter((i) => i.kind === 'file').map((i) => {
      const entry = i.webkitGetAsEntry ? i.webkitGetAsEntry() : null;
      if (entry) return entry;
      const f = i.getAsFile();                    // no entry API: a plain file still works
      return f ? { isFile: true, isDirectory: false, name: f.name, file: (ok) => ok(f) } : null;
    }).filter(Boolean);
    handleDrop(entries);
  });
}
async function collectDropped(entries) {
  const out = []; let more = 0;
  const readAll = (reader) => new Promise((resolve, reject) => {
    const all = [];
    const next = () => reader.readEntries((batch) => { if (!batch.length) resolve(all); else { all.push(...batch); next(); } }, reject);
    next();
  });
  const fileOf = (entry) => new Promise((resolve, reject) => entry.file(resolve, reject));
  async function walk(entry, rel) {
    if (skipName(entry.name)) return;
    if (entry.isFile) {
      if (out.length >= MAX_DROP_FILES) { more += 1; return; }
      try { out.push({ file: await fileOf(entry), rel }); } catch (_) { /* unreadable: skipped */ }
    } else if (entry.isDirectory) {
      let kids = [];
      try { kids = await readAll(entry.createReader()); } catch (_) { return; }
      kids.sort((a, b) => a.name.localeCompare(b.name));
      for (const k of kids) await walk(k, rel + '/' + k.name);
    }
  }
  for (const en of entries) await walk(en, en.name);
  return { files: out, tops: entries.map((en) => ({ name: en.name, dir: en.isDirectory })), more };
}
async function sha256Hex(file) {
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function handleDrop(entries) {
  if (!entries.length) return;
  toast(L('正在找這些檔案在電腦上的位置…', 'Finding where these files are…'));
  let got;
  try { got = await collectDropped(entries); } catch (_) { toast(L('讀不到拖進來的項目。', 'Could not read what was dropped.'), 'error'); return; }
  if (!got.files.length) { toast(L('沒有可以加入的檔案。', 'Nothing to add.')); return; }
  const meta = [];
  for (const { file, rel } of got.files) {
    let sha = null;
    if (file.size <= MAX_BROWSER_HASH && window.crypto && crypto.subtle) { try { sha = await sha256Hex(file); } catch (_) { sha = null; } }
    meta.push({ name: file.name, size: file.size, mtime: file.lastModified, sha256: sha, rel });
  }
  let r;
  try { r = await api('/api/drop/locate', { files: meta }); } catch (e) { toast(e.message, 'error'); return; }
  // A dropped folder found on disk is handed over whole; everything else file by file.
  const paths = [], unresolved = [];
  for (const top of got.tops) if (top.dir && r.folders[top.name]) paths.push(r.folders[top.name]);
  got.files.forEach((f, i) => {
    const top = f.rel.split('/')[0];
    if (got.tops.some((t) => t.dir && t.name === top) && r.folders[top]) return;
    const res = r.results[i];
    const path = res.path || (res.choices && res.choices[0]);       // identical copies: any one is the same content
    if (path) paths.push(path); else unresolved.push(f.file);
  });
  const expanded = paths.length ? await api('/api/intake/expand', { paths }) : { items: [], missing: [] };
  intakeDialog({ ...expanded, unresolved, more: got.more, dropFolder: r.drop_folder, searchedAll: r.complete });
}
async function uploadDropped(files) {
  const saved = [], failed = [];
  for (const f of files) {
    try {
      const resp = await fetch('/api/drop/upload?name=' + encodeURIComponent(f.name), { method: 'POST', headers: { ...archiveHeaders(), 'Content-Type': 'application/octet-stream' }, body: f });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error((data.error && data.error.message) || data.message || resp.status);
      saved.push(data.path);
    } catch (_) { failed.push(f.name); }
  }
  if (failed.length) toast(L('有些檔案存不了：', 'Could not save: ') + failed.join('、'), 'error');
  return saved;
}
async function intakeDialog(data) {
  const items = data.items || [], unresolved = data.unresolved || [], missing = data.missing || [];
  if (!items.length && !unresolved.length) {
    if (missing.length) toast(L('找不到這些位置：', 'Not found: ') + missing.join('、'), 'error');
    return;
  }
  const allFiles = () => items.flatMap((it) => (it.kind === 'folder' ? it.files : [it.path]));
  // Dropped while editing a card: just add the files to it (a dropped folder: its files, or the folder itself).
  if (S.route === 'editor' && S.draft) {
    let extra = [], linkFolders = false;
    if (items.some((it) => it.kind === 'folder')) {
      const how = await dialog(L('加入資料夾', 'Add a folder'), h('p', { text: L('要連結資料夾本身（點一下就開啟那個資料夾），還是把裡面的檔案一份一份加進來？', 'Link the folder itself (one click opens it), or add the files inside one by one?') }),
        [{ label: L('取消', 'Cancel'), value: null }, { label: L('加入裡面的檔案', 'Add the files inside'), value: 'files' }, { label: L('連結資料夾本身', 'Link the folder itself'), value: 'link', primary: true }]);
      if (!how) return;
      linkFolders = how === 'link';
    }
    const filesOf = () => items.flatMap((it) => (it.kind === 'folder' ? (linkFolders ? [it.path] : it.files) : [it.path]));
    if (unresolved.length && await confirmBox(L('找不到原始位置', 'Originals not found'),
      L(`${unresolved.length} 份檔案找不到它在電腦上的位置（${unresolved.map((f) => f.name).join('、')}）。要把它們存一份到 ${data.dropFolder} 再連結嗎？`, `${unresolved.length} files could not be found on this computer. Save them into ${data.dropFolder} and link them there?`), L('存一份再連結', 'Save and link'))) {
      extra = await uploadDropped(unresolved);
    }
    const all = [...filesOf(), ...extra], room = Math.max(0, MAX_CARD_FILES - S.draft.attachments.length), add = all.slice(0, room);
    addPaths(add); renderEditor();
    toast(L(`已加入 ${add.length} 個項目。`, `${add.length} item(s) added.`) + (all.length > add.length ? L(`另有 ${all.length - add.length} 份超過一張卡片 ${MAX_CARD_FILES} 份的上限。`, ` ${all.length - add.length} more did not fit (a card holds ${MAX_CARD_FILES}).`) : ''));
    return;
  }
  const keepCopies = h('input', { type: 'checkbox', checked: true });
  const row = (it) => h('li', { class: 'intake-item' },
    h('span', { class: 'tag', text: it.kind === 'folder' ? L('資料夾', 'Folder') : (it.name.split('.').pop() || '').toUpperCase().slice(0, 5) }),
    h('div', { class: 'intake-main' }, h('strong', { text: it.name }), h('span', { class: 'file-path', text: it.path }),
      it.kind === 'folder' ? h('span', { class: 'hint', text: L(`${it.files.length + (it.more || 0)} 份檔案`, `${it.files.length + (it.more || 0)} files`) }) : null));
  const total = items.reduce((n, it) => n + (it.kind === 'folder' ? it.files.length + (it.more || 0) : 1), 0) + unresolved.length;
  const folders = items.filter((it) => it.kind === 'folder');
  const body = h('div', { class: 'stack' },
    items.length ? h('ul', { class: 'intake-list' }, items.map(row)) : null,
    unresolved.length ? h('div', { class: 'stack' },
      h('p', { class: 'warn', text: L(`${unresolved.length} 份檔案找不到它在這台電腦上的原始位置：`, `${unresolved.length} files could not be found on this computer:`) + ' ' + unresolved.map((f) => f.name).join('、') }),
      h('label', { class: 'check' }, keepCopies, L(`存一份到 ${data.dropFolder}，再連結那一份`, `Save them into ${data.dropFolder} and link those`))) : null,
    data.searchedAll === false ? h('p', { class: 'hint', text: L('電腦上的檔案太多，沒有全部找完；找不到的檔案也可以之後在卡片裡「重新定位」。', 'Not every folder could be searched; you can relocate missing files from the card later.') }) : null,
    data.more ? h('p', { class: 'hint', text: L(`一次最多加入 ${MAX_DROP_FILES} 份檔案，其餘 ${data.more} 份沒有列入。`, `At most ${MAX_DROP_FILES} files at a time; ${data.more} more were left out.`) }) : null,
    missing.length ? h('p', { class: 'hint', text: L('找不到：', 'Not found: ') + missing.join('、') }) : null,
    total > MAX_CARD_FILES ? h('p', { class: 'warn', text: L(`共 ${total} 份檔案。一張卡片最多放 ${MAX_CARD_FILES} 份；「每個各建一張」一次最多 ${MAX_DROP_FILES} 份。檔案這麼多的資料夾，建議「加為監看資料夾」：沒有數量限制，之後新增的檔案也會自動收進來。`, `${total} files. A card holds at most ${MAX_CARD_FILES}, and “one card each” takes at most ${MAX_DROP_FILES} at a time. For a folder this large, “Watch this folder” has no limit and also picks up files added later.`) }) : null,
    folders.length ? h('p', { class: 'hint', text: L('只想快速找到並開啟資料夾，不需要裡面某個檔案？選「資料夾卡片」：卡片連結資料夾本身，裡面的檔名也搜尋得到。', 'Just want to find and open the folder, not a file inside? Choose “folder card”: the card links the folder itself, and the names inside are searchable.') }) : null,
    h('p', { class: 'hint', text: L('原始檔案只會被連結，不會被複製、搬動或修改。', 'Originals are only linked; they are not copied, moved or changed.') }));
  const choice = await dialog(L('加入拖進來的項目', 'Add what was dropped'), body, [
    { label: L('取消', 'Cancel'), value: null },
    folders.length && folders.length === items.length && !unresolved.length ? { label: folders.length > 1 ? L(`全部加為監看資料夾（${folders.length} 個）…`, `Watch all ${folders.length} folders…`) : L('加為監看資料夾…', 'Watch this folder…'), value: 'watch' } : null,
    folders.length ? { label: folders.length > 1 ? L(`資料夾本身各建一張資料夾卡片（${folders.length} 張）`, `A folder card for each folder (${folders.length})`) : L('建成資料夾卡片（連結資料夾本身）', 'Make a folder card (link the folder itself)'), value: 'folderlink' } : null,
    allFiles().length + unresolved.length > 1 ? { label: L('每個各建一張（放進收件匣）', 'One card each (to the inbox)'), value: 'each' } : null,
    { label: L('建成一張卡片…', 'Make one card…'), value: 'one', primary: true },
  ].filter(Boolean), { wide: 'huge' });
  if (!choice) return;
  if (choice === 'watch') { watchDialog(folders.map((f) => f.path)); return; }
  if (choice === 'folderlink') {
    // Folder cards: one per dropped folder, linking the folder itself. Dropped files (if any) get a card each.
    await guard(async () => {
      const r = await api('/api/intake/cards', { items: items.map((it) => (it.kind === 'folder' ? { path: it.path, link: true } : { path: it.path })), state: 'unclassified' });
      await loadOverview(); await loadCards(); renderAll();
      toast(L(`已建立 ${r.made} 張卡片，放在收件匣。`, `${r.made} cards created in the inbox.`) + (r.failed.length ? L(`${r.failed.length} 個失敗。`, ` ${r.failed.length} failed.`) : ''));
    });
    return;
  }
  const extra = unresolved.length && keepCopies.checked ? await uploadDropped(unresolved) : [];
  if (choice === 'each') {
    await guard(async () => {
      const r = await api('/api/intake/cards', { items: [...allFiles(), ...extra].map((p) => ({ path: p })), state: 'unclassified' });
      await loadOverview(); await loadCards(); renderAll();
      toast(L(`已建立 ${r.made} 張卡片，放在收件匣。`, `${r.made} cards created in the inbox.`) + (r.failed.length ? L(`${r.failed.length} 個失敗。`, ` ${r.failed.length} failed.`) : ''));
    });
    return;
  }
  let files = [...allFiles(), ...extra];
  const split = await mixedTypes(files, folders.length === 1 && items.length === 1 ? folders[0].name : '');
  if (split === null) return;
  if (split !== 'one') { await makeSplitCards(files, split, folders.length === 1 && items.length === 1 ? folders[0].name : ''); return; }
  if (files.length > MAX_CARD_FILES) { toast(L(`一張卡片最多 ${MAX_CARD_FILES} 份附件，只加入前 ${MAX_CARD_FILES} 份。`, `A card holds at most ${MAX_CARD_FILES} files; the first ${MAX_CARD_FILES} were added.`)); files = files.slice(0, MAX_CARD_FILES); }
  openEditor(null);
  setTimeout(() => {
    if (!S.draft) return;
    addPaths(files);
    if (!S.draft.title && folders.length === 1 && items.length === 1) S.draft.title = folders[0].name;
    S.draftInitial = ''; renderEditor();
  }, 0);
}
