/* Motion Lab 16 · one set of controls, shared by toolbar pins, menu and keyboard.
   Ordering and keyboard assignments are independent of the space on screen. */
'use strict';
const Toolbox=(()=>{
  const ids=['open','space','quick','compare','jump'];
  const icons=['layers','cube','pin','pair','position'];
  const names=()=>[L('風格與動效','Styles and motion'),L('3D 空間','3D space'),
    L('3D 快捷卡片','3D shortcuts'),L('對照台','Compare'),L('跳至','Jump')];
  const all=()=>L('全部工具','All tools'),custom=()=>L('自訂工具列','Customize toolbar');
  const label=id=>names()[ids.indexOf(id)];
  const get=()=>S.overview?.lab_tools;
  const key=id=>get()?.layout.keys[id]??({open:'Alt+T',compare:'Alt+C'}[id]||'');
  const keyHint=id=>key(id)?'  ·  '+key(id):'';
  const button=id=>$('lab-'+id);
  const visible=id=>button(id)&&!button(id).hidden?button(id):$('lab-tools');
  const click=(attrs,...parts)=>h('button',{type:'button',...attrs},...parts);
  const press=(e)=>{e.preventDefault();e.stopPropagation()};
  const call=(id)=>{
    const el=button(id);
    if(!el?.isConnected||el.disabled||S.offline||S.dragCards||S.route!=='wall')return;
    el.click(); // Dispatch the original action, including its normal guards, exactly once.
  };
  let watch=null,dropMenu=null;
  function rowInfo(id){
    switch(id){
      case 'open':return Studio.definition(S.style)[1];
      case 'space':return Space.active()?L('回到卡片牆','Back to wall'):Studio.prefs.quality==='flat'?L('純 2D','2D only'):'';
      case 'quick':return Pins.count()+' / 6';
      case 'compare':return S.overview?.lab_desk?.ids?.length?L('已留書籤','Bookmark'):'';
      case 'jump':return '';
    }
  }
  function combo(e){
    if(e.metaKey||e.getModifierState?.('AltGraph')||e.location===3)return '';
    const glyph=e.code?.match(/^(?:Key([A-Z])|Digit([0-9]))$/);
    const k=glyph?(glyph[1]||glyph[2]):/^[a-z0-9]$/i.test(e.key)?e.key.toUpperCase():'';
    return k?[e.ctrlKey&&'Ctrl',e.altKey&&'Alt',e.shiftKey&&'Shift',k].filter(Boolean).join('+'):'';
  }
  function shortcut(e){
    if(!get()||e.defaultPrevented||(!e.altKey&&!e.ctrlKey)||e.metaKey||e.isComposing||e.keyCode===229||
       S.route!=='wall'||S.dragCards||S.draft||S.offline||$('layer').childElementCount||
       e.target.isContentEditable||e.target.closest?.('input,textarea,select,dialog,[role=textbox],[inert],[role=menu]')||
       document.querySelector('dialog[open],#app.lab-drawer,#lab-recovery'))return false;
    const chord=combo(e),id=chord&&ids.find(k=>key(k)===chord);
    if(!id||!button(id)||button(id).disabled)return false;
    e.preventDefault();e.stopImmediatePropagation();
    if(!e.repeat)call(id);
    return true;
  }
  function fit(row,width){
    if(!row?.isConnected||!get()||S.dragCards||!width)return;
    const pins=get().layout.pins;
    const mode=width>=680+pins.length*82?'long':width>=636+pins.length*43?'short':'icons';
    const count=mode==='icons'?Math.min(pins.length,Math.max(0,Math.floor((width-452)/40))):pins.length;
    // A sliding inspector resizes this strip on every animation frame.
    // Leave attributes alone between breakpoints.
    if(row.dataset.tools!==mode)row.dataset.tools=mode;
    for(const id of ids){
      const el=button(id),index=pins.indexOf(id),hide=index<0||index>=count;
      if(!el)continue;
      if(hide&&document.activeElement===el)$('lab-tools')?.focus({preventScroll:true});
      if(el.hidden!==hide)el.hidden=hide;
    }
  }
  function sync(){
    const trigger=$('lab-tools');
    if(!trigger||!get()||S.dragCards)return;
    const row=trigger.closest('.lab-search-row'),strip=trigger.parentNode,pins=get().layout.pins;
    const order=[...pins,...ids.filter(id=>!pins.includes(id))];
    order.forEach((id,i)=>{
      const el=button(id);
      if(!el||el.parentNode!==strip)return;
      if(strip.children[i]!==el)strip.insertBefore(el,strip.children[i]);
      const k=key(id),what=el.getAttribute('aria-label')||label(id);
      const extra=id==='space'&&el.title&&el.title!==what?'  ·  '+el.title:'';
      if(id==='space'||id==='jump')el.title=what+extra+keyHint(id);
      if(k)el.setAttribute('aria-keyshortcuts',k);else el.removeAttribute('aria-keyshortcuts');
    });
    fit(row,row.clientWidth);
  }
  function mount(search,buttons){
    dropMenu?.();watch?.disconnect();
    const trigger=click({id:'lab-tools',class:'lab-button',title:all()+'  ·  '+L('右鍵自訂','Right-click to customize'),
      'aria-label':all(),'aria-haspopup':'menu','aria-expanded':'false',
      onclick:()=>dropMenu?dropMenu(true):show(trigger)},Studio.mark('tools',17),h('span',{text:all()}),Studio.mark('change',12));
    const strip=h('div',{class:'tt-strip',role:'group','aria-label':L('常用工具','Pinned tools')},buttons,trigger);
    const row=h('div',{class:'lab-search-row','data-tools':'icons'},search,strip);
    buttons.forEach((b,i)=>{b.dataset.tool=ids[i];b.hidden=!get().layout.pins.includes(ids[i])});
    for(const b of [...buttons,trigger]){
      const settings=e=>{press(e);if(!S.dragCards)configure(b,b.dataset.tool)};
      b.addEventListener('contextmenu',settings);
      b.addEventListener('keydown',e=>{
        if(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey){settings(e);return}
        if(e.shiftKey||e.ctrlKey||e.altKey||e.metaKey)return;
        if(b===trigger&&['ArrowDown','ArrowUp'].includes(e.key)){
          press(e);show(b,e.key==='ArrowUp');return;
        }
        if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
          const options=[...strip.querySelectorAll('button:enabled:not([hidden])')],n=options.length;
          const i=e.key==='Home'?0:e.key==='End'?n-1:(options.indexOf(b)+(e.key==='ArrowLeft'?-1:1)+n)%n;
          press(e);options[i].focus({preventScroll:true});
        }
      });
    }
    watch=new ResizeObserver(([entry])=>fit(row,entry.contentRect.width));
    watch.observe(row);
    return row;
  }
  // Keep drag targets stationary, even if a background refresh updates the rail.
  document.addEventListener('dragend',()=>{if(get())requestAnimationFrame(()=>Studio.updateButtons())},true);
  function show(trigger,last=false){
    if(!get()||S.dragCards||$('layer').querySelector('.scrim'))return;
    dropMenu?.();closeLayer();
    const panel=h('div',{id:'lab-tool-list',class:'tt-menu',role:'menu','aria-label':all()});
    const scope=new AbortController(),opts={capture:true,signal:scope.signal};
    const focus=i=>{
      const rows=[...panel.querySelectorAll('[role=menuitem]')];
      const el=rows[(i+rows.length)%rows.length];el.focus({preventScroll:true});
      el.scrollIntoView({block:'nearest',behavior:'instant'});
    };
    const place=()=>{
      if(!trigger.isConnected||!panel.isConnected){end();return}
      const r=trigger.getBoundingClientRect(),gap=6;
      const above=r.top-14,below=innerHeight-r.bottom-14,up=below<panel.scrollHeight&&above>below;
      panel.style.maxHeight=Math.max(92,up?above:below)+'px';
      panel.style.top=Math.max(8,up?r.top-gap-panel.offsetHeight:r.bottom+gap)+'px';
      panel.style.left=Math.max(8,Math.min(innerWidth-panel.offsetWidth-8,r.right-panel.offsetWidth))+'px';
    };
    function end(back=false){
      if(scope.signal.aborted)return;
      scope.abort();monitor.disconnect();dropMenu=null;
      trigger.setAttribute('aria-expanded','false');trigger.removeAttribute('aria-controls');panel.remove();
      if(back&&trigger.isConnected)trigger.focus({preventScroll:true});
    }
    const monitor=new MutationObserver(()=>{if(!trigger.isConnected||!panel.isConnected)end()});
    const edit=(e,id)=>{press(e);end(true);configure(trigger,id)};
    for(const [i,id] of ids.entries()){
      const on=get().layout.pins.includes(id),k=key(id),info=rowInfo(id),off=button(id)?.disabled;
      const status=on?L('已釘選','Pinned'):L('未釘選','Not pinned');
      const name=[label(id),info,status,k].filter(Boolean).join(' · ');
      panel.append(click({class:'tt-command','data-command':id,role:'menuitem',tabindex:'-1',
        'aria-label':name,title:name+'  ·  '+L('右鍵自訂','Right-click to customize'),
        'aria-keyshortcuts':k||null,'aria-disabled':String(!!off),'data-pinned':String(on),
        oncontextmenu:e=>edit(e,id),onclick:e=>{
          if(e.target.closest('.tt-status')){edit(e,id);return}
          if(!button(id)?.disabled){end(true);call(id)}
        }},
        Studio.mark(icons[i],17),h('span',{class:'tt-label'},label(id),info?h('small',{text:info}):null),
        k?h('kbd',{text:k}):h('span'),h('span',{class:'tt-status',title:status+' · '+custom()},icon('pin',15))));
    }
    panel.append(click({class:'tt-custom',role:'menuitem',tabindex:'-1',onclick:e=>edit(e),
      oncontextmenu:e=>edit(e)},Studio.mark('motion',16),custom(),Studio.mark('next',13)));
    panel.onkeydown=e=>{
      const el=e.target.closest('button'),items=[...panel.children],index=items.indexOf(el);
      e.stopPropagation();
      if(e.key==='Escape'||e.key==='ArrowLeft'||e.key==='Tab'){press(e);end(true);return}
      if(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey||e.key==='ArrowRight'){edit(e,el?.dataset.command);return}
      if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
        press(e);focus(e.key==='Home'?0:e.key==='End'?-1:index+(e.key==='ArrowUp'?-1:1));
      }
    };
    $('layer').append(panel);dropMenu=end;
    trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls',panel.id);
    monitor.observe($('layer'),{childList:true});
    monitor.observe($('wall').parentNode,{childList:true});
    document.addEventListener('pointerdown',e=>{if(!panel.contains(e.target)&&!trigger.contains(e.target))end()},opts);
    window.addEventListener('resize',place,opts);
    window.addEventListener('blur',()=>end(),{signal:opts.signal});
    place();focus(last?-1:0);
  }
  function configure(anchor,first){
    if(!get()||S.dragCards||S.offline||$('lab-tool-settings')||$('layer').querySelector('.scrim'))return;
    dropMenu?.();closeLayer();
    const {layout,available,defaults}=get(),archive=S.overview.archive.path;
    const draft={pins:[...layout.pins],keys:{...layout.keys}};
    let drag='',recording='',saving=false;
    const dialog=h('dialog',{id:'lab-tool-settings','aria-labelledby':'tt-title'});
    const list=h('div',{class:'tt-list'});
    const status=h('p',{class:'tt-help',role:'status','aria-live':'polite'});
    const note=()=>L('點快捷鍵可重新指定。拖曳已釘選的工具或用左右按鈕調整順序。',
      'Select a shortcut to change it. Drag pinned tools or use the arrows to reorder.');
    const prompt=()=>L('按 Alt 加英數鍵，或 Ctrl + Shift 加數字鍵。Esc 取消。',
      'Press Alt and a letter or digit, or Ctrl + Shift and a digit. Esc cancels.');
    const hint=(msg,error=false)=>{status.textContent=msg||note();status.classList.toggle('tt-warn',error)};
    const special=(cls,tip,fn,...kids)=>click({class:cls,title:tip,'aria-label':tip,onclick:fn},...kids);
    function close(){
      if(saving)return;
      dialog.close();dialog.remove();
      (anchor.isConnected&&!anchor.hidden?anchor:$('lab-tools'))?.focus({preventScroll:true});
    }
    const save=click({class:'btn btn-primary tt-save',onclick:commit},L('儲存','Save'));
    function paint(id,action='tt-pin'){
      recording='';hint();
      const n=draft.pins.length;
      const rows=[...draft.pins,...ids.filter(i=>!draft.pins.includes(i))].map((name,i)=>{
        const text=label(name),pinned=i<n;
        const pinName=pinned?L('取消釘選','Unpin'):L('釘到工具列','Pin to toolbar');
        const pin=special('tt-pin',pinName+' · '+text,()=>{
          if(pinned)draft.pins.splice(i,1);else draft.pins.push(name);
          paint(name);
        },icon('pin',16));
        pin.setAttribute('aria-pressed',String(pinned));
        const prev=special('tt-prev',L('往前移','Move earlier')+' · '+text,()=>move(i,i-1),Studio.mark('prev',15));
        const next=special('tt-next',L('往後移','Move later')+' · '+text,()=>move(i,i+1),Studio.mark('next',15));
        prev.disabled=!pinned||!i;next.disabled=!pinned||i===n-1;
        const setName=L('設定快捷鍵','Set shortcut')+' · '+text;
        const keyButton=special('tt-record',setName,()=>{
          if(recording===name){stop();return}
          stop();recording=name;keyButton.setAttribute('aria-pressed','true');
          keyButton.textContent=L('請按組合鍵','Press keys');hint(prompt());
        },draft.keys[name]||L('設定按鍵','Assign'));
        keyButton.setAttribute('aria-pressed','false');
        keyButton.setAttribute('aria-label',setName+' · '+(draft.keys[name]||L('無','None')));
        const clear=special('tt-clear',L('清除按鍵','Clear shortcut')+' · '+text,()=>assign(name,''),icon('close',14));
        clear.disabled=!draft.keys[name];
        const reset=special('tt-restore',L('恢復原按鍵','Restore shortcut')+' · '+(defaults.keys[name]||L('無','None'))+' · '+text,
          ()=>assign(name,defaults.keys[name]),Studio.mark('reopen',15));
        reset.disabled=draft.keys[name]===defaults.keys[name];
        const handle=h('span',{class:'tt-title',title:pinned?L('拖曳排序','Drag to reorder'):text},
          pinned?h('span',{class:'tt-grip','aria-hidden':'true'}):h('span',{class:'tt-spacer'}),
          Studio.mark(icons[ids.indexOf(name)],16),h('span',{text}));
        const row=h('section',{class:'tt-row','aria-label':text,'data-pref':name,'data-on':String(pinned)},
          pin,handle,h('span',{class:'tt-arrows'},prev,next),keyButton,clear,reset);
        if(pinned){
          handle.draggable=true;
          handle.ondragstart=e=>{
            drag=name;stop();e.dataTransfer.effectAllowed='move';
            e.dataTransfer.setData('application/x-ea-toolbar','order');row.classList.add('tt-held');
          };
          handle.ondragend=()=>{drag='';row.classList.remove('tt-held');for(const el of list.children)el.classList.remove('tt-target')};
          row.ondragover=e=>{if(drag&&drag!==name){e.preventDefault();e.dataTransfer.dropEffect='move';row.classList.add('tt-target')}};
          row.ondragleave=e=>{if(!row.contains(e.relatedTarget))row.classList.remove('tt-target')};
          row.ondrop=e=>{if(!drag)return;press(e);move(draft.pins.indexOf(drag),i);drag=''};
        }
        return row;
      });
      fill(list,rows);
      const target=rows.find(r=>r.dataset.pref===id);
      if(target){
        const focus=target.querySelector('.'+action+':enabled')||target.querySelector('.tt-pin');
        focus.focus({preventScroll:true});focus.scrollIntoView({block:'nearest',behavior:'instant'});
      }
    }
    function stop(){
      if(!recording)return;
      const row=[...list.children].find(el=>el.dataset.pref===recording);
      const el=row.querySelector('.tt-record');
      el.setAttribute('aria-pressed','false');el.textContent=draft.keys[recording]||L('設定按鍵','Assign');
      recording='';hint();
    }
    function assign(id,k){
      const other=ids.find(i=>i!==id&&k&&draft.keys[i]===k);
      if(other){
        hint(L(k+' 已指定給「'+label(other)+'」。請先清除該按鍵，或改用其他組合。',k+' belongs to '+label(other)+'. Clear that shortcut first or choose another.'),true);
        return;
      }
      draft.keys[id]=k;paint(id,'tt-record');
    }
    function move(from,to){
      if(from<0||to<0||to>=draft.pins.length||from===to)return;
      const [moved]=draft.pins.splice(from,1);draft.pins.splice(to,0,moved);
      paint(moved,from>to?'tt-prev':'tt-next');
    }
    async function commit(){
      if(saving||S.overview?.archive?.path!==archive||!get())return;
      stop();saving=true;save.disabled=list.inert=true;
      try{
        const result=await requestData('/api/lab/tools',{archive,layout:draft});
        if(S.overview?.archive?.path===archive&&get()){
          get().layout=result;Studio.updateButtons();Pins.sync();
        }
        saving=false;close();
      }catch(err){saving=false;save.disabled=list.inert=false;hint(err.message,true);save.focus()}
    }
    function keys(e){
      e.stopPropagation();
      if(e.isComposing||e.keyCode===229||saving)return;
      if(recording){
        if(e.key==='Tab'){stop();return}
        if(['Control','Alt','Shift','Meta','AltGraph'].includes(e.key))return;
        press(e);
        if(e.key==='Escape'){stop();return}
        if(e.repeat)return;
        const k=combo(e);
        if(!k||!available.includes(k)){
          hint(k==='Alt+B'?L('Alt+B 已用於將卡片帶入 3D。','Alt+B sends a card to 3D.'):
            L('這組按鍵保留給輸入、系統或其他功能。','Reserved for typing, the system or another action.')+' '+prompt(),true);
          return;
        }
        assign(recording,k);return;
      }
      const row=e.target.closest('.tt-row');
      if(e.key==='Escape'){press(e);close();return}
      if(!row||!e.key.startsWith('Arrow'))return;
      const rows=[...list.children],i=rows.indexOf(row);
      press(e);
      if(e.altKey&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&i<draft.pins.length){
        move(i,i+(['ArrowUp','ArrowLeft'].includes(e.key)?-1:1));return;
      }
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        const other=rows[(i+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length];
        (other.querySelector('.'+e.target.className+':enabled')||other.querySelector('.tt-pin')).focus();
      }else{
        const buttons=[...row.querySelectorAll('button:enabled')],ix=buttons.indexOf(e.target);
        buttons[(ix+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length].focus();
      }
    }
    dialog.append(h('div',{class:'tt-head'},
      h('div',{},h('small',{text:'EA   /   TOOLBAR'}),h('h2',{id:'tt-title',text:custom()})),
      special('tt-close',L('關閉','Close'),close,icon('close',17))),
      h('div',{class:'tt-legend'},h('span',{text:L('釘選與順序','Pins & order')}),h('span',{text:L('快捷鍵','Shortcut')})),
      list,status,h('div',{class:'tt-foot'},
        h('span',{text:L('僅套用於這個資料庫','For this archive only')}),
        click({class:'btn tt-cancel',onclick:close},L('取消','Cancel')),save));
    dialog.onkeydown=keys;dialog.oncancel=e=>{e.preventDefault();close()};
    dialog.onpointerdown=e=>{if(!e.target.closest('.tt-record'))stop()};
    dialog.onfocusin=e=>{if(recording&&e.target.closest('.tt-row')?.dataset.pref!==recording)stop()};
    dialog.oncontextmenu=e=>e.preventDefault();
    document.body.append(dialog);dialog.showModal();paint(first||draft.pins[0]||ids[0]);
  }
  return {mount,shortcut,sync,visible,key,keyHint};
})();
