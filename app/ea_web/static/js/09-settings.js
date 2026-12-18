/* Engineering Archive — Settings, backups, diagnostics, first steps.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
// ---------------------------------------------------------------- settings and setup
async function openArchive(extra) {
  try {
    const r = await api('/api/archive/open', { title: L('選擇含有 workwall.sqlite3 的資料夾', 'Choose the folder containing workwall.sqlite3'), ...(extra || {}) });
    if (r.cancelled) return;
    await afterSwitch(r);
  } catch (e) {
    if (e.code === 'choose_archive' && e.info.choices) {
      const picked = await dialog(L('選擇資料庫', 'Choose an archive'), h('p', { text: e.message }),
        [{ label: L('取消', 'Cancel'), value: null }, ...e.info.choices.split('\n').map((p) => ({ label: p.split(/[\\/]/).slice(-2).join('\\'), value: p }))]);
      if (picked) await openArchive({ path: picked });
    } else if (e.code === 'upgrade_required' && e.info.path) {
      if (await confirmBox(L('需要升級資料庫', 'Archive upgrade needed'), upgradeText(), L('升級並開啟', 'Upgrade and open'))) await openArchive({ path: e.info.path, upgrade: true });
    } else if (e.code === 'picker_unavailable') {
      const path = await promptBox(L('開啟既有資料庫', 'Open archive'), L('貼上資料庫資料夾的完整路徑', 'Paste the full path of the archive folder'), '', L('開啟', 'Open'));
      if (path) await openArchive({ path: cleanPath(path) });
    } else toast(e.message, 'error');
  }
}
async function createArchive(elsewhere) {
  const name = await promptBox(L('建立新資料庫', 'Create archive'),
    elsewhere ? L('新資料庫的名稱（接著選擇要放在哪裡）', 'Name of the new archive (you choose where next)') : L('新資料庫的名稱。它會建立在程式的 Data 資料夾裡。', 'Name of the new archive. It is created in the program\'s Data folder.'),
    '', elsewhere ? L('下一步', 'Next') : L('建立', 'Create'));
  if (!name) return;
  try {
    const r = await api('/api/archive/create', { name, in_data: !elsewhere, title: L('選擇新資料庫的存放位置', 'Choose where to put the new archive') });
    if (r.cancelled) return;
    await afterSwitch(r);
  } catch (e) {
    if (e.code === 'picker_unavailable') {
      const path = await promptBox(L('建立新資料庫', 'Create archive'), L('貼上上層資料夾的完整路徑', 'Paste the full path of the parent folder'), '', L('建立', 'Create'));
      if (path) await guard(async () => { const next=await api('/api/archive/create', { name, parent: cleanPath(path) }); await afterSwitch(next); });
    } else toast(e.message, 'error');
  }
}
const upgradeText = () => L('這個資料庫是舊版格式。升級前會自動在資料庫的 backups 資料夾保存一份完整備份，卡片、分類、標籤與連結都會保留，原始檔案不會被動到。升級後，0.5.4 及更早的版本就不能再開啟它。',
  'This archive uses an older format. A complete backup is saved in its backups folder first; cards, categories, tags and links are kept and original files are untouched. After upgrading, version 0.5.4 and earlier cannot open it.');
async function switchTo(path) { await openArchive({ path }); }
async function loadArchives() { S.archives = await api('/api/archives'); }
// The name an archive is shown by: the one given in the program, else "Restored …" for a restored copy,
// else its folder name. The folder on disk is never renamed.
function archiveTitle(it) {
  if (it.demo) return L('示範資料庫', 'Demo archive');
  if (it.name) return it.name;
  if (it.restored) {
    const [d, t] = it.restored.at.split(' '), md = d.slice(5).replace('-', '/');
    return it.restored.kind === 'daily' ? L(`還原 · ${md} ${t} 的每日備份`, `Restored · daily backup of ${md} ${t}`)
      : L(`還原 · 完整備份（${md} ${t} 還原）`, `Restored · full backup (restored ${md} ${t})`);
  }
  return it.label;
}
async function renameArchive(it) {
  const name = await promptBox(L('重新命名資料庫', 'Rename archive'),
    L(`程式裡顯示的名稱（硬碟上的資料夾仍是 ${it.folder}）。留空就用資料夾名稱。`, `The name shown in the program (the folder stays ${it.folder}). Leave empty to use the folder name.`),
    it.name || (it.restored ? archiveTitle(it) : ''), L('儲存', 'Save'));
  if (name === null) return;
  await guard(async () => { S.archives = await api('/api/archive/rename', { path: it.path, name }); renderSettings(); });
}
async function deleteArchive(it) {
  const input = h('input', { class: 'input', type: 'text', autocomplete: 'off', 'aria-label': L('輸入「刪除」確認', 'Type delete to confirm') });
  const body = h('div', { class: 'stack' },
    h('p', { text: L(`把「${archiveTitle(it)}」（${it.cards ?? '?'} 張卡片）移到 Windows 的資源回收筒？裡面的卡片、分類、標籤、保存的副本和備份會一起移走；原始檔案不受影響。後悔的話可以從資源回收筒還原整個資料夾。`,
      `Move “${archiveTitle(it)}” (${it.cards ?? '?'} cards) to the Recycle Bin? Its cards, categories, tags, saved copies and backups go with it; original files are not touched. It can be restored from the Recycle Bin.`) }),
    h('div', { class: 'file-path', text: it.path }),
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: L('確認請輸入「刪除」', 'Type “delete” to confirm') }), input));
  const ok = await dialog(L('刪除資料庫', 'Delete archive'), body, [{ label: L('取消', 'Cancel'), value: null }, { label: L('移到資源回收筒', 'Move to Recycle Bin'), value: () => input.value, danger: true }]);
  if (ok === null) return;
  await guard(async () => { S.archives = await api('/api/archive/delete', { path: it.path, confirm: ok }); renderSettings(); toast(L('已移到資源回收筒。', 'Moved to the Recycle Bin.')); });
}
function archiveList() {
  const a = S.archives;
  if (!a) return h('p', { class: 'hint', text: L('讀取中…', 'Loading…') });
  const rows = a.items.map((it) => h('div', { class: 'file file-edit' + (it.current ? ' file-current' : '') },
    h('div', { class: 'file-main' },
      h('div', { class: 'watch-state' }, it.current ? h('span', { class: 'dot dot-on' }) : null,
        h('span', { text: archiveTitle(it) }),
        it.current ? h('span', { class: 'hint', text: L('· 目前開啟中', '· open now') }) : null,
        h('span', { class: 'hint', text: it.cards === null ? '' : L(`· ${it.cards} 張卡片`, `· ${it.cards} cards`) })),
      h('div', { class: 'file-path', text: it.path }),
      it.demo ? h('div', { class: 'hint', text: L('這份舊版示範資料庫在重建時會清除修改。', 'Rebuilding this older demo archive discards any changes.') }) : null),
    h('div', { class: 'file-actions' },
      it.current ? null : h('button', { class: 'btn', type: 'button', onclick: () => switchTo(it.path) }, L('切換到這個', 'Switch to this')),
      it.demo ? null : h('button', { class: 'btn', type: 'button', onclick: () => renameArchive(it) }, L('重新命名…', 'Rename…')),
      it.current || it.demo || !it.in_data ? null : h('button', { class: 'btn btn-danger-quiet', type: 'button', onclick: () => deleteArchive(it) }, L('刪除…', 'Delete…')))));
  return h('div', { class: 'files' }, rows.length ? rows : h('p', { class: 'hint', text: L('Data 資料夾裡還沒有資料庫。', 'No archives in the Data folder yet.') }));
}
async function afterSwitch(next) {
  if(!next?.archive || !next.generation)return;
  ++S.searchSeq; ++S.detailSeq; ++S.loadSeq;
  wallRequest?.abort();
  QuickPages.close(); TakeFiles.hide(); SearchSources.hide(); closeLayer();
  S.overview=next;
  Object.assign(S,{detailPending:false,anchor:null,imp:null,impPrompt:null,impPaste:'',impResults:null,
    editorAiPaste:'',watch:null,stale:false,wallQuery:'',cards:[]});
  Object.assign(S, { route: 'wall', stateFilter: 'all', wallSeen: false, query: '', detailId: null, detail: null, draft: null });
  S.selected.clear(); Object.assign(S.filters, { categories: [], uncategorized: false, tags: [], kinds: [], folders: [], date_from: '', date_to: '', sort: 'updated' });
  excerptCache.clear();
  await refresh(); toast(L('已開啟資料庫。', 'Archive opened.'));
}
function choice(label, options, current, onpick) {
  return h('div', { class: 'field' }, h('span', { class: 'field-label', text: label }),
    h('div', { class: 'segs' }, options.map(([value, text]) => h('button', { class: 'seg seg-text' + (current === value ? ' seg-on' : ''), type: 'button', onclick: () => onpick(value) }, text))));
}
async function loadBackups() { S.backups = await api('/api/backups'); }
async function loadIndex() { S.index = await api('/api/index'); }
function indexPanel() {
  const x = S.index;
  const body = !x ? [h('p', { class: 'hint', text: L('讀取中…', 'Loading…') })] : (() => {
    const c = x.counts, ok = (c.ok || 0) + (c.partial || 0);
    const rows = [
      [L('可搜尋', 'Searchable'), ok],
      [L('還在讀取', 'Still reading'), x.indexing.running ? x.indexing.total - x.indexing.done : 0],
      [L('檔案太大，略過', 'Too large, skipped'), c.too_large || 0],
      [L('讀取失敗', 'Could not read'), c.error || 0],
      [L('有密碼保護（讀不到內文）', 'Password-protected (text not readable)'), c.encrypted || 0],
      [L('沒有文字（掃描檔或純圖片 PDF）', 'No text (scanned or image-only PDF)'), c.no_text || 0],
      [L('目前找不到原檔（保留之前的內容）', 'Original missing (earlier text kept)'), c.missing || 0],
      [L('不支援的格式', 'Unsupported types'), c.unsupported || 0],
      [L('所在資料夾設定為「不讀內文」', 'In folders set to “text not read”'), c.skipped || 0],
    ];
    const mb = (n) => (n / 1048576 >= 10 ? Math.round(n / 1048576) : (n / 1048576).toFixed(1)) + ' MB';
    const whyNot = (d) => (d === 'data_trimmed' ? L('數字只收前 50 列', 'numbers: first 50 rows') : d === 'head' ? L('只讀目錄和開頭', 'contents and start') : '');
    return [
      h('p', { class: 'index-size' }, h('strong', { text: L('索引大小 ', 'Index size ') + mb(x.bytes || 0) }),
        h('span', { class: 'hint', text: L('　預設收錄文字和前 50 列的數字。Excel、CSV 和 TSV 可在附件的「更多」指定表格索引範圍。', '  The default keeps text and numbers from the first 50 rows. Excel, CSV and TSV support custom table indexing under More on the attachment.') })),
      h('table', { class: 'plain' }, rows.map(([k, v]) => h('tr', {}, h('td', { text: k }), h('td', { class: 'num', text: String(v) })))),
      (x.largest || []).length ? h('details', { class: 'rule-box' }, h('summary', { text: L('佔最多空間的檔案', 'Files taking the most space') }),
        h('ol', { class: 'index-largest' }, x.largest.map((f) => h('li', {}, h('span', { class: 'num', text: (f.chars / 1000).toFixed(f.chars < 10000 ? 1 : 0) + L(' 千字 ', 'k chars ') }),
          whyNot(f.detail) ? h('span', { class: 'hint', text: '（' + whyNot(f.detail) + '）' }) : null, h('span', { class: 'file-path', text: f.path }))))) : null,
      x.problems.length ? h('details', { class: 'rule-box' },
        h('summary', { text: L(`列出讀不到的檔案（${x.problems.length}${x.problems.length >= 50 ? '+' : ''}）`, `List the files that could not be read (${x.problems.length})`) }),
        h('ul', { class: 'problems' }, x.problems.map((pb) => h('li', {},
          h('span', { text: pb.detail === 'index_sheet_missing' ? L('指定工作表找不到或為空：', 'Selected sheet missing or empty: ')
            : ({ too_large: L('太大：', 'Too large: '), partial: L('只讀了前段：', 'Partly read: '), no_text: L('沒有文字：', 'No text: '), encrypted: L('有密碼保護：', 'Password-protected: ') })[pb.status] || L('無法讀取：', 'Could not read: ') }),
          h('span', { class: 'file-path', text: pb.path }))))) : null,
      h('p', { class: 'hint', text: L(`目前支援 ${x.types.join(' ')}。PDF 只讀得到文字型的，掃描檔裡的字讀不到；舊式 Office 檔（.doc .xls .ppt）不支援，請另存成新格式。內文索引存在資料庫資料夾的 content-index-2.sqlite3，是可隨時重建的衍生資料，不包含在備份裡。`, `Supported now: ${x.types.join(' ')}. Only text PDFs are read, not scanned ones; old Office formats (.doc .xls .ppt) are not supported, save them in the new format. The index lives in content-index-2.sqlite3 in the archive folder; it is derived data, rebuilt on demand, and not part of backups.`) }),
    ];
  })();
  return h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { text: L('附件內文搜尋', 'Searching inside files') }),
    h('button', { class: 'btn', type: 'button', onclick: async () => {
      if (!(await confirmBox(L('重新讀取所有附件', 'Read every file again'), L('清除內文索引，並在背景重新讀取所有附件。原始檔案只會被讀取。讀取完成前，搜尋可能找不到附件裡的文字。', 'Clears the index and reads every file again in the background. Originals are only read. Until it finishes, searches may miss text inside files.'), L('重新讀取', 'Read again')))) return;
      await guard(async () => { S.index = await api('/api/index/rebuild', {}); renderSettings(); toast(L('已開始重新讀取。', 'Reading again.')); });
    } }, L('重新讀取全部', 'Read all again'))), ...body);
}
async function loadRenders() { S.renders = await api('/api/renders'); }
function renderReason(reason) {
  const r = String(reason || '');
  if (r.startsWith('protected')) return L('PowerPoint 用「受保護的檢視」開啟了這份簡報', 'PowerPoint opened this deck in Protected View');
  if (r.startsWith('encrypted')) return L('有密碼保護或檔案損毀', 'Password-protected or damaged');
  if (r.startsWith('start:')) return L('無法啟動 PowerPoint（可能被公司設定限制）', 'PowerPoint could not be started (possibly blocked by policy)');
  if (r === 'timeout') return L('PowerPoint 太久沒有回應', 'PowerPoint did not respond in time');
  if (r === 'stopped') return L('背景程式中途停止', 'The background helper stopped');
  if (r.startsWith('open:')) return L('PowerPoint 打不開這份簡報', 'PowerPoint could not open this deck');
  if (r.startsWith('export:')) return L('PowerPoint 無法把投影片存成圖片', 'PowerPoint could not save the slide as a picture');
  return L('其他原因', 'Other reason');
}
function renderPanel() {
  const x = S.renders;
  const head = (btns) => h('div', { class: 'panel-head' }, h('h2', { text: L('簡報封面', 'Slide covers') }), btns);
  if (!x) return h('section', { class: 'panel' }, head(null), h('p', { class: 'hint', text: L('讀取中…', 'Loading…') }));
  const set = (enabled) => guard(async () => { S.renders = await api('/api/renders/settings', { enabled }); renderSettings();
    toast(enabled ? L('已開啟，會在背景慢慢產生。', 'On; covers are made in the background.') : L('已關閉。', 'Off.')); });
  if (!x.available) {
    return h('section', { class: 'panel' }, head(null),
      h('p', { class: 'hint', text: L('沒有偵測到 PowerPoint，簡報卡片會使用檔案內附的小預覽圖（如果有的話）。在裝有 PowerPoint 的電腦上開啟，就能用第一張投影片當封面。', 'PowerPoint was not found, so deck cards use the small preview stored in the file, if any. On a PC with PowerPoint, the first slide can be used as the cover.') }),
      x.done ? h('p', { class: 'hint', text: L(`之前產生的 ${x.done} 張封面仍然會顯示。`, `${x.done} covers made earlier are still shown.`) }) : null);
  }
  const r = x.rendering;
  const rows = [[L('已產生', 'Made'), x.done], [L('還在產生', 'In progress'), r.running ? r.total - r.done : 0], [L('無法產生', 'Could not make'), x.failed], [L('佔用空間', 'Disk space'), sizeText(x.bytes)]];
  return h('section', { class: 'panel' },
    head(h('div', { class: 'inline' },
      h('div', { class: 'segs', role: 'group' },
        h('button', { class: 'seg seg-text' + (x.enabled ? ' seg-on' : ''), type: 'button', 'aria-pressed': String(x.enabled), onclick: () => set(true) }, L('開啟', 'On')),
        h('button', { class: 'seg seg-text' + (!x.enabled ? ' seg-on' : ''), type: 'button', 'aria-pressed': String(!x.enabled), onclick: () => set(false) }, L('關閉', 'Off'))),
      h('button', { class: 'btn', type: 'button', onclick: async () => {
        if (!(await confirmBox(L('重新產生封面', 'Make covers again'), L('刪除已產生的封面圖片，再從頭產生一次。原始簡報只會以唯讀方式開啟。', 'Deletes the cover images made so far and makes them again. Decks are only opened read-only.'), L('重新產生', 'Make again')))) return;
        await guard(async () => { S.renders = await api('/api/renders/clear', {}); renderSettings(); });
      } }, L('重新產生', 'Make again')))),
    h('p', { class: 'hint', text: L('偵測到 PowerPoint。開啟後，程式會在背景用 PowerPoint 以唯讀方式開啟簡報、把第一張投影片存成封面圖；原始檔案不會被修改。PowerPoint 已經開著的話會借用它，不會關掉你的視窗。有密碼的簡報會略過。', 'PowerPoint was found. When on, the program opens each deck read-only in PowerPoint in the background and saves the first slide as the cover; originals are never changed. An open PowerPoint is borrowed, not closed. Password-protected decks are skipped.') }),
    x.stalled ? h('p', { class: 'warn', text: L('PowerPoint 太久沒有回應，已暫停產生封面（可能有對話框在等你按）。處理後按「開啟」繼續。', 'PowerPoint stopped responding, so cover making is paused (a dialog may be waiting). Press On to continue.') }) : null,
    h('table', { class: 'plain' }, rows.map(([k, v]) => h('tr', {}, h('td', { text: k }), h('td', { class: 'num', text: String(v) })))),
    (x.failures || []).length ? h('div', { class: 'stack' },
      h('div', { class: 'inline' }, h('strong', { text: L('無法產生的原因', 'Why some could not be made') }),
        h('button', { class: 'btn btn-small', type: 'button', onclick: () => guard(async () => { S.renders = await api('/api/renders/retry', {}); renderSettings(); toast(L('會再試一次。', 'Trying again.')); }) }, L('重試失敗的', 'Retry failed ones'))),
      h('ul', { class: 'problems' }, x.failures.slice(0, 20).map((f) => h('li', {},
        h('span', { text: renderReason(f.reason) }), f.path ? h('span', { class: 'file-path', text: f.path }) : null,
        h('span', { class: 'hint', text: f.reason })))),
      x.failures.some((f) => f.reason.startsWith('protected')) ? h('p', { class: 'hint', text: L('「受保護的檢視」：從網路、Email、Teams 或聊天軟體下載的簡報，PowerPoint 會用受保護的檢視開啟，程式不會繞過這個保護。如果你確定檔案可信：在檔案總管對它按右鍵 →「內容」→ 勾選最下面的「解除封鎖」→ 確定，再按「重試失敗的」。或者在卡片按「更多操作」→「設定封面圖片…」自己選一張圖。', '“Protected View”: decks downloaded from the internet, e-mail, Teams or chat open in Protected View, and the program does not get around that. If you trust the file: right-click it in File Explorer → Properties → tick “Unblock” → OK, then press Retry. Or set a cover picture yourself from the card’s More menu.') }) : null) : null,
    h('p', { class: 'hint', text: L(`封面圖存在資料庫資料夾的 covers-cache，是可以隨時刪掉重建的衍生資料，不包含在備份裡。`, `Cover images live in covers-cache in the archive folder; derived data you can delete any time, not part of backups.`) }));
}

async function setKeep(keep) {
  const c = S.detail;
  if (keep && !(await confirmBox(L('保存副本', 'Keep copies'),
    L('把這張卡片的附件複製一份存進資料庫資料夾（vault）。之後原檔被改過，會再多存一個版本；原檔被刪除或搬走時，仍可開啟保存的副本。相同內容只會存一份。原始檔案只會被讀取。會佔用資料庫所在磁碟的空間；超過 1 GB 的檔案不會複製。', 'Copies this card’s files into the archive folder (vault). When an original changes, another version is saved; if it is deleted or moved, the saved copy still opens. Identical content is stored once. Originals are only read. Uses space on the archive’s drive; files over 1 GB are not copied.'),
    L('開始保存', 'Start keeping')))) return;
  await guard(async () => {
    S.detail = (await api('/api/card/keep', { id: c.id, keep })).card;
    renderDetail();
    toast(keep ? L('已開啟，副本會在背景存好。', 'On; copies are saved in the background.') : L('已停止。已經保存的副本會留著。', 'Stopped. Copies already saved are kept.'));
    if (keep) setTimeout(() => { if (S.detailId === c.id) showCard(c.id); }, 4000);
  });
}
async function openVersion(att, v) {
  await guard(async () => { await api('/api/version/open', { sha: v.sha256, name: att.name }); toast(L('已開啟唯讀副本。在副本上的修改不會存回資料庫，需要的話請「另存」。', 'Opened a read-only copy. Edits are not saved back; use Save a copy if needed.')); });
}
async function saveVersion(att, v) {
  try {
    const r = await api('/api/version/save', { sha: v.sha256, name: att.name, title: L('要把副本存到哪個資料夾？', 'Save the copy to which folder?') });
    if (!r.cancelled) toast(L('已另存：', 'Saved: ') + r.path);
  } catch (e) {
    if (e.code !== 'picker_unavailable') { toast(e.message, 'error'); return; }
    const path = await promptBox(L('另存副本', 'Save a copy'), L('貼上資料夾的完整路徑', 'Paste the full path of the folder'), '', L('存檔', 'Save'));
    if (path) await guard(async () => { const r = await api('/api/version/save', { sha: v.sha256, name: att.name, dest: cleanPath(path) }); toast(L('已另存：', 'Saved: ') + r.path); });
  }
}
async function versionsDialog(att) {
  const rows = att.versions.map((v, i) => h('tr', {},
    h('td', { text: i === 0 ? L('最新', 'Latest') : String(att.versions.length - i).padStart(2, '0') }),
    h('td', { text: stamp(v.captured_at) }), h('td', { class: 'num', text: sizeText(v.size) }),
    h('td', {}, h('div', { class: 'inline' },
      h('button', { class: 'btn', type: 'button', onclick: () => openVersion(att, v) }, L('開啟', 'Open')),
      h('button', { class: 'btn', type: 'button', onclick: () => saveVersion(att, v) }, L('另存…', 'Save a copy…'))))));
  await dialog(L('保存的版本', 'Saved versions'), h('div', { class: 'stack' },
    h('div', { class: 'file-path', text: att.path }),
    h('p', { class: 'hint', text: L('時間是程式存下這個版本的時間。開啟的是唯讀的暫存副本；原始檔案與保存的副本都不會被改動。', 'Times are when each version was saved. Opening uses a read-only temporary copy; neither the original nor the saved copy changes.') }),
    h('table', { class: 'plain' }, h('tr', {}, h('th', { text: L('版本', 'Version') }), h('th', { text: L('保存時間', 'Saved') }), h('th', { text: L('大小', 'Size') }), h('th', {})), rows)),
  [{ label: L('關閉', 'Close'), value: true }], { wide: true });
}
async function loadVault() { S.vaultInfo = await api('/api/vault'); }
function vaultPanel() {
  const v = S.vaultInfo;
  const head = h('div', { class: 'panel-head' }, h('h2', { text: L('保存的副本', 'Saved copies') }),
    v && v.files ? h('button', { class: 'btn', type: 'button', onclick: async () => {
      if (!(await confirmBox(L('清理副本', 'Clean up copies'), L('只清除工作牆和「最近刪除」都沒有引用的副本。', 'Removes copies no longer referenced by any card, including in Recently deleted.'), L('清理', 'Clean up')))) return;
      await guard(async () => { const r = await api('/api/vault/clean', {}); S.vaultInfo = r; renderSettings(); toast(L(`已清理 ${r.removed} 份，釋出 ${sizeText(r.freed)}。`, `Removed ${r.removed}, freed ${sizeText(r.freed)}.`)); });
    } }, L('清理不再使用的副本', 'Clean up unused copies')) : null);
  if (!v) return h('section', { class: 'panel' }, head, h('p', { class: 'hint', text: L('讀取中…', 'Loading…') }));
  return h('section', { class: 'panel' }, head,
    h('p', { class: 'hint', text: L('在卡片詳情的「更多操作」選「保存副本」，或在監看資料夾的「收錄方式」勾選，程式就會把附件複製一份存進資料庫。原檔被改過時會再多存一個版本，原檔不見時仍可打開副本。相同內容只存一份。完整備份會包含這些副本。', 'Choose Keep copies under More actions on a card, or tick it in a watched folder’s defaults, and files are copied into the archive. A changed original adds a version; a missing one can still be opened from its copy. Identical content is stored once. Full backups include these copies.') }),
    h('table', { class: 'plain' },
      h('tr', {}, h('td', { text: L('保存中的檔案', 'Files being kept') }), h('td', { class: 'num', text: String(v.kept_files) })),
      h('tr', {}, h('td', { text: L('副本（不重複的內容）', 'Copies (distinct contents)') }), h('td', { class: 'num', text: String(v.files) })),
      h('tr', {}, h('td', { text: L('佔用空間', 'Disk space') }), h('td', { class: 'num', text: sizeText(v.bytes) }))),
    v.last && (v.last.too_large || v.last.unavailable) ? h('p', { class: 'warn', text: L(`最近一次檢查：${v.last.too_large} 份檔案超過 1 GB 沒有複製，${v.last.unavailable} 份目前找不到。`, `Last check: ${v.last.too_large} files over 1 GB not copied, ${v.last.unavailable} not found.`) }) : null);
}

async function loadFull() { S.full = await api('/api/fullbackup'); }
function fullBackupPanel() {
  const f = S.full, last = f && f.last;
  const make = () => guard(async () => {
    let r;
    try { r = await api('/api/fullbackup/create', { title: L('選擇完整備份要存放的資料夾（建議外接硬碟或另一顆磁碟）', 'Choose where to save the full backup (another drive is best)') }); }
    catch (e) {
      if (e.code !== 'picker_unavailable') throw e;
      const path = await promptBox(L('完整備份', 'Full backup'), L('貼上要存放備份的資料夾完整路徑', 'Paste the full path of the folder to save into'), '', L('備份', 'Back up'));
      if (!path) return;
      r = await api('/api/fullbackup/create', { dest: cleanPath(path) });
    }
    if (r.cancelled) return;
    S.full = r.status; renderSettings();
    await dialog(L('完整備份完成', 'Full backup saved'), h('div', { class: 'stack' },
      h('p', { text: L(`${r.cards} 張卡片，${sizeText(r.size)}。`, `${r.cards} cards, ${sizeText(r.size)}.`) }),
      h('div', { class: 'file-path', text: r.path }),
      r.dropped_files ? h('p', { text: L('已收錄 ' + r.dropped_files + ' 份代存檔案。', 'Included ' + r.dropped_files + ' files stored by EA.') }) : null,
      r.vault_missing ? h('p', { class: 'warn', text: L(`有 ${r.vault_missing} 份保存的副本在電腦上已經找不到，這份備份沒有它們：`, `${r.vault_missing} saved copies are no longer on this PC, so this backup does not have them: `) + (r.vault_missing_files || []).slice(0, 10).join('、') + ((r.vault_missing_files || []).length > 10 ? '…' : '') }) : null,
      r.dropped_missing ? h('p', { class: 'warn', text: L('有 ' + r.dropped_missing + ' 份代存檔案目前無法讀取，備份中僅有連結。', r.dropped_missing + ' files stored by EA were unreadable. The backup has their links.') }) : null,
      r.inside_archive ? h('p', { class: 'warn', text: L('這份備份放在資料庫自己的資料夾裡；電腦壞掉時會一起不見，建議另外複製到別的地方。', 'This backup sits inside the archive folder and would be lost with it; copy it somewhere else too.') }) : null),
    [{ label: L('好', 'OK'), value: true, primary: true }]);
  });
  const restore = async () => {
    let checked;
    try { checked = await api('/api/restore/check', { title: L('選擇完整備份檔（EngineeringArchive-backup-….zip）', 'Choose a full backup (EngineeringArchive-backup-….zip)') }); }
    catch (e) {
      if (e.code === 'picker_unavailable') {
        const path = await promptBox(L('從備份還原', 'Restore'), L('貼上備份檔的完整路徑', 'Paste the full path of the backup file'), '', L('檢查', 'Check'));
        if (path) { try { checked = await api('/api/restore/check', { path: cleanPath(path) }); } catch (e2) { toast(e2.message, 'error'); return; } }
      } else { toast(e.message, 'error'); return; }
    }
    if (!checked || checked.cancelled) return;
    const m = checked.manifest;
    const ok = await confirmBox(L('從備份還原', 'Restore from backup'),
      L(`備份時間 ${stamp(m.created)}，${m.cards} 張卡片` + (m.vault_files ? `、${m.vault_files} 份保存的副本` : '') + `。會在 Data 資料夾建立一個新的資料庫「Restored-…」並開啟它。目前的資料庫完全不會被改動，之後可以在「資料庫」切換回來。`,
        `Made ${stamp(m.created)}, ${m.cards} cards` + (m.vault_files ? `, ${m.vault_files} saved copies` : '') + `. A new archive “Restored-…” is created in the Data folder and opened. The current archive is not changed at all; you can switch back under Archives.`)
        + (m.vault_missing ? L(`\n注意：備份時就有 ${m.vault_missing} 份保存的副本已經不在，還原後也不會有。`, `\nNote: ${m.vault_missing} saved copies were already gone when this backup was made and will not be restored.`) : ''),
      L('還原成新的資料庫', 'Restore as a new archive'));
    if (!ok) return;
    let r;
    try { r = await api('/api/restore/apply', { path: checked.path }); } catch (e) { toast(e.message, 'error'); return; }
    await openArchive({ path: r.folder });
    toast(L('已還原並開啟。', 'Restored and opened.'));
  };
  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', { text: L('完整備份與還原', 'Full backup and restore') }),
      h('div', { class: 'inline' },
        h('button', { class: 'btn', type: 'button', onclick: restore }, L('從備份還原…', 'Restore…')),
        h('button', { class: 'btn btn-ink', type: 'button', onclick: make }, L('完整備份…', 'Full backup…')))),
    h('p', { class: 'hint', text: L('完整備份會將資料庫、保存副本和 EA 代存的附件存成一個 ZIP。標示「僅連結」的附件會保留原路徑。還原會建立新資料庫，自動重建內文索引。', 'A full backup puts the archive, saved copies and files stored by EA into one ZIP. Attachments marked Link only keep their original paths. Restore creates a new archive and rebuilds its text index.') }),
    !f ? h('p', { class: 'hint', text: L('讀取中…', 'Loading…') })
      : last ? h('p', { class: 'd-text', text: L(`最近一次：${stamp(last.at)}，${last.cards} 張卡片，${sizeText(last.size)}`, `Last: ${stamp(last.at)}, ${last.cards} cards, ${sizeText(last.size)}`) })
      : h('p', { class: 'warn', text: L('還沒有做過完整備份。', 'No full backup yet.') }),
    last ? h('div', { class: 'file-path', text: last.path }) : null);
}
function duplicatesPanel() {
  const d = S.dups;
  const load = () => guard(async () => { S.dups = await api('/api/duplicates'); renderSettings(); });
  const head = h('div', { class: 'panel-head' }, h('h2', { text: L('重複的檔案', 'Duplicate files') }),
    h('button', { class: 'btn', type: 'button', onclick: load }, d ? L('重新找', 'Look again') : L('找出重複', 'Find duplicates')));
  const intro = h('p', { class: 'hint', text: L('找出內容完全相同、卻被連結了不只一次的檔案（例如同一份檔案在兩個資料夾各有一份）。只是列出來，不會刪除或合併任何東西；要整理的話，點卡片名稱過去處理。', 'Lists files with identical content that are linked more than once — the same file in two folders, say. Nothing is deleted or merged; click a card to deal with it.') });
  if (!d) return h('section', { class: 'panel' }, head, intro);
  if (!d.count) return h('section', { class: 'panel' }, head, intro, h('p', { class: 'd-text', text: L('沒有重複的檔案。', 'No duplicates.') }));
  return h('section', { class: 'panel' }, head, intro,
    h('p', { class: 'd-text', text: L(`${d.count} 組重複，多佔約 ${sizeText(d.extra_bytes)}。`, `${d.count} groups, about ${sizeText(d.extra_bytes)} extra.`) }),
    h('div', { class: 'rows' }, d.groups.slice(0, 30).map((g) => h('div', { class: 'dup-group' },
      h('div', { class: 'micro', text: sizeText(g.size) + ' · ' + g.sha256.slice(0, 12) }),
      g.items.map((it) => h('div', { class: 'dup-item' },
        h('button', { class: 'link', type: 'button', onclick: () => { go('wall'); setTimeout(() => showCard(it.card), 50); } }, it.title),
        h('span', { class: 'file-path', text: it.path })))))),
    d.count > 30 ? h('p', { class: 'hint', text: L(`只列出最大的 30 組。`, 'Showing the 30 largest groups.') }) : null);
}

// A database backup is restored into a new archive folder, never over the current one.
async function restoreBackup(it) {
  if (!(await confirmBox(L('還原成新的資料庫', 'Restore as a new archive'),
    L(`把 ${stamp(it.at)} 的備份另外建成一個新的資料庫並打開。現在這個資料庫完全不會被改動，之後可以在「設定」→「資料庫」切換回來。保存的副本不在這種備份裡（要連副本一起，請用完整備份）；封面和內文索引會自動重建。`,
      `The backup from ${stamp(it.at)} becomes a new archive, which is opened. The current archive is not changed; switch back under Settings → Archive. Kept copies are not in these backups (use Full backup for those); covers and the text index rebuild by themselves.`),
    L('建立並開啟', 'Create and open')))) return;
  await guard(async () => {
    const r = await api('/api/backup/restore', { name: it.name });
    await openArchive({ path: r.folder });
    toast(L('已開啟還原的資料庫：', 'Opened the restored archive: ') + r.folder);
  });
}
function backupList() {
  const b = S.backups;
  if (!b) return h('p', { class: 'hint', text: L('讀取中…', 'Loading…') });
  if (!b.items.length) return h('p', { class: 'warn', text: L('還沒有任何備份。', 'No backups yet.') });
  const latest = localDate(b.items[0].at), days = latest ? Math.floor((Date.now() - latest.getTime()) / 86400000) : 0;
  return h('div', { class: 'stack' },
    b.error ? h('p', { class: 'warn', text: L('今天的自動備份沒有成功：', 'Today’s automatic backup failed: ') + b.error }) : null,
    days >= 7 ? h('p', { class: 'warn', text: L(`最近一次備份是 ${days} 天前。`, `The last backup was ${days} days ago.`) }) : null,
    h('table', { class: 'plain' }, h('tr', {}, h('th', { text: L('時間', 'Time') }), h('th', { text: L('方式', 'Kind') }), h('th', { text: L('大小', 'Size') }), h('th', { text: L('檔名', 'File') }), h('th', {})),
      b.items.slice(0, 8).map((it) => h('tr', {}, h('td', { text: stamp(it.at) }), h('td', { text: it.auto ? L('每日自動', 'daily') : L('手動', 'by hand') }),
        h('td', { text: sizeText(it.size) }), h('td', { class: 'file-path', text: it.name }),
        h('td', {}, h('button', { class: 'link', type: 'button', onclick: () => restoreBackup(it) }, L('還原成新的資料庫…', 'Restore as new…')))))),
    b.count > 8 ? h('p', { class: 'hint', text: L(`共 ${b.count} 份，只列出最新 8 份。`, `${b.count} in total; showing the newest 8.`) }) : null);
}
// ---------------------------------------------------------------- updating from a release zip
function updatePanel() {
  const u = S.update;
  const head = h('div', { class: 'panel-head' }, h('h2', { text: L('更新程式', 'Updating') }),
    u && u.installed ? h('button', { class: 'btn btn-ink', type: 'button', onclick: () => updateFromZip() }, L('從 zip 更新…', 'Update from a zip…')) : null);
  if (!u) return h('section', { class: 'panel' }, head, h('p', { class: 'hint', text: L('讀取中…', 'Loading…') }));
  return h('section', { class: 'panel' }, head,
    u.pending ? h('div', { class: 'watch-overlap' }, h('span', { text: L(`${u.pending.version} 已經準備好，關閉程式再打開時會自動套用。`, `${u.pending.version} is ready and will be applied the next time the program starts.`) }),
      h('button', { class: 'btn btn-small btn-ink', type: 'button', onclick: () => applyUpdate(u.pending.version) }, L('現在更新並重新開啟', 'Update and restart now')),
      h('button', { class: 'btn btn-small', type: 'button', onclick: () => guard(async () => { S.update = await api('/api/update/cancel', {}); renderSettings(); }) }, L('取消', 'Cancel'))) : null,
    h('p', { class: 'hint', text: u.installed
      ? L('選你拿到的新版 zip，程式會先檢查，再自動換掉 app 資料夾並重新開啟。Data（你的資料）完全不會動；舊版會留在 app-previous，萬一新版有問題，把資料夾名稱換回來就能回到舊版。不需要網路。',
        'Pick the new release zip: it is checked, the app folder is replaced and the program restarts. Data (your archive) is never touched; the old version stays in app-previous, so going back is a folder rename. No network needed.')
      : L('這份程式不是從 zip 安裝的（例如開發中的版本），請照 README 手動更新。', 'This copy was not installed from a zip (a development copy, for example); update it by hand as the README says.') }));
}
async function updateFromZip() {
  let info;
  try { info = await api('/api/update/check', { title: L('選擇新版的 zip', 'Choose the release zip') }); }
  catch (e) { toast(e.message, 'error'); return; }
  if (info.cancelled) return;
  const warn = info.same ? L('這和目前是同一個版本。', 'This is the version already installed.')
    : !info.newer ? L(`這是比目前（${info.current}）舊的版本。舊版如果打不開較新格式的資料庫，會提醒你。`, `This is older than the installed ${info.current}. If it cannot open a newer archive format, it will say so.`) : '';
  const ok = await dialog(L('更新程式', 'Update'), h('div', { class: 'stack' },
    h('p', { text: `${info.current} → ${info.version}` }),
    warn ? h('p', { class: 'warn', text: warn }) : null,
    h('p', { class: 'hint', text: L('程式會關閉、換上新版後自動重新開啟，大約十幾秒。這個視窗會失去連線，可以直接關掉。', 'The program closes, switches to the new version and starts again in about ten seconds. This window loses its connection; just close it.') })),
  [{ label: L('取消', 'Cancel'), value: false }, { label: L('更新並重新開啟', 'Update and restart'), value: true, primary: true }]);
  if (!ok) return;
  await guard(async () => { S.update = await api('/api/update/stage', { path: info.path }); await applyUpdate(info.version); });
}
async function applyUpdate(version) {
  await guard(async () => {
    await api('/api/update/apply', {});
    fill(document.body, h('div', { class: 'updating' }, h('h1', { text: L('正在更新到 ', 'Updating to ') + version + '…' }),
      h('p', { text: L('新版會自動開啟新的視窗；這個視窗可以關掉了。', 'The new version opens in a new window; you can close this one.') })));
    setTimeout(() => { try { window.close(); } catch (_) { /* not ours to close */ } }, 1500);
  });
}

