/* Motion Lab 16 · Windows-style file actions on work-wall cards.
   The menu owns a read of the targeted card, never the inspector's state. */
'use strict';
(() => {
  ICONS.cmFile = '<path d="M4 1.7h6.2L14 5.5v10.8H4zM10 2v4h4M6.7 9h4.6M6.7 12h3.4"/>';
  ICONS.cmParent = '<path d="M1.5 14.8V4h5L8 5.8h6v2M1.5 14.8l2.3-6.6h12.7l-2.2 6.6z"/>';
  ICONS.cmLocate = '<circle cx="9" cy="9" r="5.3"/><circle cx="9" cy="9" r="1.1" fill="currentColor"/><path d="M9 1v3M9 14v3M1 9h3M14 9h3"/>';
  ICONS.cmNext = '<path d="M6.5 3.5 12 9l-5.5 5.5"/>';
  const menuTitle = () => L('卡片選單', 'Card actions');
  const item = (attrs, ...kids) => h('button', {type:'button', role:'menuitem', tabindex:'-1',
    class:'cm-item', ...attrs}, ...kids);
  const text = (value, cls) => h('span', {class:cls, text:value, title:value});
  const badge = value => h('span', {class:'cm-badge', 'aria-hidden':'true', text:value});
  const copyOf = att => att.present === false && att.saved_copy?.sha256;
  const missing = att => att.present === false && !copyOf(att);
  const isProgram = att => !att.folder && PROGRAM.test(att.name);
  const type = att => att.folder ? 'DIR' : att.ext || 'FILE';
  function openLabel(att) {
    if (copyOf(att)) return L('開啟保存副本','Open saved copy');
    if (missing(att)) return att.folder ? L('找不到資料夾','Folder not found') : L('找不到原檔','Original not found');
    if (att.folder) return L('開啟資料夾','Open folder');
    return isProgram(att) ? L('啟動程式','Run program') : L('開啟檔案','Open file');
  }
  // In a set of identically named files, keep enough of the parent path to
  // differentiate the links. The tooltip always has the complete path.
  function locations(files) {
    const parts = files.map(a => a.path.split(/[\\/]/).slice(0,-1));
    return files.map((a,i) => {
      let depth = 2;
      const tail = p => p.slice(-depth).join(' / ');
      while (depth < parts[i].length && files.some((b,j) => i!==j && b.name.toLowerCase()===a.name.toLowerCase()
        && tail(parts[i])===tail(parts[j]))) depth++;
      return tail(parts[i]) || a.path;
    });
  }
  function enabled(panel) { return [...panel.querySelectorAll('[role=menuitem]:enabled')]; }
  function focusAt(panel, index) {
    const rows = enabled(panel);
    if (!rows.length) return;
    const target = rows[(index + rows.length) % rows.length];
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
  }
  const clamp = (n, max) => Math.max(8, Math.min(n, max - 8));
  let dismissActive;
  function place(panel, x, y) {
    const w = panel.offsetWidth, hgt = panel.offsetHeight;
    const left = x + w <= innerWidth - 8 ? x : x - w;
    const top = y + hgt <= innerHeight - 8 ? y : y - hgt >= 8 ? y - hgt : innerHeight - 8 - hgt;
    panel.style.left = clamp(left, innerWidth - w) + 'px';
    panel.style.top = clamp(top, innerHeight - hgt) + 'px';
  }
  function open(e, keyboard) {
    const anchor = e.target.closest?.('#grid > .card[data-id]');
    if (!anchor || !S.overview?.lab_card_menu || S.offline || S.route !== 'wall' ||
        anchor.closest('[inert]') || $('layer').querySelector('.scrim') || S.dragCards) return;
    const origin = S.cards[anchor.archiveIndex];
    if (!origin || origin.id !== anchor.dataset.id) return;
    e.preventDefault(); e.stopPropagation();
    if (e.repeat) return;
    stopPendingDetail();
    dismissActive?.();
    closeLayer();

    const rect = anchor.getBoundingClientRect(), wall = $('wall-scroll'), top = wall.scrollTop;
    const x = keyboard ? rect.left + Math.min(64,rect.width/3) : e.clientX;
    const y = keyboard ? Math.max(12,rect.top + Math.min(48,rect.height/2)) : e.clientY;
    const stop = new AbortController(), signal = stop.signal;
    const layer = $('layer'), root = h('div',{id:'card-menu',class:'cm-panel',role:'menu',
      'aria-label':menuTitle()+' · '+origin.title, 'aria-busy':'true', tabindex:'-1'});
    const host = h('div',{class:'cm-host', oncontextmenu:ev=>ev.preventDefault()},root);
    let card, parent, branch, hover, loadHint;
    const bound = () => !signal.aborted && layer.contains(host);
    const valid = () => bound() && anchor.isConnected && S.route==='wall' && !S.offline &&
      S.cards[anchor.archiveIndex]?.id===origin.id && S.cards[anchor.archiveIndex]?.revision===origin.revision;
    const observer = new MutationObserver(() => { if (!valid()) dismiss(); });
    function dismiss(focus = false) {
      if (signal.aborted) return;
      clearTimeout(hover); clearTimeout(loadHint);
      stop.abort(); observer.disconnect();
      dismissActive = null;
      anchor.removeAttribute('aria-controls'); anchor.removeAttribute('aria-expanded');
      host.remove();
      if (focus && anchor.isConnected && S.route==='wall') anchor.focus({preventScroll:true});
    }
    function closeBranch(focus) {
      clearTimeout(hover);
      if (!branch) return;
      const trigger = parent;
      trigger.setAttribute('aria-expanded','false');
      trigger.removeAttribute('aria-controls');
      branch.remove(); branch = parent = null;
      root.hidden = false;
      if (focus) trigger.focus({preventScroll:true});
    }
    function act(action, att) {
      if (!valid() || !card) { dismiss(); return; }
      dismiss(true);
      if (action==='edit') return openEditor(card, {fromWallMenu:true});
      if (action==='copy') return TakeFiles.onMenu(card,anchor);
      if (action==='pages') return QuickPages.openCard(anchor,card);
      if (action==='pin') return guard(()=>Pins.toggle(card.id));
      if (!att || !card.attachments.includes(att)) return;
      if (action==='locate') return guard(() => relocate(att, undefined, card));
      const folder = action==='folder';
      if (!folder && missing(att)) return;
      guard(() => openAttachment(att, folder, {card, copySha:!folder && copyOf(att) || undefined}));
    }
    function menuSide() {
      const r = root.getBoundingClientRect(), w = 340;
      if (r.right + w <= innerWidth - 8) return 1;
      if (r.left - w >= 8) return -1;
      return 0;
    }
    function showBranch(trigger, keyboardOpen) {
      clearTimeout(hover);
      if (!valid() || !card) return;
      if (trigger===parent) { if (keyboardOpen) focusAt(branch,0); return; }
      closeBranch(false);
      parent = trigger;
      const action = trigger.dataset.action;
      const title = trigger.querySelector('.cm-label').textContent;
      const side = menuSide(), r = root.getBoundingClientRect(), b = trigger.getBoundingClientRect();
      const header = h('div', {class:'cm-subhead'},
        !side ? h('button',{type:'button',class:'cm-return',tabindex:'-1','aria-label':L('回到卡片選單','Back to card actions'),
          onclick:()=>closeBranch(true)},icon('back',17)) : null,
        text(title, 'cm-label'),h('span',{class:'cm-total',text:card.attachments.length}));
      branch = h('div',{id:'card-files',class:'cm-panel cm-files',role:'menu',
        'aria-label':title, onpointerenter:()=>clearTimeout(hover)}, header);
      const folders = locations(card.attachments);
      for (const [i,att] of card.attachments.entries()) {
        const notice = action==='open' && (copyOf(att) || missing(att) || isProgram(att) || att.folder)
          ? openLabel(att) : '';
        const suffix = h('span',{class:'cm-path',dir:'rtl'},h('bdi',{dir:'ltr',text:folders[i]}));
        const row = item({'data-att':att.id, class:'cm-item cm-file', disabled:action==='open'&&missing(att),
          title:att.path, onclick:()=>act(action, att)},
          badge(type(att)), h('span',{class:'cm-lines'},
            h('span',{class:'cm-name'},h('span',{class:'cm-label',text:att.name}),notice ? text(notice,'cm-notice') : null),suffix));
        branch.append(row);
      }
      trigger.setAttribute('aria-expanded','true');
      trigger.setAttribute('aria-controls',branch.id);
      host.append(branch);
      branch.style.left = clamp(side>0 ? r.right-1 : side<0 ? r.left-branch.offsetWidth+1 : r.left,
                               innerWidth-branch.offsetWidth)+'px';
      branch.style.top = clamp(side ? b.top-5 : r.top, innerHeight-branch.offsetHeight)+'px';
      if (!side) root.hidden=true;
      if (keyboardOpen || !side) focusAt(branch,0);
    }
    function draw() {
      const files = card.attachments, single = files.length===1 ? files[0] : null;
      const multi = files.length>1;
      const count = L(files.length+' 份附件',files.length+' attachments');
      const header = h('div',{class:'cm-head'},badge(single ? type(single) : multi ? 'SET' : 'NOTE'),
        h('span',{class:'cm-lines'},text(card.title,'cm-title'),
          single ? text(single.name,'cm-caption') : multi ? text(count,'cm-caption') : null));
      function row(action,glyph,label,disabled=false) {
        const choose = multi && ['open','folder','locate'].includes(action);
        const el = item({'data-action':action, disabled, 'aria-haspopup':choose?'menu':null,
          'aria-expanded':choose?'false':null,
          onclick:ev=>choose ? showBranch(el,ev.detail===0) : act(action,single)},
          icon(glyph,17),text(label,'cm-label'),choose ? icon('cmNext',14) :
            action==='copy'||action==='pages' ? h('span',{class:'tf-key',text:action==='copy'?'Ctrl+C':'P'}) : null);
        if(action==='pages')el.title=L('長按右鍵也能預覽','Hold the right button to preview');
        el.onpointerenter = ev => {
          clearTimeout(hover);
          if (ev.pointerType!=='mouse' || el===parent || !menuSide()) return;
          hover = setTimeout(()=>choose ? showBranch(el,false) : closeBranch(false),parent?250:165);
        };
        el.onpointerleave = () => clearTimeout(hover);
        return el;
      }
      const openText = single ? openLabel(single) : files.some(a=>a.folder)
        ? L('開啟附件','Open attachment') : L('開啟檔案','Open file');
      const copyText = TakeFiles.menuText(card);
      fill(root,header,
        files.length ? [
          row('open',single?.folder?'folder':'cmFile',openText,files.every(missing)),
          row('folder','cmParent',single?.folder ? L('開啟上層資料夾','Open parent folder') :
              L('開啟所在資料夾','Open containing folder')),
          copyText ? row('copy','tfCopy',copyText,files.length===1&&files[0].present===false&&!S.selected.has(card.id)) : null,
          S.overview?.lab_pages&&files.some(PageArt.possible)?row('pages','pageEye',L('快速預覽','Quick preview')):null,
          h('div',{class:'cm-rule',role:'separator'})] : null,
        row('edit','edit',L('編輯卡片','Edit card')),
        S.overview?.lab_tools ? row('pin','pin',Pins.active(card.id)?L('取消固定','Unpin from 3D'):L('固定到 3D','Pin to 3D')) : null,
        files.length ? row('locate','cmLocate',L('重新定位…','Relocate…')) : null);
      root.removeAttribute('aria-busy');
      place(root,x,y); focusAt(root,0);
    }
    host.onkeydown = ev => {
      if (ev.isComposing) return;
      if (ev.key==='Tab' || ev.ctrlKey || ev.metaKey || ev.altKey) {dismiss(true);return;}
      const area = branch?.contains(ev.target) ? branch : root;
      const which = ev.target.closest('[role=menuitem]');
      if (ev.key==='Escape') dismiss(true);
      else if (ev.key==='ArrowLeft' && branch) closeBranch(true);
      else if (ev.key==='ArrowRight' && area===root && which?.hasAttribute('aria-haspopup')) showBranch(which,true);
      else if (['ArrowUp','ArrowDown','Home','End'].includes(ev.key)) {
        if (area===root) closeBranch(false);
        const current = enabled(area).indexOf(which);
        focusAt(area,ev.key==='Home'?0:ev.key==='End'?-1:current+(ev.key==='ArrowUp'?-1:1));
      } else if (ev.key==='Enter' || ev.key===' ') {
        if (!ev.repeat) which?.click();
      } else return;
      ev.preventDefault();ev.stopPropagation();
    };
    dismissActive = dismiss;
    anchor.setAttribute('aria-controls',root.id);anchor.setAttribute('aria-expanded','true');
    root.dataset.card = origin.id;
    layer.append(host);place(root,x,y);root.focus({preventScroll:true});
    observer.observe(layer,{childList:true});observer.observe($('grid'),{childList:true});
    const outside = ev=>{ if(!host.contains(ev.target)) dismiss(); };
    for (const event of ['pointerdown','focusin']) document.addEventListener(event,outside,{capture:true,signal});
    for (const event of ['resize','blur']) window.addEventListener(event,()=>dismiss(),{signal});
    // A pending scroll event from bringing the card into view can be
    // delivered after contextmenu, even when the wall has already stopped.
    wall.addEventListener('scroll',()=>{ if (wall.scrollTop!==top) dismiss(); },{signal,passive:true});
    root.addEventListener('scroll',()=>closeBranch(false),{signal,passive:true});
    loadHint = setTimeout(()=>{
      if (valid()) {
        fill(root,h('div',{class:'cm-head',role:'status',text:L('讀取卡片…','Loading card…')}));
        root.dataset.loading='true';place(root,x,y);
      }
    },100);
    requestData('/api/card?id='+encodeURIComponent(origin.id)+'&usage=actions',undefined,signal)
      .then(data=>{
        clearTimeout(loadHint);
        if (!valid()) { dismiss();return; }
        if (data.card?.id!==origin.id || data.card.revision!==origin.revision) {
          dismiss(true);toast(L('卡片已變更，請更新工作牆後再試。','Card changed. Refresh the wall and try again.'),'error');return;
        }
        card = data.card;draw();
      }).catch(error=>{
        if (!bound()) return;
        dismiss(true);toast(error.message,'error');
      });
  }
  $('wall').addEventListener('contextmenu',e=>open(e, e.button!==2));
  $('wall').addEventListener('keydown',e=>{
    if (!e.isComposing && (e.key==='ContextMenu' || (e.key==='F10' && e.shiftKey))) open(e,true);
  });
})();
