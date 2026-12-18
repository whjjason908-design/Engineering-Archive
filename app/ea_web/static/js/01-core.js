/* Engineering Archive — Core: state, element helpers, talking to the local server, toasts and dialogs.
   One of the interface scripts in static/js, loaded in order by index.html into one shared scope
   (see CLAUDE.md). Every piece of user or file text is inserted as text, never as HTML. */
'use strict';
const MAX_CARD_FILES = 300;   // files on one card; same limit as store.MAX_CARD_FILES
const pad2 = (n) => String(n).padStart(2, '0');

// ---------------------------------------------------------------- utilities
const S = { searchSeq: 0,
  lang: 'zh-TW', theme: 'light', palette: 'orange', style: 'standard', view: 'compact', overview: null, rev: 0,
  route: 'wall', stateFilter: 'all', query: '', cards: [], selected: new Map(),
  filters: { categories: [], uncategorized: false, tags: [], kinds: [], folders: [], date_from: '', date_to: '', sort: 'relevance' },
  detailSeq: 0, detailPending: false, detailId: null, detail: null, draft: null, draftInitial: '', watch: null, stale: false, loadSeq: 0, offline: false, anchor: null,
  imp: null, impResults: null, impPrompt: null, impPaste: '',
  collapsed: (() => { try { return new Set(JSON.parse(localStorage.getItem('ea.collapsed') || '[]')); } catch (_) { return new Set(); } })(),
};
const _T2S_PHRASES = [
  ['繁體中文', '繁体中文'], ['簡體中文', '简体中文'], ['資料夾', '文件夹'], ['資料庫', '数据库'],
  ['副檔名', '扩展名'], ['工作列', '任务栏'], ['投影片', '幻灯片'], ['儲存格', '单元格'],
  ['收件匣', '收件箱'], ['壓縮檔', '压缩包'], ['備忘稿', '备注'], ['工作牆', '工作墙'],
  ['資料卡', '资料卡'], ['檔案', '文件'], ['檔名', '文件名'], ['捷徑', '快捷方式'],
  ['視窗', '窗口'], ['滑鼠', '鼠标'], ['閒置', '空闲'], ['按鍵', '按键'], ['預設', '默认'], ['軟體', '软件'], ['硬體', '硬件'],
  ['網路', '网络'], ['連結', '链接'], ['螢幕', '屏幕'], ['簡報', '演示文稿'], ['程式', '程序'],
  ['唯讀', '只读'], ['量測', '测量'], ['設定', '设置'], ['資訊', '信息'], ['專案', '项目'],
  ['點選', '点击'], ['拖放', '拖拽'], ['載入', '加载'], ['儲存', '保存'], ['開啟', '打开'],
  ['搜尋', '搜索'], ['匯入', '导入'], ['匯出', '导出'], ['執行', '运行'], ['介面', '界面'],
  ['內文', '正文'], ['快取', '缓存'], ['逾時', '超时'], ['覆寫', '覆盖'], ['字體', '字体'],
  ['列印', '打印'], ['複製', '复制'], ['貼上', '粘贴'], ['剪下', '剪切'], ['重設', '重置'],
  ['回復', '恢复'], ['紀錄', '记录'], ['復古', '复古'], ['重複', '重复'], ['重複的', '重复的'],
];
const _T2S_SRC = '丟並佔併來倉個們側偵備傳僅儲內兩別刪則剛動務匯區卻參問啟單嗎國圍圓圖執報場塊壓壞夾學寫寵將專尋對層屬帳帶幫幾庫張彈後徑從復態慣應戰掃採換損擴數斷於時晝暫書會東條棄業構標樣機檔檢櫻欄權歸毀決沒淺減測準潛為無燈營牆狀獨現產畫當疊發盡監確碼種稱筆範篩簡籤紀約紅紋純級細終組結給統絲經綠網線編縮縷總繞繼續義習聯腦腳與舊萬著蓋藍處虛號蝕螢術補裝裡製複見規視覽觀訂計訊訖記設診註詞試話該詳認語誤說課調請證譜議護讀變讓貓貼資質賽軌軟較載輯輸轉辦這連週進過適選還邊釋鈕鈷鋒錄錯鍵鎖鐘長閉開間閱關階隨雙離電響頁項順預頡頭顆題顏類顯風餘饋驗體麼黃點佈檯';
const _T2S_DST = '丢并占并来仓个们侧侦备传仅储内两别删则刚动务汇区却参问启单吗国围圆图执报场块压坏夹学写宠将专寻对层属账带帮几库张弹后径从复态惯应战扫采换损扩数断于时昼暂书会东条弃业构标样机档检樱栏权归毁决没浅减测准潜为无灯营墙状独现产画当叠发尽监确码种称笔范筛简签纪约红纹纯级细终组结给统丝经绿网线编缩缕总绕继续义习联脑脚与旧万着盖蓝处虚号蚀萤术补装里制复见规视览观订计讯讫记设诊注词试话该详认语误说课调请证谱议护读变让猫贴资质赛轨软较载辑输转办这连周进过适选还边释钮钴锋录错键锁钟长闭开间阅关阶随双离电响页项顺预颉头颗题颜类显风余馈验体么黄点布台';
const _T2S_MAP = Object.fromEntries([..._T2S_SRC].map((c, i) => [c, _T2S_DST[i]]));
function toHans(text) {
  if (typeof text !== 'string' || !text) return text;
  let out = text;
  for (const [a, b] of _T2S_PHRASES) {
    if (out.includes(a)) out = out.split(a).join(b);
  }
  let res = '';
  for (const ch of out) res += _T2S_MAP[ch] || ch;
  return res;
}
const L = (zh, en) => (S.lang === 'zh-TW' ? zh : S.lang === 'zh-CN' ? toHans(zh) : en);
const $ = (id) => document.getElementById(id);

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'hidden') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// replaceChildren, minus the null/false placeholders used for optional parts (the DOM would print them as "null").
function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}