// ---------------------------------------------------------------- reporting a problem
async function diagnosticsDialog() {
  let masked = true, text = '';
  const area = h('textarea', { class: 'input area diag-text', rows: '16', readonly: true, 'aria-label': L('診斷資訊內容', 'Report contents') });
  const load = async () => {
    area.value = L('產生中…', 'Making the report…');
    try { text = (await api('/api/diagnostics?' + new URLSearchParams({ masked: masked ? '1' : '0' }))).text; area.value = text; }
    catch (e) { area.value = e.message; }
  };
  const body = h('div', { class: 'stack' },
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { masked = e.target.checked; load(); } }),
      h('span', { text: L('把檔名、資料夾、分類、標籤和規則關鍵字換成代號（建議從公司傳出時勾選）', 'Replace file, folder, category, tag and rule names by codes (recommended when sending from work)') })),
    h('p', { class: 'hint', text: L('下面就是會傳出去的全部內容，可以先看過。', 'Below is everything the report contains; have a look first.') }), area);
  load();
  const how = await dialog(L('診斷資訊', 'Diagnostics report'), body,
    [{ label: L('關閉', 'Close'), value: null }, { label: L('複製', 'Copy'), value: 'copy' }, { label: L('存成檔案', 'Save as a file'), value: 'save', primary: true }], { wide: true });
  if (how === 'copy') {
    if (await copyText(text)) toast(L('已複製，可以直接貼到對話裡。', 'Copied; paste it into your message.'));
    else toast(L('沒辦法複製，請改用「存成檔案」。', 'Could not copy; use Save as a file.'), 'error');
  } else if (how === 'save') {
    await guard(async () => { const r = await api('/api/diagnostics/save', { masked }); toast(L('已存成檔案（已打開所在資料夾）：', 'Saved (folder opened): ') + r.path); });
  }
}

