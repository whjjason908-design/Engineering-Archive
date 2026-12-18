/* 2.0 · search controls. All names, queries and filter values
   are inserted as text. The wall stays usable while a step is loading. */
'use strict';
const SearchTools = (() => {
  const scopes = () => ({
    all:L('工作牆', 'Work wall'), classified:L('已整理', 'Organized'),
    ignored:L('已忽略', 'Ignored'), unclassified:L('收件匣', 'Inbox')
  });
  const states = () => SearchHistory.snapshot();
  const ui = (name, label, action, props = {}) => h('button', {
    type:'button', 'aria-label':label, title:label, onclick:action, ...props
  }, icon(name, 17));
  const clearIcon = 'resetSearch';
  ICONS[clearIcon] = '<path d="M4.2 5.1a6 6 0 1 1-1 6.3M4.1 1.8v3.8h3.8" stroke-linejoin="round" stroke-linecap="round"/>';
  ICONS.historyForward = '<path d="M7 3l6 6-6 6" stroke-linecap="round" stroke-linejoin="round"/>';
  const folderLabel = d => d.split(/[\\/]/).filter(Boolean).slice(-2).join(' / ') || d;
  const sortLabel = key => SORTS().find(([v]) => v === key)?.[1] || key;
  const range = f => (f.date_from || '…') + ' – ' + (f.date_to || '…');
  const tagLabel = tag => '#' + (tag.group && !plainGroup(tag.group) ? tag.group + '/' : '') + tag.name;
  function labels(f) {
    return [
      ...f.categories, ...(f.uncategorized ? [L('沒有分類', 'Uncategorized')] : []),
      ...f.tags.map(tagLabel), ...f.kinds.map(kindLabel),
      ...f.folders.map(folderLabel), ...(f.date_from || f.date_to ? [range(f)] : [])
    ];
  }
  function describe(e) {
    const bits = labels(e.filters);
    if (e.query.trim()) bits.unshift('「' + e.query.trim() + '」');
    if (e.state !== 'all') bits.unshift(scopes()[e.state]);
    if (!bits.length) bits.push(L('全部卡片', 'All cards'));
    if (e.filters.sort !== 'relevance') bits.push(sortLabel(e.filters.sort));
    return bits.join(' · ');
  }
  function action(entry, prev) {
    if (entry.home) return entry.query.trim() || labels(entry.filters).length
      ? L('保留的搜尋條件', 'Current search conditions') : L('工作牆首頁','Work wall home');
    if (!prev) return entry.query.trim() || labels(entry.filters).length
      ? L('搜尋條件','Search') : L('初始狀態','Initial search');
    const a = labels(prev.filters), b = labels(entry.filters);
    const old = prev.query.trim(), now = entry.query.trim();
    if (prev.state !== entry.state) return scopes()[entry.state];
    if (!now && !b.length && old && a.length) return L('清空條件', 'Reset search');
    if (old !== now) {
      if (!now) return L('清除文字', 'Cleared text');
      if (!a.length && !b.length && !old) return L('文字搜尋', 'Text search');
      return L('變更搜尋', 'Changed search');
    }
    if (prev.filters.sort !== entry.filters.sort)
      return L('排序 · ','Sort · ') + sortLabel(entry.filters.sort);
    const added = b.filter(x=>!a.includes(x)), removed = a.filter(x=>!b.includes(x));
    if (added.length && !removed.length) return added.length === 1
      ? L('加入 ', 'Added ') + added[0] : L('加入 ' + added.length + ' 個條件','Added ' + added.length + ' filters');
    if (!b.length && removed.length > 1) return L('清除篩選','Cleared filters');
    if (removed.length && !added.length) return removed.length === 1
      ? L('移除 ', 'Removed ') + removed[0] : L('移除 ' + removed.length + ' 個條件','Removed ' + removed.length + ' filters');
    return L('變更篩選', 'Changed filters');
  }

  function jumpTo(index) {
    closeLayer();
    return guard(() => SearchHistory.jump(index));
  }

  // Long press and secondary click open the same menu. Neither gesture
  // navigates until the user explicitly chooses a row.
  function showMenu(anchor, dir) {
    if (!anchor.isConnected || anchor.disabled || S.offline) return;
    const {entries, index} = states(), here = entries[index];
    if (!here || !entries[index + dir]) return;
    const back = dir < 0;
    const title = back ? L('上一頁', 'Back') : L('下一頁', 'Forward');
    const buttons = [];
    const body = h('div', {class:'sh-rows'});
    const now = new Date(), yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    let group = '';
    for (let n = index + dir; n >= 0 && n < entries.length; n += dir) {
      const step = entries[n], delta = Math.abs(index - n);
      const when = new Date(step.at), dayKey = ymd(when);
      const groupName = dayKey === ymd(now) ? L('今天','Today') :
        dayKey === ymd(yesterday) ? L('昨天','Yesterday') : L('更早','Earlier');
      if (groupName !== group) {
        group = groupName;
        body.append(h('div', {class:'sh-day',text:group}));
      }
      const time = group === L('更早','Earlier') ? dayKey.slice(5).replace('-','/') :
        pad2(when.getHours()) + ':' + pad2(when.getMinutes());
      const summary = describe(step), deltaText = L((back ? '退 ' : '進 ') + delta + ' 步',
        (back ? 'Back ' : 'Forward ') + delta);
      const verb = action(step, entries[n - 1]);
      const count = step.count >= 0 ? L(step.count + ' 張', step.count + (step.count === 1?' card':' cards')) : '';
      const row = h('button',{type:'button',class:'sh-step','data-jump':n,'data-steps':delta,
        title:dayKey + ' ' + pad2(when.getHours()) + ':' + pad2(when.getMinutes()) + ' · ' + verb + '\n' + summary,
        onclick:() => {
          const current = states();
          if (current.index !== index || current.entries[n]?.at !== step.at) {
            closeLayer(); toast(L('搜尋條件已更新，請重新展開歷程。', 'Search changed. Reopen the history menu.'));
            return;
          }
          anchor.focus({preventScroll:true}); jumpTo(n);
        }},
        h('span',{class:'sh-delta'}, h('b',{text:deltaText}),h('time',{text:time})),
        h('span',{class:'sh-entry'}, h('span',{class:'sh-entry-top'},h('strong',{text:verb}),count?h('small',{text:count}):null),
          h('span',{class:'sh-summary',text:summary})));
      buttons.push(row); body.append(row);
    }
    function dismiss() {
      closeLayer(); if (anchor.isConnected) anchor.focus({preventScroll:true});
    }
    const menu = h('div', {class:'sh-menu', id:'search-history-menu',
      onkeydown:e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismiss(); return; }
        if (e.key === 'Tab') {
          setTimeout(() => {if (menu.isConnected && !menu.contains(document.activeElement)) closeLayer();});
          return;
        }
        if (!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return;
        e.preventDefault(); e.stopPropagation();
        const i = buttons.indexOf(e.target);
        buttons[e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 :
          (i + (e.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length].focus();
      }
    },
      h('div',{class:'sh-menu-head'},icon('clock',17),h('strong',{text:L('搜尋歷程','Search history')}),
        h('span',{text:L((back?'可退 ':'可前進 ')+buttons.length+' 步',title+' · '+buttons.length)}),
        ui('close',L('關閉', 'Close'),dismiss,{class:'sh-close'})),
      h('div',{class:'sh-current', title:describe(here)},
        h('b',{text:L('目前','Now')}),h('span',{text:describe(here)})),body);
    popover(anchor, menu);
    const popup = menu.parentElement, layer = $('layer');
    popup.setAttribute('aria-label', L('搜尋歷程','Search history') + ' · ' + title);
    menu.dataset.direction = String(dir);
    const place = () => {
      if (!anchor.isConnected) { closeLayer(); return; }
      const r = anchor.getBoundingClientRect(), gap = 6, margin = 8;
      const available = Math.max(0, innerHeight - r.bottom - gap - margin);
      // Keep the wall buttons accessible. Very short windows need a menu
      // over the toolbar instead of a scroll area below the screen.
      popup.style.maxHeight = (available >= 160 ? available : Math.max(100,innerHeight - 2*margin)) + 'px';
      popup.style.top = Math.max(margin, Math.min(r.bottom + gap, innerHeight - popup.offsetHeight - margin)) + 'px';
      popup.style.left = Math.max(margin, Math.min(r.left, innerWidth - popup.offsetWidth - margin)) + 'px';
    };
    place();
    window.addEventListener('resize',place);
    anchor.setAttribute('aria-expanded','true');
    const observer = new MutationObserver(() => {
      // The outgoing popover may still be playing a short animation on
      // document.body. Only the live layer owns keyboard focus and IDs.
      if (!layer.contains(menu)) {
        window.removeEventListener('resize',place);
        popup.inert = true;
        menu.removeAttribute('id');
        if (layer.querySelector('.sh-menu')?.dataset.direction !== String(dir))
          anchor.setAttribute('aria-expanded','false');
        observer.disconnect();
      }
    });
    observer.observe(layer, {childList:true});
    buttons[0]?.focus({preventScroll:true});
  }

  function nav(dir) {
    const back = dir < 0, label = back ? L('上一頁','Back') : L('下一頁','Forward');
    let timer = 0, held = false;
    const cancel = () => {clearTimeout(timer); timer = 0;};
    const button = ui(back ? 'back' : 'historyForward', label, e => {
      cancel();
      if (held && e.detail > 0) { held = false; e.preventDefault(); return; }
      const {index, entries} = states();
      if (entries[index + dir]) jumpTo(index + dir);
    }, {class:'sh-nav', id:back ? 'search-back' : 'search-forward',
      'aria-haspopup':'dialog','aria-expanded':'false','data-pop':'search-history',
      title: label + L(' · 長按或按右鍵查看歷程',' · Hold or right-click for history')});
    button.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !e.isPrimary || button.disabled) return;
      cancel(); held = false;
      timer = setTimeout(() => {
        timer = 0; held = true; showMenu(button,dir);
      }, 420);
    });
    for (const name of ['pointerup','pointercancel','pointerleave','lostpointercapture']) button.addEventListener(name,cancel);
    button.addEventListener('contextmenu', e => {
      e.preventDefault(); cancel();
      if (held && $('layer').querySelector('.sh-menu') && button.getAttribute('aria-expanded') === 'true') return;
      showMenu(button,dir);
    });
    button.addEventListener('keydown',e => {
      if (e.key === 'ArrowDown' || e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        cancel(); e.preventDefault(); e.stopPropagation(); showMenu(button,dir);
      }
    });
    return button;
  }
  function sync() {
    const back = $('search-back'), next = $('search-forward'), reset = $('search-reset');
    if (!back || !next || !reset) return;
    const {entries,index} = states();
    back.disabled = index <= 0;
    next.disabled = !entries[index + 1];
    const value = $('search')?.value ?? S.query;
    const f = S.filters;
    const any = value || f.tags.length || f.categories.length || f.uncategorized ||
      f.folders.length || f.kinds.length || f.date_from || f.date_to;
    reset.disabled = !any;
    $('search-clear-text').hidden = !value;
  }
  function bar(search) {
    if (!S.overview?.lab_history) return search;
    const input = search.querySelector('input');
    const hint = L('搜尋標題、標籤、檔名或內文','Search titles, tags, files or text');
    input.title = input.placeholder;
    input.placeholder = hint;
    input.addEventListener('input', sync);
    input.addEventListener('compositionend', sync);
    const clearText = ui('close', L('清除搜尋文字','Clear text'),() => input.clearText(),
      {id:'search-clear-text',class:'sh-clear-text',hidden:!input.value});
    input.after(clearText);
    const reset = ui(clearIcon, L('清空條件','Reset search'), () => {
      closeLayer(); guard(() => SearchHistory.reset());
    }, {id:'search-reset',class:'sh-reset',title:L('清空文字與所有篩選','Clear text and all filters')});
    reset.append(h('span',{text:L('清空條件','Reset')}));
    const group = h('div',{class:'sh-bar',role:'group','aria-label':L('搜尋與回溯','Search and history')},
      h('div',{class:'sh-arrows'},nav(-1),nav(1)),search,reset);
    queueMicrotask(sync);
    return group;
  }
  function settingsPanel() {
    const options = [30,50,100,200,500];
    const counter = h('span',{class:'sh-count','aria-live':'polite'});
    const toggle = h('input',{id:'history-retain',type:'checkbox'});
    const limit = h('select',{id:'history-limit',class:'select','aria-label':L('搜尋歷程上限','History limit')},
      options.map(n => h('option',{value:n, text:L(n+' 筆', n+' steps')})));
    const remove = h('button',{type:'button',id:'history-erase',class:'btn btn-small'}, L('清除搜尋歷程…','Clear search history…'));
    const label = h('label',{class:'check sh-keep'},toggle,L('關閉 EA 後保留搜尋歷程','Keep search history after closing EA'));
    const note = h('p',{class:'hint sh-note'});
    function refresh() {
      const state = states(), n = state.entries.filter(e=>!e.home).length;
      limit.value = String(state.limit); toggle.checked = state.retain;
      const display = Math.min(n, state.limit);
      counter.textContent = L('本視窗 '+display+' / '+state.limit+' 筆','This window · '+display+' / '+state.limit+' steps');
      remove.disabled = !n;
      note.textContent = state.retain
        ? L('只存在這個資料庫。重開後按上一頁可回到上次搜尋。重新啟用時只會保存之後的新搜尋。','Saved in this archive only. Use Back after reopening. Turning this back on saves only new searches.')
        : L('只供本次使用，關閉後不保留條件。','History for this session only. Searches will not be saved after closing.');
    }
    async function change(fn) {
      toggle.disabled = limit.disabled = remove.disabled = true;
      try { await guard(fn); } finally {toggle.disabled = limit.disabled = false; refresh();}
    }
    toggle.onchange = () => change(async () => {
      if (!toggle.checked && states().entries.some(e=>!e.home) &&
          !await confirmBox(L('停止保存歷程？','Stop saving searches?'),
            L('會清除已存的歷程。這個視窗仍可回溯，檔案和常用篩選都會保留。','Clears saved steps. This window can still go back. Files and saved views are unchanged.'),
            L('停止保存','Stop saving'),true)) return;
      await SearchHistory.configure({retain:toggle.checked, limit:Number(limit.value)});
    });
    limit.onchange = () => change(async () => {
      const n = Number(limit.value);
      if (states().entries.filter(e=>!e.home).length > n &&
          !await confirmBox(L('縮減歷程上限？','Shorten history?'),
            L('只保留最近 '+n+' 筆歷程。','Only the latest '+n+' steps will remain.'),
            L('變更上限','Apply limit'),true)) return;
      await SearchHistory.configure({limit:n,retain:toggle.checked});
    });
    remove.onclick = () => change(async () => {
      if (!await confirmBox(L('清除搜尋歷程？','Clear search history?'),
          L('會清除已記錄的搜尋步驟。當前條件、常用篩選和卡片都會保留。','Clears recorded steps. Current search conditions, saved views and cards will stay.'),
          L('清除歷程','Clear history'),true)) return;
      await SearchHistory.clearHistory();
    });
    refresh();
    return h('section',{class:'panel',id:'history-settings'},
      h('div',{class:'panel-head'},h('h2',{text:L('搜尋歷程','Search history')}), counter),
      label, note, h('div',{class:'sh-settings-row'},
        h('label',{class:'sh-limit'},L('歷程上限','History limit'),limit),remove));
  }
  return {bar, sync, settingsPanel};
})();
