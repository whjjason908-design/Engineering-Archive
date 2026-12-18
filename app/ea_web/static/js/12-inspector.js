/* Motion Lab 16. The work wall and inspector share attachment IDs, the
   server-verified file hand-off, and the evidence for this exact search. */
'use strict';
const Inspector = (() => {
  ICONS.iNote='<path d="M2 2h14v9l-5 5H2zM11 16v-5h5M5.5 5.5H12M5.5 8.5H9"/>';
  ICONS.iZoom='<circle cx="7.3" cy="7.3" r="5.4"/><path d="M11 11l5.5 5.5M7.3 4.8v5M4.8 7.3h5"/>';
  ICONS.iMore='<path d="M3 9h.1M9 9h.1M15 9h.1" stroke-width="2.7" stroke-linecap="round"/>';
  ICONS.iLaunch='<path d="M7 4H2v12h12v-5M8 10l8-8M9 2h7v7"/>';
  let memo = null, noteTimer = 0, panelState = null;
  const button = (cls,text,click,...inside) => h('button',{type:'button',class:cls,title:text,'aria-label':text,onclick:click},inside);
  const small = (cls,text,click) => button('btn btn-small '+cls,text,click,text);
  const noteLabel = () => L('個人備註','My notes');
  const hide = () => {clearTimeout(noteTimer); memo?.dismiss();};
  const reset = () => { panelState=null; hide(); };
  const picture = c => ['image','manual','pptx'].includes(c.cover?.mode) && !failedCovers.has(coverAddress(c));
  const zoomLabel = () => L('放大封面','Enlarge cover');
  const ignoreDrag = e=>{e.preventDefault(); e.stopPropagation();};

  // This is the same static cover as the one on the card. The regular
  // attachment viewer is separate, with its original file preview actions.
  function enlarge(c,anchor) {
    if (!picture(c)) {toast(L('沒有可放大的封面。','No cover available.'));return;}
    // A cover is a temporary layer. If the user just clicked a card, its
    // still-loading details must finish behind the picture.
    hide(); closeLayer(); clearTimeout(followTimer);
    const layer=$('layer'), source=coverAddress(c), handle=new AbortController();
    const img=h('img',{class:'i-picture',draggable:'false',alt:c.title});
    const size=h('output',{'aria-live':'polite'});
    const stage=h('div',{class:'i-stage',tabindex:'0'},img);
    let scale=1, x=0,y=0, drag=null;
    const close=()=>{
      if(!screen.isConnected)return;
      closeLayer();handle.abort();anchor?.focus({preventScroll:true});
    };
    const fit=()=>{
      const clamp=(offset,space,extent)=>{
        const limit=Math.max(0,(extent*scale-space)/2);
        return Math.min(limit,Math.max(-limit,offset));
      };
      x=clamp(x,stage.clientWidth,img.clientWidth);
      y=clamp(y,stage.clientHeight,img.clientHeight);
      img.style.transform='translate3d('+x+'px,'+y+'px,0) scale('+scale+')';
      size.textContent=Math.round(scale*100)+'%';
      stage.classList.toggle('i-can-pan',scale>1);
    };
    const zoom=(factor,ev)=>{
      const rect=stage.getBoundingClientRect();
      const px=ev?ev.clientX-rect.left-rect.width/2:0;
      const py=ev?ev.clientY-rect.top-rect.height/2:0;
      const next=Math.max(1,Math.min(12,scale*factor));
      x=px-(px-x)*next/scale; y=py-(py-y)*next/scale; scale=next; fit();
    };
    const resetSize=()=>{x=y=0;scale=1;fit();};
    const exit=button('i-photo-key',L('關閉大圖','Close image'),close,icon('close',18));
    const screen=h('div',{class:'scrim scrim-dark i-photo',role:'dialog','aria-modal':'true','aria-label':zoomLabel()},
      h('div',{class:'i-photo-bar'},h('strong',{text:c.title}),exit),stage,
      h('div',{class:'i-photo-bottom'},button('i-photo-key',L('縮小','Zoom out'),()=>zoom(.8),'−'),size,
        button('i-photo-key',L('放大','Zoom in'),()=>zoom(1.25),'+'),
        button('i-photo-key',L('適合視窗','Fit to window'),resetSize,L('適合視窗','Fit')),
        h('span',{text:L('滾輪縮放 · 拖曳平移 · Esc 關閉','Wheel to zoom · Drag to pan · Esc to close')})));
    stage.addEventListener('wheel',e=>{e.preventDefault();e.stopPropagation();zoom(Math.exp(-Math.max(-240,Math.min(240,e.deltaY*(e.deltaMode?20:1)))*.0024),e);},{passive:false});
    stage.addEventListener('pointerdown',e=>{
      if(e.button!==0||!e.isPrimary)return;
      stage.focus({preventScroll:true});
      drag={id:e.pointerId,x:e.clientX-x,y:e.clientY-y};
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove',e=>{
      if(!drag||drag.id!==e.pointerId)return;
      x=e.clientX-drag.x;y=e.clientY-drag.y;fit();
    });
    stage.addEventListener('lostpointercapture',()=>{drag=null;});
    stage.addEventListener('dblclick',e=>scale===1?zoom(2,e):resetSize());
    screen.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      e.stopPropagation();
      if(e.key==='Escape'){e.preventDefault();close();}
      else if(e.key==='+'||e.key==='='){e.preventDefault();zoom(1.25);}
      else if(e.key==='-'){e.preventDefault();zoom(.8);}
      else if(e.key==='0'){e.preventDefault();resetSize();}
      else if(e.key==='Tab'){
        const items=[...screen.querySelectorAll('button,.i-stage')], at=items.indexOf(document.activeElement);
        e.preventDefault();items[(at+items.length+(e.shiftKey?-1:1))%items.length].focus({preventScroll:true});
      }
    });
    img.addEventListener('load',fit);
    img.addEventListener('error',()=>{if(screen.isConnected){close();toast(L('封面目前無法載入。','Cover unavailable.'),'error');}});
    window.addEventListener('resize',fit,{signal:handle.signal});
    const watcher=new MutationObserver(()=>{if(!screen.isConnected){watcher.disconnect();handle.abort();}});
    watcher.observe(layer,{childList:true});
    layer.append(screen); img.src=source;fit();stage.focus({preventScroll:true});
  }

  function thumb(c) {
    if(!picture(c))return null;
    const img=h('img',{class:'cover-img',alt:'',draggable:'false',decoding:'async',src:coverAddress(c)});
    const view=button('i-thumb kind-'+(c.kind||'file'),zoomLabel(),e=>enlarge(c,e.currentTarget),img,icon('iZoom',13));
    img.addEventListener('error',()=>view.remove());
    return view;
  }

  function showMemo(c,trigger,pinned) {
    if(!trigger.isConnected||!c.notes?.trim()||S.dragCards||Space.active())return;
    hide(); closeLayer();
    const anchor=trigger.closest('article'), layer=$('layer'), ac=new AbortController(), {signal}=ac;
    const note=h('div',{class:'i-memo-copy',text:c.notes,tabindex:'0'});
    const close=button('i-memo-close',L('關閉備註','Close note'),()=>dismiss(true),icon('close',15));
    const root=h('aside',{class:'i-memo',role:'dialog','aria-label':noteLabel()},
      h('div',{class:'i-memo-head'},icon('iNote',16),h('strong',{text:noteLabel()}),close),note);
    let timer;
    function dismiss(back=false){
      if(signal.aborted)return;
      clearTimeout(timer); ac.abort(); observer.disconnect(); root.remove(); trigger.setAttribute('aria-expanded','false');
      if (back&&trigger.isConnected)trigger.focus({preventScroll:true});
      if(memo?.root===root)memo=null;
    }
    function place(){
      const r=trigger.getBoundingClientRect(), w=root.offsetWidth, ht=root.offsetHeight;
      root.style.left=Math.max(8,Math.min(innerWidth-w-8,r.right-w+10))+'px';
      root.style.top=Math.max(8,Math.min(innerHeight-ht-8,r.bottom+ht+15>innerHeight?r.top-ht-6:r.bottom+6))+'px';
    }
    function stay(){clearTimeout(timer);}
    function pin(){stay();state.pinned=true;close.focus({preventScroll:true});}
    function leave(){if(!state.pinned)timer=setTimeout(()=>dismiss(),220);}
    const state=memo={trigger,root,pinned,dismiss,pin,leave,stay};
    const observer=new MutationObserver(()=>{if(!root.isConnected||!anchor?.isConnected||!trigger.isConnected)dismiss();});
    trigger.setAttribute('aria-expanded','true');layer.append(root);place();
    observer.observe(layer,{childList:true});observer.observe($('grid'),{childList:true});
    if(pinned)pin();
    root.addEventListener('pointerenter',stay);
    root.addEventListener('pointerleave',leave);
    root.addEventListener('pointerdown',()=>{stay();state.pinned=true;});
    const outside=e=>{if(!root.contains(e.target)&&!trigger.contains(e.target))dismiss();};
    for(const ev of ['pointerdown','focusin','input','dragstart','contextmenu'])document.addEventListener(ev,outside,{capture:true,signal});
    document.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss(root.contains(e.target));}
      else if(!state.pinned&&!root.contains(e.target)&&e.key!=='Enter')dismiss();
    },{capture:true,signal});
    $('wall-scroll').addEventListener('scroll',()=>{
      const box=trigger.getBoundingClientRect(),viewport=$('wall-scroll').getBoundingClientRect();
      if(state.pinned&&box.bottom>viewport.top&&box.top<viewport.bottom)place();else dismiss();
    },{signal,passive:true});
    window.addEventListener('resize',()=>dismiss(),{signal});
    // Wall payloads contain at most 400 characters. Fetch only a truncated
    // note, once opened. A late reply cannot replace another card's text.
    if(c.notes.length>=400)requestData('/api/card?'+new URLSearchParams({id:c.id,usage:'note'}),undefined,signal)
      .then(({card})=>{if(signal.aborted)return;if(card.revision!==c.revision){dismiss();return;}note.textContent=card.notes;place();})
      .catch(()=>{if(!signal.aborted)note.append('…');});
  }
  function wallTools(c,card) {
    if(!c.attachments.length || !S.overview?.lab_transfers)return;
    const hasNote=!!c.notes?.trim(), hasImage=picture(c) && (c.cover.mode!=='pptx'||card.querySelector('.cover-img'));
    if(!hasNote&&!hasImage)return;
    const wrap=h('div',{class:'i-tools',draggable:'false',ondragstart:ignoreDrag});
    if(hasNote) {
      const note=button('i-note',noteLabel(),e=>{
        e.stopPropagation();clearTimeout(noteTimer);
        if(memo?.trigger===note){if(memo.pinned)memo.dismiss(true);else memo.pin();}
        else showMemo(c,note,true);
      },icon('iNote',15));
      note.setAttribute('aria-haspopup','dialog');note.setAttribute('aria-expanded','false');
      note.addEventListener('pointerenter',e=>{
        clearTimeout(noteTimer);
        if(memo?.trigger===note){memo.stay();return;}
        if(e.pointerType!=='mouse'||e.buttons||S.dragCards||memo?.pinned)return;
        noteTimer=setTimeout(()=>{
          if(!S.dragCards&&note.matches(':hover')&&(!$('layer').children.length||memo))showMemo(c,note,false);
        },310);
      });
      note.addEventListener('pointerleave',()=>{clearTimeout(noteTimer);if(memo?.trigger===note)memo.leave();});
      wrap.append(note);
    }
    if(hasImage) {
      const zoom=button('i-zoom',zoomLabel(),e=>{e.stopPropagation();enlarge(c,zoom);},icon('iZoom',15));
      card.querySelector('.cover-img,.dense-thumb')?.addEventListener('error',()=>zoom.remove());
      wrap.append(zoom);
    }
    wrap.addEventListener('click',e=>e.stopPropagation());
    for(const n of wrap.children)n.setAttribute('draggable','false');
    const host=S.view==='list'?card.querySelector('.row-main'):S.view==='dense'?card.querySelector('.card-body'):card.querySelector('.cover');
    host.append(wrap);
  }

  function personal(c) {
    if(!c.notes?.trim())return null;
    const body=()=>h('div',{class:'stack'},h('div',{class:'d-notes d-notes-md'},renderMarkdown(c.notes,{card:c})),
      h('div',{class:'d-notes-actions'},button('link i-read-note',L('全螢幕閱讀','Read full screen'),()=>notesReader(c),L('全螢幕閱讀','Read full screen'))));
    if(!c.attachments.length)return h('section',{class:'d-section i-body-note'},
      h('h3',{class:'d-label',text:L('筆記','Note')}),body());
    const el=h('details',{class:'i-personal'},
      h('summary',{},icon('iNote',14),h('strong',{text:noteLabel()}),h('span',{text:c.notes.slice(0,200).replace(/\s+/g,' ')}),icon('down',13)));
    el.addEventListener('toggle',()=>{if(el.open&&el.children.length===1)el.append(body());});
    return el;
  }
  function summary(c) {
    if(!c.summary)return null;
    const stale=L('附件有更新，請核對摘要。','Review the summary after attachment changes.');
    const el=h('details',{class:'i-summary',open:!c.attachments.length},
      h('summary',{},icon('down',13),L('簡要概括','Overview'),c.summary_stale?h('span',{class:'warn',text:stale}):null));
    el.append(h('p',{class:'d-text'},mathText(c.summary)));
    return el;
  }
  function evidence(c,result) {
    if(!S.query.trim())return null;
    const proof=result?.proof, byId=new Map(c.attachments.map(f=>[f.id,f]));
    const clues=h('section',{class:'d-section i-clues'});
    const related=proof?.tier===3;
    const heading=h('h3',{class:'i-section-title'},L('搜尋來源','Sources'),
      proof?h('span',{class:'i-tier','data-related':related?'yes':'no',text:SearchSources.label(proof.tier)}):null);
    if(proof){
      clues.append(heading);
      const line=(hit,term)=>{
        const f=byId.get(hit.att), name=SearchSources.word(term.word);
        const where=SearchSources.position(hit);
        const folder=f?SearchSources.originLabel(f,c.attachments):'';
        const excerpt=h('div',{class:'i-quote',hidden:true});
        const heading=f?f.name:where;
        const location=f?(hit.field==='format'?hit.text:where):'';
        const key=h('span',{class:'i-term',text:name});
        const text=h('span',{class:'i-origin',text:heading});
        const loc=location?h('span',{class:'i-loc',text:location}):null;
        const lead=button('i-lead',[name,heading,location,folder].filter(Boolean).join(' · '),()=>{
          if(!excerpt.childElementCount)fill(excerpt,
            folder?h('div',{class:'i-where',text:folder}):null,
            marked(hit.field==='format'?f?.name||hit.text:hit.text,'i-line',[name]));
          excerpt.hidden=!excerpt.hidden;
          lead.setAttribute('aria-expanded',String(!excerpt.hidden));
        },key,text,loc,icon('down',12));
        lead.setAttribute('aria-expanded','false');
        const direct=f && hit.field==='content' ? attachmentAction(f,{compact:true,copySha:hit.copy_sha}) : null;
        if(direct)direct.classList.add('i-open-hit');
        return h('div',{class:'i-trace','data-file':f?.id,'data-field':hit.field},h('div',{class:'i-trace-line'},lead,direct),excerpt);
      };
      const rest=[];
      for (const term of proof.terms) {
        const hits=[...term.hits].filter(x=>!x.att||byId.has(x.att));
        // Within the same term keep the wall's field precedence. A path
        // duplicated on many files must not displace the matching title.
        const priority=['content','filename','title','tag','category','summary','notes','folder','format'];
        const rank=hit=>priority.indexOf(hit.field)+(hit.att && proof.best.length && !proof.best.includes(hit.att)?20:0);
        hits.sort((a,b)=>rank(a)-rank(b));
        if(!hits.length)continue;
        clues.append(line(hits.shift(),term));
        for (const hit of hits)rest.push([hit,term]);
      }
      if(rest.length){
        const more=h('details',{class:'i-minor'},h('summary',{},L('其他來源 ','Other sources ')+rest.length));
        more.addEventListener('toggle',()=>{if(more.open&&more.children.length===1)more.append(...rest.map(args=>line(...args)));});
        clues.append(more);
      }
    }
    if(c.attachments.length){
      const body=h('div',{id:'d-hits'});
      const all=h('details',{class:'i-minor i-all-hits'},
        h('summary',{},L('查看完整內文命中','All indexed passages')),body);
      all.addEventListener('toggle',()=>{if(all.open&&!body.childElementCount){fill(body,h('p',{class:'hint',text:L('讀取中…','Loading…')}));loadHits(c.id);}});
      clues.append(all);
    }
    return clues.children.length?clues:null;
  }

  function fileMenu(c,f,anchor) {
    if(S.detail?.id!==c.id||S.detail.revision!==c.revision)return;
    const canCopy=TakeFiles.copyable(f);
    const menu=h('div',{class:'menu i-file-menu',role:'menu','aria-label':f.name},
      h('div',{class:'i-menu-label',title:f.path},h('strong',{text:f.name}),h('span',{text:fileStatus(f)})));
    const add=(label,run)=>menu.append(h('button',{type:'button',role:'menuitem',class:'menu-item',onclick:()=>{
      closeLayer();anchor.focus({preventScroll:true});
      if(S.detail?.id===c.id&&S.detail.revision===c.revision)run();
    }},label));
    if(f.present!==false)add(f.folder?L('開啟資料夾','Open folder'):PROGRAM.test(f.name)?L('啟動程式…','Run program…'):L('開啟原檔','Open original'),
      ()=>openAttachment(f,false,{card:c,ask:true}));
    if(canCopy)add(L('複製這份檔案','Copy this file'),()=>TakeFiles.take('copy',c,[f]));
    if(!f.folder&&VIEWABLE.test(f.name)&&(f.present||f.saved_copy))add(L('預覽','Preview'),()=>viewer(c,f));
    add(L('所在資料夾','Show folder'),()=>openAttachment(f,true,{card:c}));
    if(!f.folder&&SEARCHABLE.test(f.name))add(L('在檔案裡找…','Find in file…'),()=>findInFile(c,f));
    if(!f.folder&&INDEXABLE_TABLE.test(f.name))add(L('表格索引範圍…','Table indexing…'),()=>editTableIndex(c,f));
    add(L('檢查來源','Check source'),()=>checkAttachment(f));
    add(L('重新定位…','Relocate…'),()=>relocate(f,undefined,c));
    add(L('複製完整路徑','Copy full path'),()=>copyText(f.path).then(ok=>toast(ok?L('已複製路徑。','Path copied.'):f.path)));
    if(f.saved_copy)add(L('開啟保存副本','Open saved copy'),()=>openAttachment(f,false,{card:c,copySha:f.saved_copy.sha256}));
    if(f.versions?.length)add(L('保存的版本…','Saved versions…'),()=>versionsDialog(f));
    if(f.elsewhere?.length)for(const other of f.elsewhere)add(L('相同內容 · ','Same contents · ')+other.title,()=>showCard(other.card));
    menu.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      const list=[...menu.querySelectorAll('.menu-item')],idx=list.indexOf(e.target);
      if(e.key==='Escape'||e.key==='Tab'){e.stopPropagation();closeLayer();anchor.focus({preventScroll:true});return;}
      if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      const i=e.key==='Home'?0:e.key==='End'?list.length-1:(idx+(e.key==='ArrowUp'?-1:1)+list.length)%list.length;
      list[i]?.focus({preventScroll:false});
    });
    popover(anchor,menu);
    menu.querySelector('.menu-item')?.focus({preventScroll:true});
  }

  function folderLabel(f,files) {
    if(f.folder)return f.path;
    const tail=SearchSources.originLabel(f,files);
    const path=f.path.slice(0,Math.max(0,f.path.length-f.name.length)).replace(/[\\/]$/,'');
    return tail || path.split(/[\\/]/).filter(Boolean).slice(-2).join(' / ') || path;
  }

  // State belongs to a single detail/search. Survive a visual reflow and an
  // explicit "accept new version" dialog, never a change to another target.
  function files(c,result) {
    if(!c.attachments.length){panelState=null;return null;}
    const key=JSON.stringify([c.id,S.query,S.filters.kinds]);
    if(!panelState || panelState.key!==key || (panelState.rev!==c.revision&&!panelState.busy))
      panelState={key,rev:c.revision,selected:new Set(),anchor:null,expanded:false,busy:false,failures:[]};
    const state=panelState, selected=state.selected;
    state.rev=c.revision;
    const group=c.attachments.length>1;
    const rule=SearchSources.picks(result?[result]:[]);
    const formats=new Set(result?.proof?.terms.flatMap(t=>t.hits.filter(h=>h.field==='format').map(h=>h.att))||[]);
    const matches=f=>formats.size?formats.has(f.id):rule.narrow&&rule.accepts(f);
    const ordered=[...c.attachments].sort((a,b)=>rule.rank(a)-rule.rank(b));
    const exact=ordered.filter(matches), rest=exact.length?ordered.filter(f=>!matches(f)):[];
    const first=exact.length?exact:ordered;
    const all=[...first,...rest];
    const visible=()=>state.expanded?all:first;
    const chosen=()=>all.filter(f=>selected.has(f.id));
    const selectable=f=>TakeFiles.safe(f)||(!!S.overview?.lab_transfers&&TakeFiles.copyable(f));
    for(const id of selected)if(!selectable(all.find(f=>f.id===id))&&!state.busy)selected.delete(id);
    const folderOnly=all.every(a=>a.folder);
    const header=h('div',{class:'i-files-title'},h('h3',{class:'i-section-title'},
      icon('tfPaperclip',15),folderOnly?L('資料夾','Folder'):L('原始附件','Original files')),
      h('span',{class:'i-tally',text:rest.length?first.length+' / '+all.length:String(all.length)}),
      exact.length?h('span',{class:'i-rule',title:rule.description,text:rule.description}):null);
    const body=h('div',{class:'i-list',role:'group','aria-label':L('附件清單','Attachments')});
    const selectBar=h('div',{class:'i-selection',hidden:true});
    const alert=h('div',{class:'i-errors',role:'status',hidden:true});
    const toolbar=h('div',{class:'i-files-bar'},header,selectBar);
    const area=h('section',{class:'d-section i-files',id:'d-files'},toolbar,alert,body);
    const active=()=>area.isConnected&&S.detail?.id===c.id&&S.detail.revision===c.revision&&panelState===state;
    const selectedCount=h('span',{class:'i-counter','aria-live':'polite'});
    const copy=()=>{if(active()&&!state.busy&&selected.size)return TakeFiles.take('copy',c,chosen());};
    const send=small('i-copy',L('複製','Copy'),copy);
    send.title=L('複製已選原檔 · Ctrl+C','Copy selected originals · Ctrl+C');
    const open=small('btn-primary i-open-selected',L('開啟所選','Open selected'),()=>openSelected());
    const clear=button('i-clear',L('取消選取','Clear selection'),()=>{if(!state.busy){selected.clear();state.failures=[];state.anchor=null;sync();}},icon('close',13));
    selectBar.append(selectedCount,open);
    if (S.overview?.lab_transfers) selectBar.append(send);
    selectBar.append(clear);
    const toggle=rest.length?button('i-other',L('顯示其餘附件','Show other files'),()=>{
      state.expanded=!state.expanded;
      if(!state.expanded&&rest.some(f=>f.id===state.anchor))state.anchor=null;
      sync();
    }):null;
    const contract=()=>{
      if(!state.expanded)return;
      toggle.click();
      toggle.focus({preventScroll:true});
      area.scrollIntoView({block:'nearest'});
    };
    const folds=toggle?[header,selectBar].map(bar=>{
      const btn=button('i-fold',L('只看符合的附件','Show matching files only'),contract,icon('down',14));
      bar.append(btn);return btn;
    }):[];
    if(toggle)area.append(toggle);
    if(c.keep)area.append(h('div',{class:'kept-badge'},h('span',{class:'dot dot-on'}),L('保存副本中 · 原檔變更時保存新版本','Keeping copies on changes')));
    if(!folderOnly)area.append(h('div',{class:'i-file-foot'},AppWindow.control(true),
      group?button('link',L('拆開成幾張卡片…','Split into cards…'),()=>splitDialog(c),L('拆分卡片…','Split card…')):null));

    function sync(){
      const hidden=state.expanded?0:rest.filter(a=>selected.has(a.id)).length;
      const count=selected.size;
      selectBar.hidden=!count;header.hidden=!!count;
      selectedCount.textContent=hidden?L('含收合 '+hidden+' 份',hidden+' hidden'):L('已選 '+count+' / '+all.length,count+' of '+all.length);
      const text=L('開啟所選 '+count+' 份','Open selected ('+count+')');
      open.textContent=state.busy?L('開啟中…','Opening…'):text;
      open.title=text; open.setAttribute('aria-label',text);
      // Never treat a clipboard selection as a batch launch request.
      open.hidden=chosen().some(f=>!TakeFiles.safe(f));
      send.disabled=clear.disabled=state.busy;
      open.disabled=state.busy||open.hidden;
      if(toggle){
        for(const btn of folds)btn.hidden=!state.expanded;
        const label=state.expanded?L('收合另外 '+rest.length+' 份','Hide '+rest.length+' other files'):
          L('顯示另外 '+rest.length+' 份','Show '+rest.length+' other files');
        fill(toggle,icon('down',13),label);
        toggle.setAttribute('aria-expanded',String(state.expanded));
        toggle.setAttribute('aria-label',label);
      }
      for(const [index,row] of [...body.children].entries()) {
        const f=all[index],checked=selected.has(f.id);
        row.hidden=!state.expanded&&index>=first.length;
        row.classList.toggle('i-picked',checked);
        const target=row.querySelector('.i-select');
        if(target){
          target.setAttribute('aria-pressed',String(checked));
          target.draggable=!state.busy&&TakeFiles.safe(f);
        }
        for(const el of row.querySelectorAll('button'))el.disabled=state.busy;
      }
      alert.hidden=!state.failures.length;
      if(!alert.hidden)fill(alert,h('strong',{text:L('未開啟 · 保留以下選取','Not opened · still selected')}),
        state.failures.map(it=>h('div',{text:it.name+'　'+it.message,title:it.path})));
    }
    state.sync=sync;
    function choose(f,e) {
      if(state.busy||!selectable(f))return;
      const add=e.ctrlKey||e.metaKey, items=visible(), start=items.findIndex(a=>a.id===state.anchor), end=items.indexOf(f);
      if(!add)selected.clear();
      if(e.shiftKey&&start>=0&&end>=0) {
        for(const file of items.slice(Math.min(start,end),Math.max(start,end)+1))if(selectable(file))selected.add(file.id);
      } else {
        if(add&&selected.has(f.id))selected.delete(f.id);else selected.add(f.id);
        state.anchor=f.id;
      }
      state.failures=state.failures.filter(it=>selected.has(it.id));
      sync();
    }
    async function openSelected(){
      if(!active()||state.busy||!selected.size)return;
      const requested=chosen();
      if(!requested.every(TakeFiles.safe))return;
      state.busy=true;state.failures=[];sync();
      let current=c,done=0;
      const batch={update:next=>{current=next;},last:()=>done===requested.length-1&&state.failures.length===0&&
        panelState===state&&S.detailId===current.id&&S.route==='wall'};
      try {
        for(const f of requested) {
          const unchanged=panelState===state&&S.detailId===current.id&&S.route==='wall'&&
            S.detail?.revision===current.revision&&current.attachments.some(a=>a.id===f.id&&a.path===f.path);
          if(!unchanged)break;
          const result=await openAttachment(f,false,{card:current,batch});
          if(result?.ok&&result.original){done++;selected.delete(f.id);}
          else{
            state.failures.push({id:f.id,name:f.name,path:f.path,message:result?.message||L('未開啟','Not opened')});
            if(result?.cancelled||['conflict','offline'].includes(result?.code))break;
          }
        }
      } catch(error) {
        toast(error.message,'error');
      } finally {
        state.busy=false;
        const pending=requested.filter(f=>selected.has(f.id));
        for(const f of pending)if(!state.failures.some(x=>x.id===f.id))
          state.failures.push({id:f.id,name:f.name,path:f.path,message:L('尚未送出','Not requested')});
        if(!pending.length)state.anchor=null;
        if(panelState===state)state.sync();
        toast(pending.length?L('已送出 '+done+' 份，另有 '+pending.length+' 份未開啟。',done+' requested, '+pending.length+' not opened.'):
          L('已要求系統開啟 '+done+' 份原檔。','Asked the system to open '+done+' original files.'),pending.length?'error':'');
      }
    }

    function row(f) {
      const label=folderLabel(f,all);
      const can=selectable(f), regular=TakeFiles.safe(f), hit=rule.hint(f);
      const path=h('bdi',{class:'i-path',dir:'ltr',title:f.path,text:label});
      const heading=h('span',{class:'file-name',title:f.name},breakable(f.name));
      const text=h('span',{class:'i-item-text'},heading,path);
      const chip=h('span',{class:'i-type',text:f.ext||'FILE','data-kind':f.kind},
        can?icon('check',14):null);
      const target=can?button('i-select',f.name+' · '+label,e=>choose(f,e),chip,text):
        h('div',{class:'i-info'},chip,text);
      const main=h('div',{class:'i-item-main'},target);
      const item=h('div',{class:'file i-item','data-file':f.id,'data-kind':f.kind},main);
      if(S.overview?.lab_pages)QuickPages.bind(item,c,f,target);
      const more=button('i-action i-more',L('更多','More'),()=>fileMenu(c,f,more),icon('iMore',16));
      more.setAttribute('aria-haspopup','menu');more.setAttribute('data-pop','menu');
      if(can) {
        target.setAttribute('aria-keyshortcuts','Control+C Shift+F10');
        if(regular)target.addEventListener('dblclick',e=>{
          e.preventDefault();if(!state.busy&&!e.ctrlKey&&!e.shiftKey&&!e.metaKey)openAttachment(f,false,{card:c});
        });
        if(regular)target.addEventListener('dragstart',e=>{
          e.preventDefault();e.stopPropagation();
          if(!e.isTrusted||state.busy||!active()||!window.getSelection()?.isCollapsed)return;
          if(!selected.has(f.id))choose(f,{});
          TakeFiles.take('drag',c,chosen());
        });
        target.addEventListener('keydown',e=>{
          if(e.isComposing)return;
          if(e.key==='Enter'&&!e.repeat){e.preventDefault();if(regular)openAttachment(f,false,{card:c});else choose(f,e);}
          if(e.key===' '){e.preventDefault();if(!e.repeat)choose(f,{ctrlKey:true,shiftKey:e.shiftKey});}
          if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){
            e.preventDefault();
            const rows=visible().filter(selectable),i=rows.indexOf(f);
            const next=rows[e.key==='Home'?0:e.key==='End'?rows.length-1:i+(e.key==='ArrowUp'?-1:1)];
            if(next){body.children[all.indexOf(next)].querySelector('.i-select').focus();if(e.shiftKey)choose(next,e);}
          }
        });
      }
      item.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();if(!state.busy)fileMenu(c,f,more);});
      item.addEventListener('keydown',e=>{
        if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){
          e.preventDefault();e.stopPropagation();fileMenu(c,f,more);
        }
      });
      const direct=regular?button('i-action i-direct',L('開啟原檔','Open original'),()=>openAttachment(f,false,{card:c}),icon('iLaunch',15)):
        attachmentAction(f,{compact:true});
      main.append(direct,
        button('i-action i-folder',L('所在資料夾','Show folder'),()=>openAttachment(f,true,{card:c}),icon('folder',16)),more);
      const flags=[];
      if(f.present===false)flags.push(f.saved_copy?L('原檔遺失，可開啟保存副本。','Original missing. A saved copy is available.'):
        L('找不到來源，請重新定位。','Source missing. Relocate it.'));
      if(f.table_profile)flags.push(L('完整索引 · ','Full indexing · ')+
        [f.table_profile.sheet||L('全部','All'),f.table_profile.columns.join(', ')].filter(Boolean).join(' · '));
      if(f.saved_copy||f.managed_drop||f.folder)flags.push(fileStatus(f));
      if(f.versions?.length)flags.push(L('保存版本 ','Saved versions ')+f.versions.length);
      if(f.elsewhere?.length)flags.push(L('另見 ','Also on ')+f.elsewhere.length+L(' 張卡片',' cards'));
      if(hit&&(!rest.length||!formats.has(f.id)||result?.proof?.tier!==3))flags.push(hit);
      if(flags.length)item.append(h('div',{class:'i-flags'+(f.present===false?' warn':''),text:flags.join(' · ')}));
      return item;
    }
    body.append(...all.map(row));
    area.addEventListener('keydown',e=>{
      if(e.isComposing||e.keyCode===229||e.defaultPrevented)return;
      if(e.key.startsWith('Arrow'))e.stopPropagation();
      if(!S.overview?.lab_transfers||e.key.toLowerCase()!=='c'||!e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||
        !e.isTrusted||!selected.size||!window.getSelection()?.isCollapsed||
        e.target.closest('input,textarea,[contenteditable=true]')||$('layer').childElementCount)return;
      e.preventDefault();e.stopPropagation();if(!e.repeat)copy();
    });
    sync();return area;
  }
  return {wallTools,thumb,personal,summary,evidence,files,reset};
})();