// ---------------------------------------------------------------- starting out
function onboarding() {
  const o = S.overview, hasCats = (o.categories || []).length > 0, hasWatch = ((o.scan || {}).roots || 0) > 0;
  const step = (no, done, title, text, button) => h('div', { class: 'start-step' + (done ? ' start-done' : '') },
    h('div', { class: 'start-no' }, done ? '✓' : no),
    h('div', { class: 'start-body' }, h('strong', { text: title }), h('span', { class: 'hint', text })),
    button);
  return h('div', { class: 'start' },
    h('div', { class: 'start-head' }, h('div', { class: 'micro eyebrow' }, h('span', { class: 'hatch-mark' }), 'GETTING STARTED'),
      h('h2', { text: L('從這裡開始', 'Start here') }),
      h('p', { class: 'hint', text: L('這個資料庫還是空的。照順序做，或挑你需要的；每一步之後都可以再改。', 'This archive is still empty. Go in order or pick what you need; everything can be changed later.') })),
    step('01', hasCats, L('建立分類', 'Set up categories'),
      hasCats ? L(`已經有 ${o.categories.length} 個分類，顯示在左側欄。`, `${o.categories.length} categories so far, listed in the sidebar.`)
        : L('分類是工作牆的主要目錄。可以先套用一組常用的分類，勾掉不要的、改成你習慣的名字。', 'Categories are the main index of the wall. Start from a common set; untick or rename as you like.'),
      h('button', { class: 'btn' + (hasCats ? '' : ' btn-primary'), type: 'button', onclick: () => presetDialog() }, hasCats ? L('再加幾個…', 'Add more…') : L('套用預設分類…', 'Use starter categories…'))),
    step('02', hasWatch, L('加入監看資料夾', 'Watch a folder'),
      L('選放原始文件的資料夾（例如專案共用資料夾）。新檔案會自動變成收件匣的卡片，原檔不會被移動或修改。', 'Pick the folder where your documents live. New files become inbox cards automatically; originals are never moved or changed.'),
      h('button', { class: 'btn', type: 'button', onclick: () => go('watch') }, L('監看來源…', 'Watched folders…'))),
    step('03', false, L('讓 AI 寫摘要', 'Let an AI write the summaries'),
      L('把收件匣的檔案交給 Copilot，用提供的提示詞產生 JSON，再匯入；一次可以整理一大批。', 'Give the inbox files to Copilot with the provided prompt, then import the JSON it returns — a whole batch at once.'),
      h('button', { class: 'btn', type: 'button', onclick: () => go('import') }, L('AI 匯入…', 'AI import…'))),
    step('04', false, L('或者手動新增一張', 'Or add one by hand'),
      L('選檔案、寫幾句摘要和標籤就好，每一欄都可以留空。', 'Choose files, add a line or two and some tags; every field is optional.'),
      h('button', { class: 'btn', type: 'button', onclick: () => openEditor(null) }, L('新增內容…', 'Add content…'))),
    h('p', { class: 'hint start-foot', text: L('雙擊 EngineeringArchive.exe 即可開啟 EA。若使用舊版更新的資料夾沒有此檔，也可用 Launch_Windows.cmd。', 'Double-click EngineeringArchive.exe to open EA. If an updated installation has no EXE, use Launch_Windows.cmd.') }));
}
async function presetDialog() {
  const data = await guard(() => api('/api/presets'));
  if (!data) return;
  const rows = data.categories.map((c) => {
    const box = h('input', { type: 'checkbox', checked: !c.exists, disabled: c.exists, 'aria-label': c.name });
    const name = h('input', { class: 'input', type: 'text', value: c.name, disabled: c.exists, maxlength: '80', 'aria-label': L('分類名稱', 'Category name') });
    name.addEventListener('input', () => { box.checked = !!name.value.trim(); });
    return { box, name, node: h('div', { class: 'preset-row' + (c.exists ? ' preset-have' : '') }, box,
      h('div', { class: 'preset-main' }, name, h('span', { class: 'hint', text: c.exists ? L('已經有了', 'Already exists') : L(c.hint, c.hint_en) }))) };
  });
  const extra = h('input', { class: 'input', type: 'text', placeholder: L('其他分類，用「、」或逗號分開（可留空）', 'More categories, separated by commas (optional)') });
  const body = h('div', { class: 'rows' },
    h('p', { class: 'hint', text: L('勾選要建立的分類，名稱可以直接改。之後也能在「分類與標籤」改名、排序或刪除；不會動到任何卡片。', 'Tick the ones to create; names are editable. You can rename, reorder or delete them later under Categories & tags; no card is touched.') }),
    rows.map((r) => r.node), extra);
  const names = await dialog(L('套用預設分類', 'Starter categories'), body, [
    { label: L('取消', 'Cancel'), value: null },
    { label: L('建立勾選的分類', 'Create ticked'), primary: true, value: () => [
      ...rows.filter((r) => r.box.checked && !r.box.disabled && r.name.value.trim()).map((r) => r.name.value.trim()),
      ...extra.value.split(/[、,，;；\n]/).map((x) => x.trim()).filter(Boolean)] },
  ], { wide: true });
  if (!names) return;
  if (!names.length) { toast(L('沒有勾選任何分類。', 'Nothing ticked.')); return; }
  const r = await guard(() => api('/api/presets/apply', { categories: names }));
  if (!r) return;
  toast(L(`已建立 ${r.created.length} 個分類` + (r.skipped.length ? `，${r.skipped.length} 個原本就有` : '') + '。',
    `${r.created.length} created` + (r.skipped.length ? `, ${r.skipped.length} already existed` : '') + '.'));
  await loadOverview();
  if (S.route === 'vocab') S.vocab = await api('/api/vocabulary');
  renderAll();
}