const ICONS = {
  search: '<circle cx="7.5" cy="7.5" r="5.5"/><path d="M12 12l4.5 4.5"/>',
  plus: '<path d="M9 2v14M2 9h14"/>',
  close: '<path d="M3 3l12 12M15 3L3 15"/>',
  down: '<path d="M4 7l5 5 5-5"/>',
  grid: '<rect x="2" y="2" width="6" height="6"/><rect x="10" y="2" width="6" height="6"/><rect x="2" y="10" width="6" height="6"/><rect x="10" y="10" width="6" height="6"/>',
  list: '<path d="M2 4h14M2 9h14M2 14h14"/>',
  dense: '<rect x="2" y="2" width="6" height="3"/><rect x="10" y="2" width="6" height="3"/><rect x="2" y="7.5" width="6" height="3"/><rect x="10" y="7.5" width="6" height="3"/><rect x="2" y="13" width="6" height="3"/><rect x="10" y="13" width="6" height="3"/>',
  theme: '<circle cx="9" cy="9" r="6.5"/><path d="M9 2.5a6.5 6.5 0 0 1 0 13z" fill="currentColor"/>',
  check: '<path d="M3 9.5l4 4 8-9"/>',
  folder: '<path d="M2 5h5l2 2h7v8H2z"/>',
  wall: '<rect x="2" y="2" width="6" height="8"/><rect x="10" y="2" width="6" height="5"/><rect x="2" y="12" width="6" height="4"/><rect x="10" y="9" width="6" height="7"/>',
  tray: '<path d="M2 10l2.5-7h9L16 10v6H2z"/><path d="M2 10h4l1 2h4l1-2h4"/>',
  hidden: '<path d="M1.5 9s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5z"/><path d="M3 15L15 3"/>',
  pin: '<path d="M6 2h6l-1 5 3 3H4l3-3z"/><path d="M9 10v6"/>',
  clock: '<circle cx="9" cy="9" r="7"/><path d="M9 5v4l3 2"/>',
  bin: '<path d="M3 5h12"/><path d="M7 5V3h4v2"/><path d="M4.5 5l1 10h7l1-10"/><path d="M7.5 8v4.5M10.5 8v4.5"/>',
  spark: '<path d="M9 1.5l1.8 5.7L16.5 9l-5.7 1.8L9 16.5l-1.8-5.7L1.5 9l5.7-1.8z"/>',
  watch: '<path d="M2 5h5l2 2h7v8H2z"/><circle cx="9" cy="11" r="2"/>',
  gear: '<circle cx="9" cy="9" r="2.5"/><path d="M9 1.5v2.5M9 14v2.5M1.5 9H4M14 9h2.5M3.7 3.7l1.8 1.8M12.5 12.5l1.8 1.8M3.7 14.3l1.8-1.8M12.5 5.5l1.8-1.8"/>',
  back: '<path d="M11 3L5 9l6 6"/>',
  edit: '<path d="M3 15l1-4 8.5-8.5 3 3L7 14z"/><path d="M10.5 4.5l3 3"/>',
};
function icon(name, size) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 18 18');
  svg.setAttribute('width', size || 16); svg.setAttribute('height', size || 16);
  svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name];   // constant strings defined above only
  return svg;
}
// Stored times are UTC; show them in this computer's time zone.
const localDate = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : d; };
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const day = (iso) => { const d = localDate(iso); return d ? ymd(d) : (iso || '').slice(0, 10); };
const stamp = (iso) => { const d = localDate(iso); return d ? `${ymd(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : (iso || ''); };
const sizeText = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const DEFAULT_GROUPS = new Set(['', '自訂']);
const plainGroup = (g) => DEFAULT_GROUPS.has((g || '').trim());
const sameTag = (a, b) => a.name.toLowerCase() === b.name.toLowerCase() && a.group.toLowerCase() === b.group.toLowerCase();

// ---------------------------------------------------------------- server
class ApiError extends Error {
  constructor(e) { super(S.lang === 'zh-TW' ? e.zh : S.lang === 'zh-CN' ? toHans(e.zh) : e.en); this.code = e.code; this.info = e.info || {}; this.detail = e.detail; }
}
async function api(path, body, signal) {
  const done = Gestures.busy(path);
  const switching = path==='/api/archive/open' || path==='/api/archive/create';
  if (switching && S.activating) {done?.();return {cancelled:true};}
  if (switching) S.activating=true;
  try { return await requestData(path, body, signal); }
  finally { if (switching) S.activating=false; done?.(); }
}
function archiveHeaders(generation = S.overview?.generation) {
  return generation ? { 'X-EA-Archive': generation } : {};
}
async function requestData(path, body, signal) {
  let response;
  try {
    const headers = path.startsWith('/api/pulse') ? {} : archiveHeaders();
    response = await fetch(path, body === undefined ? { cache: 'no-store', signal, headers } : {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
    });
  } catch (_) {
    if (signal?.aborted) throw signal.reason;
    Connection.check();
    throw new ApiError({ code: 'offline', zh: '與本機程式暫時失去連線。連上後請確認剛才的操作。', en: 'Connection interrupted. Check your last action after reconnecting.' });
  }
  if (response.ok && response.headers.get('Content-Type')?.startsWith('application/x-ndjson')) {
    try { return await readWallBlocks(response, signal); }
    catch (error) {
      if (signal?.aborted) throw error;
      throw new ApiError({ code: 'incomplete', zh: '卡片清單未完整載入，已保留原有畫面。請重新整理。',
        en: 'The card list did not finish loading. The previous view is still available. Please refresh.' });
    }
  }
  let data = {};
  try { data = await response.json(); } catch (_) { /* empty body */ }
  if (!response.ok || data.error) {
    throw new ApiError(data.error || { code: 'internal', zh: '發生未預期的錯誤。', en: 'Unexpected error.' });
  }
  return data;
}
async function guard(fn) {
  try { return await fn(); } catch (e) {
    if (e instanceof ApiError) toast(e.message, 'error'); else { console.error(e); toast(String(e), 'error'); }
    return undefined;
  }
}

// ---------------------------------------------------------------- toasts, dialogs
function toast(text, kind, action, receipt) {
  // action: { label, run } shows a button (e.g. Undo); such a toast stays a little longer.
  const node = h('div', { class: 'toast' + (kind ? ' toast-' + kind : ''), role: kind === 'error' ? 'alert' : 'status' }, text,
    action ? h('button', { class: 'toast-action', type: 'button', onclick: () => { node.remove(); action.run(); } }, action.label) : null);
  $('toasts').append(node);
  if (kind !== 'error' && receipt) Gestures.receipt(node, receipt);
  setTimeout(() => (typeof dropToast === 'function' ? dropToast(node) : node.remove()), kind === 'error' ? 8000 : action ? 8000 : 4000);
}
// Put cards back from Recently deleted.
async function undoDelete(ids) {
  let back = 0;
  for (const id of ids) { try { await api('/api/trash/restore', { id }); back += 1; } catch (e) { /* not deleted after all */ } }
  await guard(() => refresh());
  toast(L(`已還原 ${back} 張卡片。`, `${back} card(s) restored.`), null, null, back ? 'restore' : null);
}
function closeLayer() {
  const pop = $('layer').querySelector('.popover');
  if (pop && typeof popOut === 'function') popOut(pop);       // 斜鋒: it folds away instead of vanishing (js/12-motion.js)
  fill($('layer')); document.removeEventListener('mousedown', popClose, true);
}
function popClose(e) { const pop = document.querySelector('.popover:not(.m-leaving)'); if (pop && !pop.contains(e.target) && !e.target.closest('[data-pop]')) closeLayer(); }

function dialog(title, body, actions, opts) {
  return new Promise((resolve) => {
    const done = (value) => { closeLayer(); resolve(value); };
    const size = opts && opts.wide ? (opts.wide === 'huge' ? ' dialog-wide dialog-huge' : ' dialog-wide') : '';
    const box = h('div', { class: 'dialog' + size, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'dialog-head' }, h('span', { class: 'micro' }, 'NOTICE'), h('h2', { text: title })),
      h('div', { class: 'dialog-body' }, body),
      opts && opts.foot ? h('div', { class: 'dialog-foot' }, opts.foot) : null,
      h('div', { class: 'dialog-actions' }, actions.map((a) => h('button', {
        class: 'btn' + (a.primary ? ' btn-primary' : '') + (a.danger ? ' btn-danger' : ''), type: 'button',
        onclick: () => done(typeof a.value === 'function' ? a.value() : a.value),
      }, a.label))));
    const scrim = h('div', { class: 'scrim', onmousedown: (e) => { if (e.target === scrim) done(null); } }, box);
    scrim.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } });
    fill($('layer'), scrim);
    const focus = box.querySelector('input, textarea') || box.querySelector('.btn-primary') || box.querySelector('button');
    if (focus) focus.focus();
  });
}
const confirmBox = (title, text, okLabel, danger) => dialog(title, h('p', { text }), [
  { label: L('取消', 'Cancel'), value: false }, { label: okLabel, value: true, primary: !danger, danger },
]);
function promptBox(title, label, initial, okLabel, list) {
  const input = h('input', { class: 'input', type: 'text', value: initial || '', list: list ? 'prompt-list' : null });
  const body = h('label', { class: 'field' }, h('span', { class: 'field-label', text: label }), input,
    list ? h('datalist', { id: 'prompt-list' }, list.map((v) => h('option', { value: v }))) : null);
  const p = dialog(title, body, [{ label: L('取消', 'Cancel'), value: null }, { label: okLabel, value: () => input.value.trim(), primary: true }]);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); document.querySelector('.dialog .btn-primary').click(); } });
  return p;
}
function lightbox(src, alt) {
  const img = h('img', { class: 'lightbox', src, alt });
  img.addEventListener('error', () => closeLayer());
  const scrim = h('div', { class: 'scrim scrim-dark', onclick: closeLayer }, img);
  fill($('layer'), scrim);
}
