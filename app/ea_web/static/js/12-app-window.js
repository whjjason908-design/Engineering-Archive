/* Only the Windows launcher receives a window capability. No request can
   target an arbitrary window. Binding is optional and never blocks opening. */
'use strict';
const AppWindow = (() => {
  const title = 'Engineering Archive · 2.0.3';
  const end = '/api/lab/window';
  let started = false, bound = false, proof = '', busy = false;
  const status = () => bound ? L('只在系統接受全部原檔開啟要求後，收起這個 EA 視窗。',
    'Minimize this EA window only after every original-file request succeeds.') :
    L('此視窗無法核對身分。請從啟動檔開啟 Windows 獨立視窗。一般瀏覽器分頁會保持原狀。',
    'Unverified window. Launch the Windows app using the start script. Browser tabs remain unchanged.');
  function sync() {
    document.querySelectorAll('.ea-minimize').forEach(root => {
      const input = root.querySelector('input');
      if (!busy) input.checked = !!S.overview?.lab_minimize;
      input.disabled = busy || (!bound && !input.checked);
      root.title = status();
      const note = root.querySelector('.hint');
      if (note) note.textContent = status();
    });
  }
  async function start(o) {
    if (started) return;
    started = true; document.title = title;
    const fresh = location.hash.slice(1), store = 'ea.lab.app-window';
    let fragment = fresh;
    try {
      if (!fresh) fragment = sessionStorage.getItem(store) || '';
      if (fresh.startsWith('ea-window=')) history.replaceState(history.state, '', location.pathname + location.search);
    } catch (_) {}
    const match = /^ea-window=([0-9a-f]{48})\.([0-9a-f]{24})$/.exec(fragment);
    if (!match || !o.lab_transfers || window.top !== window) return;
    document.title = title + ' · ' + match[2];
    try {
      for (const pause of [0, 75, 160, 320, 500]) {
        if (pause) await new Promise(ok=>setTimeout(ok,pause));
        const result = await requestData(end, {archive:o.archive.path, claim:match[1]});
        if (result.bound) {
          bound = true; proof = match[1];
          try { sessionStorage.setItem(store,fragment); } catch (_) {}
          break;
        }
      }
    } catch (_) { /* A failed binding must never break ordinary browsing. */ }
    finally { document.title = title; sync(); }
  }
  function control(compact = false) {
    if (!S.overview?.lab_transfers) return null;
    const enabled = !!S.overview.lab_minimize;
    const box = h('input',{type:'checkbox',checked:enabled,disabled:busy||(!bound&&!enabled)});
    box.addEventListener('change',async()=>{
      if (busy) { sync(); return; }
      const value = box.checked, archive = S.overview.archive.path;
      busy = true; sync();
      try {
        const res = await api(end,{archive,enabled:value});
        if (S.overview?.archive?.path === archive) S.overview.lab_minimize = res.enabled;
      } catch (error) { toast(error.message,'error'); }
      finally { busy = false; sync(); }
    });
    return h('label',{class:'ea-minimize'+(compact?' ea-min-compact':''),title:status()},box,
      h('span',{}, L('開檔後自動最小化','Minimize after opening'),
        compact ? null : h('span',{class:'hint',text:status()})));
  }
  return {start,control,
    key:()=>bound && !busy && S.overview?.lab_minimize && S.overview.lab_transfers ? proof : undefined,
    failed:()=>{ toast(L('開檔要求已送出。無法安全辨認 EA 視窗，已保留原狀。','Open requested. EA could not verify the window and left it in place.')); }};
})();
