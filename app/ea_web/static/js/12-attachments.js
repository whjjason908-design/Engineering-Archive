/* Motion Lab 16 · take original files directly from the work wall.
   The clipboard receives exactly the user-confirmed IDs. The server resolves
   them against this archive and rechecks the original bytes at handoff. */
'use strict';
const TakeFiles = (() => {
  ICONS.tfPaperclip = '<path d="m6.4 10.7 5.2-5.2a1.6 1.6 0 0 1 2.3 2.3l-6.2 6.1a3.1 3.1 0 0 1-4.4-4.4l6.4-6.4a4.6 4.6 0 1 1 6.5 6.5L9.8 16"/>';
  ICONS.tfCopy = '<rect x="6" y="6" width="10" height="10" rx="1.8"/><path d="M3.6 12H3a1.3 1.3 0 0 1-1.3-1.3V3A1.3 1.3 0 0 1 3 1.7h7.7A1.3 1.3 0 0 1 12 3v.6"/>';
  ICONS.tfGrip = '<path d="M6 4h.1M12 4h.1M6 9h.1M12 9h.1M6 14h.1M12 14h.1" stroke-width="2.6" stroke-linecap="round"/>';
  const endpoint = '/api/lab/files';
  const limit = 300;
  let active = null, enterTimer = 0, sending = false, dragging = false;
  const available = () => S.route === 'wall' && !!S.overview?.lab_transfers && !S.offline &&
    !$('wall')?.closest('[inert]') && !$('wall-scroll')?.inert && !Space.active();
  const ref = c => ({id:c.id,revision:c.revision});
  const safe = a => a && a.present!==false && !a.folder && !PROGRAM.test(a.name) &&
    !/\.(pif|cpl|msc|appref-ms|appx|msix|scf)$/i.test(a.name);
  // Only explicit copy actions include EXEs. Keep launches and external
  // drags separate so neither a filter nor a drag can run a program.
  const exe = f => !!f && !f.folder && f.kind!=='folder' && /\.exe$/i.test(f.name);
  const copyable = f => safe(f) || (exe(f) && f.present!==false);
  const single = (card, accepts=safe) => card.attachments?.length===1 && accepts(card.attachments[0]);
  const copyOnly = () => L('僅供複製','Copy only');
  const noDrag = () => toast(L('選取中有 EXE，請按 Ctrl+C 複製。','Selection includes an EXE. Press Ctrl+C to copy.'));
  const formatCount = n => L(n+' 份附件',n+(n===1?' file':' files'));
  const takeLabel = () => L('複製檔案','Copy files');
  const reasonText = reason => ({
    folder:L('資料夾','Folder'),program:L('僅限原位置','Use original location'),
    unavailable:L('原檔不在此處','Unavailable'),duplicate:L('同一原檔','Same original')
  })[reason] || '';
  const warnChanged = () => toast(L('搜尋或卡片已更新，請重新選取。','Search or cards changed. Select the files again.'),'error');

  // An action read from the context menu has no query. Resolve that one
  // card from the current wall before deriving its original attachment IDs.
  function filter(cards) {
    if (cards.length===1&&S.query&&!cards[0].proof) {
      const view=S.cards.find(c=>c.id===cards[0].id&&c.revision===cards[0].revision);
      if (view) cards=[view];
    }
    return SearchSources.picks(cards);
  }
  function grouped(list) {
    const cards = new Map();
    for (const f of list) {
      if (!cards.has(f.card.id)) cards.set(f.card.id,{...ref(f.card),files:[]});
      cards.get(f.card.id).files.push(f.id);
    }
    return [...cards.values()];
  }
  function hide(focus=false) {
    clearTimeout(enterTimer);
    active?.dismiss(focus);
  }
  async function send(action, cards, owner=null) {
    if (!available() || sending || !cards.length || (owner && owner!==active)) return;
    const count=cards.reduce((n,c)=>n+c.files.length,0);
    if (count>limit) { toast(L('一次最多可取用 300 份附件。','Choose at most 300 files.'),'error'); return; }
    // Only the latest selection is on the clipboard. Retain unrelated
    // messages (including Undo) while replacing the previous copy receipt.
    if(action==='copy')$('toasts').querySelector('.toast-files-copied')?.remove();
    sending=true;
    dragging=action==='drag';
    if (owner) {
      owner.pinned=true;
      owner.root.setAttribute('aria-busy','true');
      owner.sync();
    }
    try {
      const result=await requestData(endpoint,{action,cards});
      if (!result.done && action==='copy') {
        toast(L('沒有複製檔案，請確認原檔仍可使用。','No files copied. Check that the originals are available.'),'error');
      }
      if (result.done) {
        if (owner===active) hide(!dragging);
        if (!dragging) toast(L('已複製 '+result.done+' 份檔案，可按 Ctrl+V 貼上。',
          'Copied '+result.done+(result.done===1?' file':' files')+'. Paste with Ctrl+V.'),'files-copied');
      }
    } catch (error) {
      toast(error.message,'error');
    } finally {
      sending=dragging=false;
      if (owner && owner===active) {
        owner.root.removeAttribute('aria-busy');
        owner.sync();
      }
    }
  }
  function copy(cards,anchor) {
    if (!cards.length || !available() || sending) return;
    if (cards.some(c=>S.selected.has(c.id) && S.selected.get(c.id)!==c.revision)) {warnChanged();return;}
    if (cards.length===1 && single(WallPages.view(cards[0]),copyable)) {
      hide();
      const c=WallPages.view(cards[0]);
      return send('copy',[{...ref(c),files:[c.attachments[0].id]}]);
    }
    return show(cards,anchor,true);
  }
  function selectedOr(card) {
    return S.selected.has(card.id) && S.selected.size>1 ? Windowed.picked() : [card];
  }
  function onMenu(card, anchor) {
    return copy(selectedOr(card),anchor);
  }
  function menuText(card) {
    if (!S.overview?.lab_transfers) return '';
    if (S.selected.has(card.id) && S.selected.size>1)
      return L('複製所選檔案…','Copy selected files…');
    if (!card.attachments.some(copyable)) return '';
    return card.attachments.length===1 ? L('複製檔案','Copy file') : takeLabel()+'…';
  }
  function batchButton() {
    if (!S.overview?.lab_transfers) return null;
    return h('button',{class:'btn tf-batch',type:'button',title:takeLabel()+' · Ctrl+C',
      onclick:e=>copy(Windowed.picked(),e.currentTarget)},icon('tfCopy',15),takeLabel());
  }
  function countButton(card) {
    const count=card.attachments?.length||0;
    if (count<2||!S.overview?.lab_transfers) return null;
    const rule=filter([card]), hits=rule.narrow?card.attachments.filter(rule.accepts).length:count;
    const reduced=hits>0&&hits<count;
    const caption=reduced?L('符合 '+hits+' 份，共 '+count+' 份附件',hits+' of '+count+' files match'):formatCount(count);
    const trigger=h('button',{type:'button',class:'tf-trigger',draggable:'false',
      'aria-label':caption,'aria-haspopup':'dialog','aria-expanded':'false',
      title:caption+L(' · 停留或點按挑選附件',' · Hover or click to choose files')},
      icon('tfPaperclip',14),h('span',{class:'tf-long',text:reduced ? L(hits+' / '+count+' 份',hits+' / '+count+' files'):caption}),
      h('span',{class:'tf-mini',text:reduced?hits+'/'+count:count}));
    trigger.addEventListener('pointerenter',e=>{
      clearTimeout(enterTimer);
      if (active?.anchor===trigger) {active.stay();return;}
      if (e.pointerType!=='mouse'||e.buttons||S.dragCards||active?.pinned) return;
      enterTimer=setTimeout(()=>{
        if (trigger.isConnected && trigger.matches(':hover') && !active?.pinned &&
            !S.dragCards && (!$('layer').children.length || active)) show([card],trigger,false);
      },260);
    });
    trigger.addEventListener('pointerleave',()=>{
      clearTimeout(enterTimer);
      if (active?.anchor===trigger) active.leave();
    });
    trigger.addEventListener('click',e=>{
      e.stopPropagation();clearTimeout(enterTimer);
      if (active?.anchor===trigger) {
        if (active.pinned) hide(true);
        else {active.pinned=true;active.stay();active.root.focus({preventScroll:true});}
      } else show([card],trigger,true);
    });
    trigger.addEventListener('dragstart',e=>{e.stopPropagation();e.preventDefault();});
    return trigger;
  }

  function makeRow(f, menu) {
    const source=f.source;
    const reason=reasonText(f.reason),onlyCopy=!f.reason&&exe(f);
    const check=h('input',{type:'checkbox',class:'tf-check',disabled:!!reason,checked:f.chosen,
      'aria-label':[f.name,source,f.hint].filter(Boolean).join(' · '), onchange:()=>{
        menu.pinned=true;f.chosen=check.checked;menu.sync();
      }});
    const where=h('span',{class:'tf-origin'}, menu.multi?h('span',{text:f.card.title}):null,
      h('span',{class:'tf-folder',dir:'rtl'},h('bdi',{text:source,dir:'ltr'})));
    const line=h('label',{class:'tf-row',title:f.path,'data-id':f.id,'data-kind':f.kind,
      draggable:reason||onlyCopy?'false':'true','data-disabled':reason?'true':null},
      check, h('span',{class:'tf-kind',text:f.ext||'FILE'}),
      h('span',{class:'tf-info'},h('strong',{text:f.name}),where,
        f.hint?h('span',{class:'tf-evidence',text:f.hint,title:f.hint,'data-related':f.priority===2?'yes':null}):null),
      reason||onlyCopy?h('span',{class:'tf-reason',text:reason||copyOnly()}):icon('tfGrip',16));
    if(S.overview?.lab_pages)QuickPages.bind(line,f.card,f,check);
    line.addEventListener('dragstart',e=>{
      e.preventDefault();e.stopPropagation();
      if (reason || !e.isTrusted || active!==menu || sending) return;
      const chosen=f.chosen?menu.list.filter(x=>x.chosen):[f];
      if(chosen.some(exe))return noDrag();
      send('drag',grouped(chosen),menu);
    });
    f.check=check;f.element=line;
    return line;
  }
  function populate(menu,cards,rule) {
    const {root,multi}=menu;
    const list=menu.list=cards.flatMap(c=>c.files.map(f=>({...f,card:c,
      hint:rule.hint(f), priority:rule.rank(f)})).sort((a,b)=>a.priority-b.priority));
    // For repeated basenames show enough parent directories to tell the
    // links apart. Otherwise prefer the card's date to a shared root name.
    const paths=new Map();
    for(const f of list) {
      const name=f.name.toLowerCase();
      f.parts=f.path.split(/[\\/]/).slice(0,-1);
      if(!paths.has(name)) paths.set(name,[]);
      paths.get(name).push(f);
    }
    for(const f of list) {
      const same=paths.get(f.name.toLowerCase());
      let n=2;
      const suffix=x=>x.parts.slice(-n).join(' / ');
      while(n<f.parts.length && same.some(x=>x!==f&&x.path!==f.path&&suffix(x)===suffix(f))) n++;
      f.source=multi && same.length===1 && f.card.date ? f.card.date :
        (f.parts.at(-1)==='synthetic_sources' && same.length===1 ? L('實驗範例','Lab samples') : suffix(f)||f.path);
    }
    const shown=rule.narrow?list.filter(rule.accepts):[];
    const filtered=shown.length>0;
    const primary=filtered?shown:list;
    const rest=filtered?list.filter(f=>!rule.accepts(f)):[];
    const matches=primary.filter(f=>!f.reason);
    for (const f of list) f.chosen=multi&&filtered&&matches.length<=limit&&!f.reason&&!exe(f)&&rule.precheck(f);
    const empty=cards.filter(c=>!c.files.length).length;
    const scope=multi?L(cards.length+' 張卡片',cards.length+' cards'):cards[0].title;
    const desc=filtered?L('符合 '+rule.description+' · '+shown.length+' 份',shown.length+' matching · '+rule.description)
      : formatCount(list.length);
    const title=multi?L('取用所選附件','Selected attachments'):L('取用附件','Attachments');
    const cancel=h('button',{class:'tf-close',type:'button','aria-label':L('關閉','Close'),onclick:()=>hide(true)},icon('close',17));
    const head=h('div',{class:'tf-head'},icon('tfPaperclip',19),h('div',{class:'tf-info'},
      h('b',{class:'tf-heading',text:title}),h('span',{class:'tf-scope',text:scope,title:scope})),cancel);
    const mark=h('input',{type:'checkbox','aria-label':L('選取目前可見檔案','Select visible files')});
    const markLabel=h('span',{text:L('全選','All')});
    const nav=h('div',{class:'tf-nav'},h('label',{},mark,markLabel),
      h('span',{text:desc,title:desc}));
    const body=h('div',{class:'tf-body'});
    const extra=h('div',{class:'tf-more-files',hidden:true});
    const more=h('button',{type:'button',class:'tf-more','aria-expanded':'false'});
    const moreLabel=()=>{
      const n=rest.filter(f=>f.chosen).length;
      const label=extra.hidden ? L('顯示另外 '+rest.length+' 份', 'Show '+rest.length+' more')
        : L('收起其他附件','Collapse other files');
      more.textContent=label+(n?L(' · 已選 '+n+' 份',' · '+n+' selected'):'');
    };
    more.onclick=()=>{
      menu.pinned=true;extra.hidden=!extra.hidden;
      more.setAttribute('aria-expanded',String(!extra.hidden));
      menu.sync();menu.place();
      if(!extra.hidden)extra.firstElementChild?.scrollIntoView({block:'nearest',behavior:'instant'});
    };
    body.append(...primary.map(f=>makeRow(f,menu)));
    if (rest.length) {
      extra.append(...rest.map(f=>makeRow(f,menu))); body.append(more,extra);
    }
    if (empty) body.append(h('p',{class:'tf-empty',text:L(empty+' 張卡片沒有附件。',empty+' cards have no attachments.')}));
    const status=h('span',{class:'tf-count','aria-live':'polite'});
    const submit=h('button',{type:'button',class:'btn btn-primary tf-submit',
      onclick:()=>menu.confirm()},icon('tfCopy',15),takeLabel());
    const foot=h('div',{class:'tf-foot'},status,submit);
    const visible=()=>extra.hidden?matches:list.filter(f=>!f.reason);
    mark.onchange=()=>{
      menu.pinned=true;
      for (const f of visible()) f.chosen=mark.checked;
      menu.sync();
    };
    menu.confirm=()=>{
      if (!submit.disabled && !sending) return send('copy',grouped(list.filter(f=>f.chosen)),menu);
    };
    menu.sync=()=>{
      const shown=visible(), chosen=list.filter(f=>f.chosen), n=chosen.length;
      const selected=shown.filter(f=>f.chosen).length;
      mark.checked=shown.length>0&&shown.length===selected;
      markLabel.textContent=rest.length&&extra.hidden?L('全選顯示的 '+shown.length+' 份','All '+shown.length+' shown'):L('全選','All');
      mark.indeterminate=selected>0&&selected<shown.length;
      mark.disabled=!shown.length||sending;
      for (const f of list) {
        f.check.checked=f.chosen; f.check.disabled=!!f.reason||sending;
        f.element.classList.toggle('tf-on',f.chosen);
      }
      if(rest.length) moreLabel();
      status.textContent=n>limit?L('一次最多 300 份','300 files maximum'):
        sending?L('正在取用…','Sending…'):
        n?L('已選 '+n+' 份','Selected '+n):
        shown.some(exe)?L('勾選後複製檔案','Select files to copy'):
        list.some(f=>!f.reason)?L('可直接拖曳檔案','Drag files out'):L('沒有可取用的原檔','No originals available');
      submit.disabled=!n||n>limit||sending;
      submit.title=n?L('複製 '+n+' 份 · Enter','Copy '+n+' · Enter'):L('請先勾選檔案','Choose files first');
    };
    root.setAttribute('aria-label',title);
    root.removeAttribute('aria-busy');
    fill(root,head,nav,body,foot);
    menu.sync();menu.place();
  }

  function show(cards,anchor,pin) {
    if (!cards.length || !available() || sending) return;
    if (cards.length>limit) {toast(L('一次最多可挑選 300 張卡片。','Choose at most 300 cards.'),'error');return;}
    if (anchor?.matches('.tf-batch') && !anchor.getClientRects().length)
      anchor=$('batch').querySelector('[data-pop=batch]') || anchor;
    hide();SearchSources.hide();closeLayer();
    const stop=new AbortController(), {signal}=stop;
    const wall=$('wall-scroll'), layer=$('layer');
    const root=h('div',{class:'tf-panel',id:'take-files',role:'dialog',tabindex:'-1',
      'aria-label':L('挑選附件','Choose files'),'aria-busy':'true'},
      h('div',{class:'tf-loading',text:L('讀取附件…','Reading attachments…')}));
    const multi=cards.length>1;
    const rule=filter(cards), token=S.loadSeq, wallY=wall.scrollTop;
    let leaveTimer;
    const observer=new MutationObserver(()=>{
      if(!root.isConnected || !anchor?.isConnected || S.loadSeq!==token || !available()) dismiss();
    });
    function dismiss(focus=false) {
      if (signal.aborted) return;
      clearTimeout(leaveTimer);stop.abort();observer.disconnect();
      if (anchor?.matches('.tf-trigger')) anchor.setAttribute('aria-expanded','false');
      root.remove();
      if (active===menu) active=null;
      if (focus && anchor?.isConnected) anchor.focus({preventScroll:true});
    }
    function place() {
      if(signal.aborted)return;
      const r=anchor?.getBoundingClientRect();
      const w=root.offsetWidth, height=root.offsetHeight, pad=8;
      const clamp=(x,max)=>Math.max(pad,Math.min(x,max-pad));
      const side=!multi && r && (r.right+w+12<innerWidth||r.left>w+12);
      let x=(innerWidth-w)/2,y=(innerHeight-height)/2;
      if(r && r.width && r.height && r.bottom>0 && r.top<innerHeight) {
        if (side) {
          x=r.right+w+12<innerWidth?r.right+5:r.left-w-5;
          y=r.top-8;
        } else {
          x=multi?r.left:r.left+r.width/2-w/2;
          y=r.bottom+height+14<innerHeight?r.bottom+6:r.top-height-6;
          if(y<pad && r.top<innerHeight/2)y=r.bottom+6;
        }
      }
      root.style.left=clamp(x,innerWidth-w)+'px';
      root.style.top=clamp(y,innerHeight-height)+'px';
    }
    const stay=()=>clearTimeout(leaveTimer);
    const leave=()=>{
      stay();
      if(!menu.pinned)leaveTimer=setTimeout(()=>{
        if (!menu.pinned&&!root.matches(':hover')&&!anchor?.matches(':hover')) dismiss();
      },340);
    };
    const menu=active={anchor,root,multi,pinned:pin,dismiss,place,stay,leave,confirm(){},sync(){}};
    if (anchor?.matches('.tf-trigger')) anchor.setAttribute('aria-expanded','true');
    layer.append(root);place();
    if (pin) root.focus({preventScroll:true});
    observer.observe(layer,{childList:true});
    observer.observe($('grid'),{childList:true});
    root.addEventListener('pointerenter',stay);
    root.addEventListener('pointerleave',leave);
    root.addEventListener('pointerdown',()=>{stay();menu.pinned=true;});
    root.addEventListener('focusin',()=>{stay();menu.pinned=true;});
    const outside=e=>{
      if(e.target.closest?.('#page-preview'))return;
      if (!root.contains(e.target) && !anchor?.closest('.tf-trigger')?.contains(e.target)) dismiss();
    };
    document.addEventListener('pointerdown',outside,{signal,capture:true});
    document.addEventListener('focusin',outside,{signal,capture:true});
    window.addEventListener('resize',place,{signal});
    wall.addEventListener('scroll',()=>{if (wall.scrollTop!==wallY && !menu.pinned) dismiss();},{signal,passive:true});
    document.addEventListener('keydown',e=>{
      if (e.isComposing || e.defaultPrevented) return;
      if (e.key==='Escape') {
        e.preventDefault();e.stopPropagation();dismiss(root.contains(e.target));return;
      }
      if (!root.contains(e.target)) return;
      const choices=[...root.querySelectorAll('input.tf-check:enabled')].filter(el=>el.getClientRects().length);
      if (e.key==='Enter' && !e.target.closest('button')) {
        if (!e.repeat) menu.confirm();
      } else if (['ArrowUp','ArrowDown','Home','End'].includes(e.key) && choices.length) {
        const n=choices.indexOf(e.target), len=choices.length;
        choices[e.key==='Home'?0:e.key==='End'?len-1:
          e.key==='ArrowUp'?(n<=0?len-1:n-1):(n+1)%len].focus();
      } else return;
      e.stopPropagation();e.preventDefault();
    },{signal,capture:true});
    requestData(endpoint,{action:'inspect',cards:cards.map(ref)},signal).then(data=>{
      if (signal.aborted) return;
      if (!available() || token!==S.loadSeq || !anchor.isConnected) {dismiss();return;}
      populate(menu,data.cards,rule);
    }).catch(error=>{
      if (signal.aborted) return;
      dismiss();toast(error.message,'error');
    });
  }

  // Only explicit work-wall copy shortcuts can leave this page. Preserve the
  // standard text-selection, editor, inspector and form-control shortcuts.
  document.addEventListener('keydown',e=>{
    if (!e.isTrusted||e.defaultPrevented||e.isComposing||e.keyCode===229||
        !e.ctrlKey||e.altKey||e.shiftKey||e.metaKey||e.key.toLowerCase()!=='c'||
        !available()||S.dragCards||!window.getSelection()?.isCollapsed) return;
    const el=e.target;
    if (el.isContentEditable || el.closest('textarea,select,input:not([type=checkbox]),#detail,#page,#rail,.scrim')) return;
    if (active?.root.contains(el)) {
      e.preventDefault();
      if (!e.repeat) active.confirm();
      return;
    }
    if ($('layer').children.length&&!active) return;
    if (el!==document.body && !el.closest('#wall')) return;
    const row=el.closest('#grid > .card[data-id]');
    const cards=S.selected.size?Windowed.picked():row?[S.cards[row.archiveIndex]].filter(Boolean):[];
    if (!cards.length) return;
    e.preventDefault();
    if (e.repeat) return;
    const anchor=cards.length===1 ?
      [...$('grid').querySelectorAll(':scope > .card')].find(x=>x.dataset.id===cards[0].id) : null;
    copy(cards,anchor?.querySelector('.tf-trigger')||anchor||$('batch').querySelector('.tf-batch')||$('batch'));
  });

  // A single-file card has two destinations. While inside the work wall,
  // keep EA's card IDs and existing drop targets. Hand off file IDs only
  // when crossing the window edge. Never transfer a whole set by accident.
  function dragCard(e,card) {
    if (!e.isTrusted||!available()||sending||
        (S.selected.has(card.id)&&S.selected.size>1)) return false;
    if (e.target.closest('.tf-trigger,.src-trigger,.pick-wrap,.i-tools')) {e.preventDefault();return true;}
    hide();
    const source=e.currentTarget, row=S.cards[source.archiveIndex];
    const entry=row && WallPages.view(row);
    if (!entry||entry.id!==card.id||entry.revision!==card.revision) {e.preventDefault();warnChanged();return true;}
    if (!single(entry)) return false;
    e.preventDefault();e.stopPropagation();
    const file=entry.attachments[0], handle=new AbortController(), {signal}=handle;
    const items=[ref(entry)];
    S.dragCards=items;S.dragOrigin=source;
    document.body.classList.add('dragging-cards');
    const visual=h('div',{class:'tf-ghost'},icon('tfPaperclip',15),h('strong',{text:file.name}));
    document.body.append(visual);
    const data=new DataTransfer();
    data.setData('application/x-ea-cards',JSON.stringify([entry.id]));
    let last=null,watchdog;
    function finish() {
      handle.abort();clearTimeout(watchdog);
      visual.remove();
      if (S.dragCards===items) endCardDrag();
    }
    function handoff() {
      if (signal.aborted) return;
      finish();
      if (source.isConnected && S.cards[source.archiveIndex]?.id===entry.id)
        send('drag',[{...ref(entry),files:[file.id]}]);
    }
    function notify(target,type,ev) {
      if(!target) return;
      target.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,
        clientX:ev.clientX,clientY:ev.clientY,dataTransfer:data}));
    }
    function move(ev) {
      if (!(ev.buttons&1) || !source.isConnected || S.route!=='wall') {finish();return;}
      const x=ev.clientX,y=ev.clientY;
      if (x<=1||y<=1||x>=innerWidth-1||y>=innerHeight-1) {handoff();return;}
      const target=document.elementFromPoint(x,y);
      if(last!==target){notify(last,'dragleave',ev);last=target;}
      notify(target,'dragover',ev);
      visual.style.transform='translate('+(x+12)+'px,'+(y+14)+'px)';
    }
    window.addEventListener('mousemove',move,{signal,capture:true});
    window.addEventListener('mouseout',ev=>{
      if (!ev.relatedTarget && ev.buttons&1) handoff();
    },{signal,capture:true});
    window.addEventListener('blur',handoff,{signal});
    window.addEventListener('mouseup',ev=>{
      const target=document.elementFromPoint(ev.clientX,ev.clientY);
      if (ev.button===0 && target) notify(target,'drop',ev);
      finish();
    },{signal,capture:true});
    window.addEventListener('keydown',ev=>{
      if(ev.key==='Escape'){ev.stopPropagation();ev.preventDefault();finish();}
    },{signal,capture:true});
    // Cancel the click some browsers synthesize after a prevented dragstart.
    const ignore=ev=>{
      ev.preventDefault();ev.stopImmediatePropagation();
    };
    window.addEventListener('click',ignore,{capture:true,once:true});
    signal.addEventListener('abort',()=>setTimeout(()=>window.removeEventListener('click',ignore,true),75));
    watchdog=setTimeout(finish,60000);
    move(e);
    return true;
  }
  function take(action,card,files) {
    if (!['drag','copy'].includes(action) || !files.length) return;
    if (!enabledHere()) {
      if (action==='copy') toast(sending ? L('正在取用上一批檔案。','The previous transfer is still running.') :
        L('現在無法複製。請確認連線並回到工作牆。','Cannot copy now. Check the connection and return to the wall.'),'error');
      return;
    }
    if (action==='drag'&&files.some(exe)) return noDrag();
    const accepts=action==='copy'?copyable:safe;
    if (S.detail?.id!==card.id || S.detail.revision!==card.revision ||
        !files.every(f=>accepts(f)&&card.attachments.some(a=>a.id===f.id&&a.path===f.path&&a.name===f.name))) {
      warnChanged();return;
    }
    hide();
    return send(action,[{...ref(card),files:files.map(f=>f.id)}]);
  }
  const enabledHere = () => available() && !sending;
  return {countButton,batchButton,menuText,onMenu,dragCard,hide,take,safe,copyable,
    dragging:()=>dragging, enabled:()=>!!S.overview?.lab_transfers};
})();