// ---------------------------------------------------------------- the settings page and archive setup
// Switching the visual style must not rebuild the entire settings page.
function displaySettings() {
  return h('section', { class: 'panel', id:'display-settings' }, h('div', { class: 'panel-head' }, h('h2', { text: L('顯示', 'Display') })),
        Studio.settingsEntry(),
        h('div', { class: 'field' }, h('span', { class: 'field-label', text: L('快速套用', 'Quick presets') }),
          h('div', { class: 'inline wrap' },
            [
              [L('紙境（淺色）', 'Paperwork (Light)'), 'light', 'paper', 'paper'],
              [L('紙境（深色）', 'Paperwork (Dark)'), 'dark', 'paper', 'paper'],
              [L('經典標準（淺色）', 'Classic Standard (Light)'), 'light', 'orange', 'standard'],
              [L('腥紅漫畫（深色）', 'Crimson Comic (Dark)'), 'dark', 'blackred', 'phantom'],
              [L('蔚藍深潛（深色）', 'Abyssal Glass (Dark)'), 'dark', 'reload', 'reload'],
              [L('淺海玻璃（淺色）', 'Abyssal Glass (Light)'), 'light', 'reload', 'reload'],
              [L('復古訊號（深色）', 'Retro Broadcast (Dark)'), 'dark', 'revival', 'revival'],
              [L('晴空映象（淺色）', 'Retro Broadcast (Light)'), 'light', 'revival', 'revival'],
              [L('翠蝕石碑（深色）', 'Viridian Monolith (Dark)'), 'dark', 'viridian', 'viridian'],
              [L('碑影白晝（淺色）', 'Viridian Monolith (Light)'), 'light', 'viridian', 'viridian'],
              [L('星浮貓耳・星夜粉（深色）', 'Starlight Neko (Dark)'), 'dark', 'neko', 'neko'],
              [L('星浮貓耳・草莓奶（淺色）', 'Starlight Neko (Light)'), 'light', 'neko', 'neko'],
              [L('高壓終端・黑曜霓虹（深色）', 'Voltage Terminal (Dark)'), 'dark', 'cyberpunk', 'cyberpunk'],
              [L('高壓終端・白晝戰術（淺色）', 'Voltage Terminal (Light)'), 'light', 'cyberpunk', 'cyberpunk'],
            ].map(([label, th, pa, st]) => h('button', {
              class: 'btn btn-small' + (S.theme === th && S.palette === pa && S.style === st ? ' btn-primary' : ''),
              type: 'button',
              onclick: () => Studio.change({theme: th, palette: pa, style: st}),
            }, label)))),
        choice(L('語言', 'Language'), [['zh-TW', '繁體中文'], ['zh-CN', '简体中文'], ['en', 'English']], S.lang, async (v) => { S.lang = v; applyChrome(); renderAll(); guard(() => api('/api/settings', { language: v })); }),
        choice(L('外觀', 'Appearance'), [['light', L('淺色', 'Light')], ['warm', L('暖色淺', 'Warm light')], ['dark', L('深色', 'Dark')], ['warmdark', L('暖色深', 'Warm dark')]], S.theme, (v) => Studio.change({theme: v})),
        choice(L('配色', 'Colours'), [['orange', L('橘色（預設）', 'Orange (default)')], ['blackred', L('黑紅', 'Black-red')], ['reload', L('蔚藍深潛', 'Abyssal cyan')], ['revival', L('復古訊號', 'Broadcast yellow')], ['viridian', L('翠蝕石碑', 'Viridian')], ['neko', L('星浮櫻粉', 'Sakura Neko')], ['cyberpunk', L('高壓終端', 'Voltage cyan')], ['yellow', L('工業黃', 'Industrial yellow')],
          ['paper', L('赤陶墨', 'Terracotta')], ['cobalt', L('鈷藍', 'Cobalt')], ['teal', L('青綠', 'Teal')]], S.palette || 'orange',
          (v) => Studio.change({palette: v})),
        choice(L('風格', 'Style'), [['paper', L('紙境', 'Paperwork')], ['standard', L('標準', 'Standard')], ['slash', L('斜鋒', 'Slash')], ['phantom', L('腥紅漫畫', 'Crimson Comic')], ['reload', L('蔚藍深潛', 'Abyssal Glass')], ['revival', L('復古訊號', 'Retro Broadcast')], ['viridian', L('翠蝕石碑', 'Viridian Monolith')], ['neko', L('星浮貓耳', 'Starlight Neko')], ['cyberpunk', L('高壓終端', 'Voltage Terminal')], ['dragon', L('GPT 泡泡', 'GPT Bubble')]], S.style || 'standard',
          (v) => Studio.change({style: v})),
        h('p', { class: 'hint', text: L('紙境採用布面書脊、赤陶墨和紙頁轉場。按 Alt + T 可隨時調整動效。', 'Paperwork pairs a cloth spine and terracotta ink with page turns. Press Alt + T to adjust motion.') }),
        h('p', { class: 'hint', text: L('斜鋒：斜角按鈕與滑入動畫。腥紅漫畫：高對比漫畫網點、斜條紋、不規則切角、星芒標記與斜切轉場動畫（建議搭配「深色」），同時保持工程資料清晰好讀。蔚藍深潛：水下玻璃質感，切換頁面時新頁面從一圈水波擴散出來。復古訊號：經典播映亮黃與青綠、細掃描線，換頁像復古螢幕開機從中間一條線上下展開。翠蝕石碑：雨中石碑的黑白、螢光翠綠與一縷紅絲，換頁時從菱形印記展開。星浮貓耳：賽博貓耳風格 ✦——抖耳貓耳標題牌、草莓牛奶／星夜櫻粉霓虹、零重力彈跳卡片與星芒軌道展開轉場，外表萌系反差、工程資料照樣俐落好讀。高壓終端：未來義眼 HUD 與硬核終端風格——黑曜腥紅暗底／戰術白晝底、45° 硬核切角、高壓霓虹黃與掃描電光青、微幅色差鎖定回饋與階梯式光學掃描切頁轉場，沉浸感與工程可讀性兼備。配色選該風格的同名配色時是預設色調，選其他配色時整體跟著換色。Windows 設定了「減少動畫」時只保留外觀、不播動畫。',
          'Slash: skewed buttons and quick slide motion. Crimson Comic: high-contrast halftone textures, diagonal stripes, jagged cuts, star accents and slash transitions while keeping engineering text crisp. Abyssal Glass: underwater glass, and a new page opens out of a water ripple. Retro Broadcast: broadcast yellow and turquoise with faint scanlines; a page opens like a retro screen switching on. Viridian Monolith: rain-soaked monoliths, phosphor green and a crimson thread; pages open from a diamond seal. Starlight Neko: playful cyber-catgirl look ✦ — perky cat-ear plaques, strawberry-milk / starlit-plum sakura glow, zero-G bouncy cards, and expanding 4-point star + orbital ring transitions, keeping engineering data razor-sharp underneath. Voltage Terminal: futuristic HUD and tactical terminal — crimson-obsidian / daylight tactical surfaces, 45° chamfered frames, voltage yellow and scanner cyan telemetry, crisp chromatic lock-on feedback, and stepped optical-scanner transitions while keeping engineering data sharp. With another palette, each style takes that palette’s colours. When Windows requests reduced motion, only the look stays.') }),
        h('p', { class: 'hint', text: L('外觀決定背景（冷色或暖色、淺或深），配色決定重點色，兩者可以自由組合；每種組合都經過文字對比檢查。想調整顏色、字體或圓角，請編輯 app\\ea_web\\static\\theme.css，存檔後按 F5。', 'Appearance sets the background (cool or warm, light or dark), Colours the accent; any combination works and each is checked for text contrast. To change colours, fonts or corners, edit app\\ea_web\\static\\theme.css, save, then press F5.') }));
}
function refreshDisplay() {
  const old = $('display-settings');
  if (!old) return;
  const index = Array.from(old.querySelectorAll('button')).indexOf(document.activeElement);
  const next = displaySettings();
  old.replaceWith(next);
  if (index >= 0) next.querySelectorAll('button')[index]?.focus({preventScroll:true});
}
function renderSettings() {
  const o = S.overview, page = $('page');
  fill(page, 
    h('header', { class: 'page-head' }, h('div', { class: 'title-block' }, h('div', { class: 'micro eyebrow' }, h('span', { class: 'hatch-mark' }), 'SETTINGS'), h('h1', { text: L('設定', 'Settings') }))),
    h('div', { class: 'form' },
      displaySettings(),
      o.lab_transfers ? h('section',{class:'panel'},h('h2',{text:L('取用原檔','Opening originals')}),AppWindow.control(),
        o.lab_pages?QuickPages.settings():null) : null,
      o.lab_history ? SearchTools.settingsPanel() : null,
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { text: L('資料庫', 'Archives') }),
          h('div', { class: 'inline' },
            h('button', { class: 'btn', type: 'button', onclick: () => guard(() => api('/api/data/folder', {})) }, L('開啟 Data 資料夾', 'Open Data folder')),
            h('button', { class: 'btn btn-ink', type: 'button', onclick: () => createArchive(false) }, icon('plus', 14), L('建立新資料庫…', 'Create new…')))),
        h('p', { class: 'hint', text: o.remembered
          ? L('預設資料庫放在程式旁的 Data。切換資料庫不會搬動檔案，下次會開啟最後選用的資料庫。更新前請另存完整備份。',
              'The default archive lives in Data. Switching keeps files in place and remembers the archive for next time. Make a full backup before updating.')
          : L('這次指定了資料庫位置。切換只影響這次使用。','This launch uses an explicit path. Switching affects this session only.') }),
        archiveList(),
        h('div', { class: 'inline wrap' },
          h('button', { class: 'link', type: 'button', onclick: () => openArchive() }, L('開啟其他位置的資料庫…', 'Open an archive elsewhere…')),
          h('button', { class: 'link', type: 'button', onclick: () => createArchive(true) }, L('在其他位置建立…', 'Create elsewhere…')))),
      indexPanel(),
      renderPanel(),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { text: L('備份', 'Backups') }),
          h('div', { class: 'inline' },
            h('button', { class: 'btn', type: 'button', onclick: () => guard(() => api('/api/backups/folder', {})) }, L('開啟備份資料夾', 'Open backups folder')),
            h('button', { class: 'btn btn-ink', type: 'button', onclick: () => guard(async () => { await api('/api/backup', {}); toast(L('備份完成。', 'Backup saved.')); await loadBackups(); renderSettings(); }) }, L('立即備份', 'Back up now')))),
        h('p', { class: 'hint', text: !o.auto_backup
          ? L('這次啟動未開啟每日自動備份。想保留目前進度時，可按「立即備份」。', 'Daily backups are off for this session. Use Back up now to save a snapshot.')
          : L('每天第一次使用時，程式會自動把卡片資料庫存一份在資料庫資料夾的 backups 裡（保留最近 7 天，再加過去 8 週每週一份，舊的自動刪掉）。「立即備份」可以在大幅整理前隨手存一份，手動的不會被自動刪。這些都在同一台電腦上；要防電腦壞掉，請用下面的「完整備份」存到別的地方。',
          'Each day the program is first used, it saves a copy of the card database in the archive’s backups folder (the last 7 days plus one a week for 8 weeks; older ones are deleted). “Back up now” adds one by hand before big changes; those are never deleted automatically. All of these stay on this PC: use Full backup below to keep one elsewhere.') }),
        backupList()),
      fullBackupPanel(),
      vaultPanel(),
      duplicatesPanel(),
      updatePanel(),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { text: L('回報問題', 'Reporting a problem') }),
          h('button', { class: 'btn btn-ink', type: 'button', onclick: diagnosticsDialog }, L('產生診斷資訊…', 'Make a diagnostics report…'))),
        h('p', { class: 'hint', text: L('遇到問題時，與其拍螢幕，不如把診斷資訊一起傳給幫你處理的人：裡面有版本、這台電腦的 Python 與 SQLite、監看和規則的設定、數量統計和最近的錯誤紀錄，沒有任何檔案內容。預設會把檔名、資料夾、分類、標籤和規則關鍵字換成代號，可以放心從公司傳出。',
          'When something goes wrong, send this report instead of a photo of the screen: versions, this PC’s Python and SQLite, watch and rule settings, counts and recent errors — never file contents. By default file, folder, category, tag and rule names are replaced by codes, so it is safe to send from work.') })),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { text: L('關於', 'About') })),
        h('p', { class: 'd-text', text: 'Engineering Archive ' + o.version + L(' · 正式版',' · Stable release') }),
        h('p', { class: 'hint', text: L('完全在這台電腦上執行，不連線到網路。原始檔案只會被讀取，不會被修改、移動或刪除。', 'Runs entirely on this computer with no network connection. Original files are only read, never changed, moved or deleted.') }),
        h('div', { class: 'inline support-links' },
          h('button', { class: 'link', type: 'button', onclick: openSupportDialog },
            L('☕ 自願贊助 / 支持作者', '☕ Voluntary support'))))),
    h('footer', { class: 'page-foot' }, h('button', { class: 'btn', type: 'button', onclick: () => go('wall') }, icon('back', 14), L('返回工作牆', 'Back to work wall'))));
}
function renderSetup() {
  const o = S.overview, page = $('page'), err = o.startup_error;
  $('wall').hidden = true; page.hidden = false;
  fill(page, 
    h('header', { class: 'page-head' }, h('div', { class: 'title-block' }, h('div', { class: 'micro eyebrow' }, h('span', { class: 'hatch-mark' }), 'SETUP'), h('h1', { text: L('選擇資料庫', 'Choose an archive') }))),
    h('div', { class: 'form' }, h('section', { class: 'panel' },
      h('p', { class: 'd-text', text: L('目前沒有開啟資料庫，沒有任何資料被重建或覆寫。', 'No archive is open. Nothing was rebuilt or overwritten.') }),
      err && err.code !== 'upgrade_required' ? h('p', { class: 'warn', text: L(err.zh || err.code, err.en || err.code) }) : null,
      err && err.path ? h('p', { class: 'file-path', text: err.path }) : null,
      err && err.code === 'upgrade_required' ? h('div', { class: 'stack' }, h('p', { class: 'd-text', text: upgradeText() }),
        h('div', { class: 'inline' }, h('button', { class: 'btn btn-primary btn-cut', type: 'button', onclick: () => openArchive({ path: err.path, upgrade: true }) }, L('升級並開啟', 'Upgrade and open')))) : null,
      S.archives && S.archives.items.length ? archiveList() : null,
      h('div', { class: 'inline wrap' },
        h('button', { class: 'btn btn-ink', type: 'button', onclick: () => createArchive(false) }, L('建立新資料庫', 'Create new archive')),
        h('button', { class: 'btn', type: 'button', onclick: () => openArchive() }, L('開啟其他位置的資料庫…', 'Open an archive elsewhere…'))))));
}
