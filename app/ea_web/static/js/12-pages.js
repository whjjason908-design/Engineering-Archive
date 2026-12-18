/* Long right click and keyboard preview. The wall remains available on the
   other side. Each switch owns every request, worker and canvas it starts. */
'use strict';
const QuickPages=(()=>{
  ICONS.pageEye='<path d="M1 9c2-3.6 4.7-5.5 8-5.5s6 1.9 8 5.5c-2 3.6-4.7 5.5-8 5.5S3 12.6 1 9Z"/><circle cx="9" cy="9" r="2.3"/>';
  ICONS.pageTiles='<rect x="2" y="3" width="6" height="5" rx="1"/><rect x="10" y="3" width="6" height="5" rx="1"/><rect x="2" y="10" width="6" height="5" rx="1"/><rect x="10" y="10" width="6" height="5" rx="1"/>';
  ICONS.pageBack='<path d="m8 4-5 5 5 5M3 9h12"/>';
  ICONS.pageReload='<path d="M15 7a6 6 0 1 0 0 5M15 2v5h-5"/>';
  const bindings=new WeakMap();
  const allowed=()=>!!S.overview?.lab_pages&&S.route==='wall'&&!S.offline&&!S.dragCards&&
    !Space.active()&&!$('wall-scroll')?.inert&&!$('layer').querySelector('.scrim,.i-photo')&&!document.querySelector('dialog[open]');
  const button=(style,label,click,glyph,caption='')=>h('button',{class:style,title:label,type:'button',
    'aria-label':label,onclick:click},glyph?icon(glyph,16):null,caption?h('span',{text:caption}):null);
  const heading=(text,css='')=>h('div',{class:css,text,title:text});
  const lang=()=>L('快速預覽','Quick preview');
  const caption=()=>L('長按右鍵或按 P 預覽','Hold the right button or press P to preview');
  const docKinds=()=>L('PPTX、PDF、DOCX','PPTX, PDF, DOCX');
  const closeLabel=()=>L('關閉預覽 · Esc','Close preview · Esc');
  const padding=12;
  let pane=null,press=null,defer=null,over=null;
  function bind(row,card,f,key){
    if(!PageArt.possible(f))return;
    bindings.set(row,{id:card.id,revision:card.revision,file:f.id,
      set:card.files?{id:card.id,revision:card.revision,title:card.title,attachments:card.files}:null});
    row.dataset.preview='yes';row.title=[row.title||f.name,caption()].join(' · ');
    if(key)key.setAttribute('aria-keyshortcuts','P');
  }
  function settings(){
    const text=L('右鍵快速預覽','Right-click preview');
    const select=h('select',{id:'page-mode','aria-label':text},
      h('option',{value:'toggle',text:L('長按開啟，再長按關閉','Hold once to open, again to close')}),
      h('option',{value:'hold',text:L('按住才看，放開收起','Only while held')}));
    select.value=S.overview.lab_pages;
    select.addEventListener('change',async()=>{
      const archive=S.overview.archive.path,mode=select.value;
      select.disabled=true;
      try{
        const saved=await api('/api/lab/preview-mode',{archive,mode});
        if(S.overview.archive.path===archive)S.overview.lab_pages=saved.mode;
      }catch(e){toast(e.message,'error');}
      finally{select.disabled=false;select.value=S.overview.lab_pages;}
    });
    return h('div',{class:'qp-settings'},h('label',{for:'page-mode',text}),select,
      h('p',{class:'hint',text:L('在卡片或附件上按住右鍵約 0.4 秒。短按保留原選單。鍵盤按 P 開關預覽。放大後按 × 或 Esc 返回縮圖，再按一次關閉預覽。',
        'Hold the right button on a card or file for 0.4 s. A click keeps the menu. P toggles preview. From an enlarged page, × or Esc returns to thumbnails. Press again to close.')}));
  }
  function cardFor(id,rev){
    const c=S.cards.find(c=>c.id===id&&c.revision===rev);
    if(c)return WallPages.view(c);
    if(S.detail?.id===id&&S.detail.revision===rev)return S.detail;
  }
  function where(target,keyboard=false){
    if(!allowed()||!target?.closest||target.closest('[inert],textarea,[contenteditable=true],select,.pick-wrap,.i-tools,.src-trigger,.i-more,.i-action,.lab-stage'))return;
    const row=target.closest('.tf-row,.i-item'),f=row&&bindings.get(row);
    if(row){
      if(!f||target.closest('input:not(.tf-check)'))return;
      const c=cardFor(f.id,f.revision);
      const card=c?.attachments?c:(S.detail?.id===f.id&&S.detail.revision===f.revision?S.detail:f.set);
      const file=card?.attachments?.find(a=>a.id===f.file);
      if(!PageArt.possible(file))return;
      return {origin:row,card,file,focus:row.querySelector('.tf-check,.i-select')||row,id:card.id+'/'+file.id};
    }
    if(target.closest('input,button:not(.tf-trigger),a'))return;
    const frame=target.closest('#grid > .card[data-id]');
    if(!frame||keyboard&&target!==frame)return;
    const c=S.cards[frame.archiveIndex];
    if(!c||c.id!==frame.dataset.id)return;
    return {origin:frame,card:WallPages.view(c),focus:frame,id:c.id};
  }
  function source(f,files){
    const pieces=String(f.path||'').split(/[\\/]/).filter(Boolean);
    return SearchSources.originLabel(f,files)||pieces.slice(-3,-1).join(' / ')||f.name;
  }
  function hits(card,f){
    if(!S.query.trim()||S.wallQuery!==S.query.trim())return [];
    const proof=(card.proof||cardFor(card.id,card.revision)?.proof);
    const pages=[];
    for(const t of proof?.terms||[])for(const hit of t.hits){
      if(hit.att!==f.id||hit.field!=='content'||hit.copy_sha||hit.loc?.member)continue;
      const n=Number(hit.loc?.n),type=hit.loc?.type;
      if((type==='slide'&&PageArt.format(f)==='pptx'||type==='page'&&PageArt.format(f)==='pdf')&&Number.isInteger(n)&&n>0&&!pages.includes(n))pages.push(n);
    }
    return pages.sort((a,b)=>a-b);
  }
  const titleFor=(kind,n)=>kind==='docx'?L('預覽 '+n,'Preview '+n):kind==='pptx'?L('第 '+n+' 張','Slide '+n):L('第 '+n+' 頁','Page '+n);
  const matchLabel=(kind,n)=>L('命中 · ','Match · ')+titleFor(kind,n);
  function openOriginal(ctx,f){
    if(pane!==ctx||!PageArt.possible(f)||ctx.opening)return;
    const card=ctx.ref.card;
    if(!card.attachments.some(a=>a.id===f.id&&a.name===f.name&&a.path===f.path))return;
    ctx.opening=true;
    guard(()=>openAttachment(f,false,{card,ask:true})).finally(()=>{ctx.opening=false;});
  }
  function openButton(ctx,f,compact=false){
    const title=L('開啟原檔','Open original');
    return button('qp-open'+(compact?' qp-compact':''),title+' · '+f.name,()=>openOriginal(ctx,f),'iLaunch',compact?'':title);
  }
  function position(ctx){
    if(pane!==ctx||ctx.zoom)return;
    const {root,ref}=ctx;
    // Reserve the space beside a normal wall so that even the last column
    // remains reachable. A held glance and an open picker stay in place.
    if(ctx.dock&&!S.detailId&&innerWidth>=880&&innerHeight>=470){
      const width=Math.round(Math.min(515,Math.max(333,innerWidth*.342)));
      $('main').style.setProperty('--qp-reserved',(width+padding)+'px');
      root.dataset.edge='dock';
      Object.assign(root.style,{left:(innerWidth-width-padding)+'px',top:padding+'px',width:width+'px',height:(innerHeight-2*padding)+'px'});
      return;
    }
    $('main').style.removeProperty('--qp-reserved');
    const anchor=ref.origin.closest?.('#take-files')||ref.origin;
    const b=anchor.isConnected?anchor.getBoundingClientRect():ctx.bounds;
    ctx.bounds=b;
    const wall=$('wall-scroll')?.getBoundingClientRect();
    const x=ctx.point?.x??(b.left+b.right)/2,y=ctx.point?.y??(b.top+b.bottom)/2;
    const gap=11;
    let edge='right',w=Math.round(Math.min(510,Math.max(353,innerWidth*.345))),h;
    const left=b.left-gap-padding,right=innerWidth-b.right-gap-padding;
    if(right<w&&left>right||left>=w&&x>innerWidth*.56)edge='left';
    const gapW=edge==='right'?right:left;
    if(gapW>=301)w=Math.min(w,gapW);
    else if(Math.max(x,innerWidth-x)>308){
      edge=x>innerWidth/2?'left':'right';
      w=Math.min(w,Math.max(x,innerWidth-x)-padding-18);
    }else{
      edge=y>innerHeight/2?'top':'bottom';
      w=Math.min(innerWidth-padding*2,445);
    }
    const stacked=edge==='top'||edge==='bottom';
    let top=stacked?padding:Math.max(padding,Math.min(wall?.top||82,Math.max(padding,innerHeight-608),86));
    h=stacked?Math.min(Math.max(y,innerHeight-y)-padding-10,Math.floor(innerHeight*.53)):innerHeight-top-padding;
    h=Math.max(100,Math.min(innerHeight-2*padding,Math.round(h)));
    if(edge==='bottom')top=innerHeight-padding-h;
    const base=stacked?(innerWidth-w)/2:edge==='left'?padding:innerWidth-w-padding;
    root.dataset.edge=edge;
    Object.assign(root.style,{left:Math.floor(base)+'px',top:Math.floor(top)+'px',width:Math.floor(w)+'px',height:h+'px'});
  }
  function cancelHover(){if(over)clearTimeout(over.timer);over=null;}
  function close(returnFocus=false,keepDock=false){
    cancelHover();
    const prev=pane;if(!prev)return;
    pane=null;
    const back=returnFocus&&(prev.root.contains(document.activeElement)||document.activeElement===document.body);
    prev.work?.abort();prev.stop.abort();prev.observer?.disconnect();
    if(!keepDock)$('main').style.removeProperty('--qp-reserved');
    prev.ref.origin.removeAttribute('data-previewing');
    prev.root.remove();
    if(back&&prev.ref.focus?.isConnected&&S.route==='wall')prev.ref.focus.focus({preventScroll:true});
  }
  // The preview is one surface above the wall / inspector. Dismiss its
  // enlarged page first without replacing that surface or reloading its file.
  function backOrClose(){
    cancelHover();
    if(pane?.back) pane.back();
    else close(true);
  }
  function labelClose(ctx){
    const btn=ctx.root.querySelector('.qp-close');
    const label=ctx.zoom?L('關閉大圖，返回縮圖 · Esc','Back to thumbnails · Esc'):closeLabel();
    btn.title=label;
    btn.setAttribute('aria-label',label);
  }
  function reset(ctx){
    ctx.work?.abort();ctx.work=new AbortController();
    ctx.zoom=false;ctx.back=null;ctx.selecting=false;ctx.root.removeAttribute('data-zoom');labelClose(ctx);
    delete ctx.root.dataset.file;delete ctx.root.dataset.pages;delete ctx.root.dataset.ready;
    ctx.scroll.className='qp-scroll';ctx.scroll.hidden=false;
    ctx.scroll.removeAttribute('data-layout');ctx.scroll.scrollTop=0;
    fill(ctx.actions);fill(ctx.meta);fill(ctx.scroll);fill(ctx.foot);
    ctx.root.querySelector('.qp-enlarged')?.remove();
    position(ctx);
    return ctx.work.signal;
  }
  function valid(ctx,signal){return !signal.aborted&&ctx===pane&&ctx.root.isConnected;}
  function ribbon(ctx,main,sub=''){
    const line=heading(sub,'qp-sub');
    line.dir='ltr';fill(ctx.meta,heading(main,'qp-title'),sub?line:null);
  }
  function note(where,text,mark=false){
    where.textContent=text;where.title=text;
    where.classList.toggle('qp-warning',mark);
  }
  function failure(ctx,error,f,again){
    const message=PageArt.message(error);
    const retry=button('qp-retry',L('重試','Retry'),again,'pageReload',L('重試','Retry'));
    fill(ctx.scroll,h('div',{class:'qp-empty'},icon('pageEye',25),heading(message,'qp-reason'),retry));
    note(ctx.foot,f?.name||docKinds(),true);
  }
  const busy=()=>h('div',{class:'qp-empty',role:'status'},icon('pageEye',24),L('正在準備頁面…','Preparing pages…'));
  const sub=(signal)=>{
    const controller=new AbortController();
    const abort=()=>controller.abort();
    if(signal.aborted)abort();
    else signal.addEventListener('abort',abort,{once:true,signal:controller.signal});
    return controller;
  };
  function watch(ctx,source,model,signal,refresh){
    let pending=false;
    const check=async (full=false)=>{
      if(!valid(ctx,signal)||pending||document.hidden)return;
      pending=true;
      try{
        if(!await PageArt.fresh(ctx.ref.card,source,model,full,signal)&&valid(ctx,signal))refresh();
      }catch{
        if(valid(ctx,signal))refresh();
      }finally{pending=false;}
    };
    const timer=setInterval(()=>check(false),4200);
    signal.addEventListener('abort',()=>clearInterval(timer),{once:true});
    window.addEventListener('focus',()=>check(true),{signal});
    document.addEventListener('visibilitychange',()=>check(true),{signal});
  }
  function choose(ctx,keep=0){
    const signal=reset(ctx),{card}=ctx.ref,{files,scroll}=ctx;
    ctx.selecting=true;
    ribbon(ctx,card.title,L('選一份文件瀏覽','Choose a document'));
    note(ctx.foot,L('點封面看內頁，也可直接開啟原檔。','Choose a cover or open the original.'));
    ctx.count.textContent=L(files.length+' 份文件',files.length+' documents');
    scroll.classList.add('qp-picks');
    const list=new Map();let pending=false;
    const draw=async()=>{
      if(pending||signal.aborted)return;
      const pair=[...list].find(([,a])=>a.near&&!a.pending&&!a.loaded);
      if(!pair)return;
      const [el,item]=pair,{file,preview,badge}=item;
      pending=item.pending=true;
      const job=item.job=sub(signal);
      try{
        const model=await PageArt.load(card,file,job.signal);
        const image=h('canvas',{'aria-hidden':'true'});
        await model.paint(1,image,390,job.signal);
        if(job.signal.aborted||!valid(ctx,signal))return;
        const found=model.revised?[]:hits(card,file).filter(n=>n<=model.count);
        const label=found.length?matchLabel(model.kind,found[0]):
          model.kind==='docx'?L('約 '+model.count+' 個分頁','~'+model.count+' previews'):
          model.kind==='pptx'?L(model.count+' 張',model.count+' slides'):L(model.count+' 頁',model.count+' pages');
        fill(preview,image);badge.textContent=label;badge.classList.toggle('qp-match',!!found.length);
        item.loaded=true;
        watch(ctx,file,{stamp:model.stamp,digest:model.digest},item.lifetime.signal,()=>{
          if(item.near&&!signal.aborted){
            item.lifetime.abort();item.lifetime=sub(signal);item.loaded=false;
            fill(preview,icon('pageEye',22));badge.textContent='';badge.classList.remove('qp-match');draw();
          }
        });
      }catch(e){
        if(!job.signal.aborted&&valid(ctx,signal)){
          item.loaded=true;
          const hint=PageArt.message(e);
          fill(preview,h('small',{text:L('無封面','Unavailable')}));badge.title=hint;
          badge.textContent=PageArt.modern(file)?L('查看原因','See details'):L('舊格式','Legacy file');
        }
      }finally{
        job.abort();pending=item.pending=false;
        if(!signal.aborted)setTimeout(draw,0);
      }
    };
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const item=list.get(entry.target);item.near=entry.isIntersecting;
        if(!item.near){
          item.job?.abort();item.lifetime.abort();item.lifetime=sub(signal);item.loaded=false;
          fill(item.preview,icon('pageEye',22));item.badge.textContent='';item.badge.classList.remove('qp-match');
        }
      }
      draw();
    },{root:scroll,rootMargin:'100px 0px'});
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
    for(const file of files){
      const preview=h('span',{class:'qp-cover'},icon('pageEye',22)),badge=h('span',{class:'qp-kicker'});
      const path=source(file,card.attachments);
      const pick=h('button',{type:'button',class:'qp-choose',title:file.path,'data-id':file.id,
        onclick:()=>show(ctx,file,scroll.scrollTop)},preview,
        h('span',{class:'qp-copy'},h('strong',{text:file.name}),h('span',{class:'qp-origin',text:path}),badge));
      const row=h('div',{class:'qp-choice'},pick,openButton(ctx,file,true));
      list.set(row,{file,preview,badge,lifetime:sub(signal)});
      scroll.append(row);observer.observe(row);
    }
    scroll.scrollTop=keep;
  }
  function status(ctx,model){
    if(model.revised)return note(ctx.foot,L('原檔已更新 · 已略過舊的命中頁','Original changed · Earlier matches hidden'),true);
    if(model.copyOnly)return note(ctx.foot,L('命中來自保存副本 · 目前顯示原檔','Match in saved copy · Showing original'),true);
    const flags=model.warnings;
    let text=model.kind==='pptx'?L('PPTX · 離線繪製，排版可能有差異','PPTX · Layout may differ'):
      model.kind==='docx'?L('Word · 分頁為估算，請以原檔為準','Word · Estimated page breaks'):
      L('PDF · 點頁面放大','PDF · Click a page to enlarge');
    if(flags.size){
      const hint=flags.has('external')?L('外部圖片未載入','Linked images skipped'):
        flags.has('embedded')?L('已略過嵌入物件','Embedded objects skipped'):
        flags.has('graphic')?L('部分圖形無法顯示','Some graphics unavailable'):
        L('部分版面為近似繪製','Some elements approximated');
      text=(model.kind==='docx'?L('分頁估算','Estimated pages'):'PPTX')+' · '+hint;
    }
    note(ctx.foot,text,!!flags.size);
  }
  async function show(ctx,file,from=null){
    const signal=reset(ctx),{card}=ctx.ref;
    const {root,count,scroll,actions}=ctx;
    // A replacement may have completely different pages. Only the back
    // button within a verified snapshot is allowed to restore a scroll offset.
    const restart=()=>{if(valid(ctx,signal))show(ctx,file,from);};
    root.dataset.file=file.id;
    const label=source(file,card.attachments);
    ribbon(ctx,file.name,label);ctx.meta.querySelector('.qp-sub').title=file.path||label;
    count.textContent=PageArt.format(file).toUpperCase();
    if(from!==null)actions.append(button('qp-key qp-list',L('返回文件清單','Back to documents'),()=>choose(ctx,from),'pageBack'));
    const original=openButton(ctx,file);
    actions.append(original);fill(scroll,busy());
    note(ctx.foot,L('可以直接開啟原檔','Open the original at any time'));
    try{
      const model=await PageArt.load(card,file,signal);
      if(!valid(ctx,signal)){model.close();return;}
      const matches=model.revised?[]:hits(card,file).filter(n=>n<=model.count);
      model.copyOnly=!matches.length&&!!(card.proof||cardFor(card.id,card.revision)?.proof)?.terms
        ?.some(t=>t.hits.some(h=>h.att===file.id&&h.field==='content'&&h.copy_sha));
      const amount=model.count;
      root.dataset.pages=String(amount);
      count.textContent=model.kind==='docx'?L('約 '+amount+' 個分頁','~ '+amount+' previews'):
        model.kind==='pptx'?L(amount+' 張',amount+' slides'):L(amount+' 頁',amount+' pages');
      status(ctx,model);watch(ctx,file,model,signal,restart);
      const records=new Map();
      let drawing=false;
      function nearest(){
        const b=scroll.getBoundingClientRect(),p=Array.from(records.entries()).filter(([key,r])=>typeof key==='number'&&r.near).map(([,r])=>r);
        const score=a=>Math.abs(a.el.getBoundingClientRect().top-b.top);
        return p.sort((a,b)=>score(a)-score(b))[0];
      }
      function large(){
        const portrait=model.aspect(1)<.86;
        const scan=model.kind==='pptx'&&!matches.length;
        scroll.dataset.layout=ctx.layout||((scan||portrait)&&root.clientWidth>=323?'two':'one');
        const name=L('切換縮圖大小','Change thumbnail size');
        const change=button('qp-key qp-size',name,()=>{
          const seen=nearest();
          ctx.layout=scroll.dataset.layout=scroll.dataset.layout==='one'?'two':'one';
          if(seen)locate(seen.el,false);
        },'pageTiles');
        actions.insertBefore(change,original);
      }
      function locate(el,focus){
        if(!el)return;
        const a=el.getBoundingClientRect(),b=scroll.getBoundingClientRect();
        scroll.scrollTop+=a.top-b.top-9;
        if(focus)el.focus({preventScroll:true});
      }
      async function enlarge(item){
        if(!valid(ctx,signal)||ctx.zoom)return;
        cancelHover();
        const zoom=sub(signal);ctx.zoom=true;ctx.resume=scroll.scrollTop;
        root.dataset.zoom='yes';labelClose(ctx);
        const {n,el}=item;
        const back=button('qp-back',L('返回縮圖','Back to thumbnails'),restore,'pageBack',L('返回縮圖','Thumbnails'));
        const art=h('div',{class:'qp-large-image',tabindex:'0'},busy());
        const header=h('div',{class:'qp-zoom-title'},back,heading(titleFor(model.kind,n),'qp-note'));
        const panel=h('div',{class:'qp-enlarged'},header,art);
        scroll.hidden=true;actions.querySelectorAll('.qp-list,.qp-size').forEach(k=>k.hidden=true);
        root.insertBefore(panel,ctx.foot);
        function restore(){
          if(zoom.signal.aborted)return;
          zoom.abort();ctx.zoom=false;ctx.back=null;delete root.dataset.zoom;labelClose(ctx);panel.remove();
          actions.querySelectorAll('.qp-list,.qp-size').forEach(k=>k.hidden=false);
          scroll.hidden=false;position(ctx);scroll.scrollTop=ctx.resume;
          if(el.isConnected)el.focus({preventScroll:true});
          schedule();
        }
        ctx.back=restore;
        back.focus({preventScroll:true});
        try{
          const c=h('canvas',{'aria-label':titleFor(model.kind,n)});
          if(!await PageArt.fresh(card,file,model,true,zoom.signal)){
            if(valid(ctx,zoom.signal))restart();
            return;
          }
          if(zoom.signal.aborted)return;
          await model.paint(n,c,1720,zoom.signal);
          if(!valid(ctx,zoom.signal))return;
          if(c.width>=c.height)c.className='qp-fit';
          fill(art,c);status(ctx,model);
        }catch(e){
          if(valid(ctx,zoom.signal))fill(art,heading(PageArt.message(e),'qp-reason'),
            button('qp-retry',L('重試','Retry'),()=>{restore();restart();},'pageReload',L('重試','Retry')));
        }
      }
      const pending=new Set();
      function schedule(){
        if(drawing||ctx.zoom||!valid(ctx,signal))return;
        const top=scroll.getBoundingClientRect().top;
        const order=[...pending].filter(r=>r.near&&!r.loaded&&!r.loading)
          .map(r=>[r,Math.abs(r.el.getBoundingClientRect().top-top)]);
        if(!order.length)return;
        order.sort((a,b)=>a[1]-b[1]);
        const item=order[0][0],{frame,n}=item;
        const job=item.job=sub(signal);
        drawing=item.loading=true;
        const c=h('canvas',{'aria-hidden':'true'});
        Promise.resolve().then(()=>model.paint(n,c,Math.max(520,Math.min(860,Math.ceil(frame.clientWidth*1.7))),job.signal)).then(()=>{
          if(job.signal.aborted||!item.near||!valid(ctx,signal))return;
          const ratio=c.width/c.height;
          if(ratio>.18&&ratio<4.5)frame.style.aspectRatio=String(ratio);
          fill(frame,c);item.loaded=true;pending.delete(item);status(ctx,model);
        }).catch(e=>{
          if(!job.signal.aborted&&valid(ctx,signal)){
            fill(frame,h('small',{text:L('這頁無法顯示，點按重試。','Page unavailable. Click to retry.')}));
            item.loaded=true;item.failed=true;pending.delete(item);
          }
        }).finally(()=>{
          job.abort();drawing=item.loading=false;
          if(valid(ctx,signal))requestAnimationFrame(schedule);
        });
      }
      const observer=new IntersectionObserver(entries=>{
        for(const e of entries){
          const item=records.get(e.target);if(!item)continue;
          item.near=e.isIntersecting;
          if(item.near){
            if(!item.loaded)pending.add(item);
          }else{
            pending.delete(item);
            if(!ctx.zoom){
              item.job?.abort();
              if(item.loaded){fill(item.frame);item.loaded=false;item.failed=false;}
            }
          }
        }
        schedule();
      },{root:scroll,rootMargin:'225px 0px'});
      signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
      fill(scroll);scroll.classList.add('qp-thumbs');large();
      const match=new Set(matches),target=matches[0];
      if(target){
        const name=matchLabel(model.kind,target);
        const jump=button('qp-hit',name,()=>locate(records.get(target)?.el,true),null,name);
        const title=ctx.meta.querySelector('.qp-title');
        fill(title,h('span',{class:'qp-basename',text:file.name}),jump);
      }
      for(let n=1;n<=amount;n++){
        const yes=match.has(n),tag=titleFor(model.kind,n);
        const frame=h('span',{class:'qp-frame'});
        frame.style.aspectRatio=String(OfficeInk.clamp(model.aspect(n),.18,4.5));
        const caption=h('span',{class:'qp-caption'},h('span',{text:tag}),
          yes?h('strong',{text:L('搜尋命中','Match')}):null,icon('iZoom',13));
        const el=h('button',{class:'qp-page',type:'button','data-n':n,'data-hit':yes?'yes':null,
          'aria-label':(yes?matchLabel(model.kind,n):tag)+' · '+L('放大','Enlarge')},frame,caption);
        const item={n,el,frame};
        el.onclick=()=>{
          if(item.failed){item.failed=item.loaded=false;pending.add(item);fill(frame);schedule();}
          else enlarge(item);
        };
        records.set(el,item);records.set(n,item);
        scroll.append(el);observer.observe(el);
        if(n%160===0){await new Promise(r=>setTimeout(r,0));if(signal.aborted)return;}
      }
      if(target)locate(records.get(target).el,false);
      root.dataset.ready='yes';
    }catch(e){
      if(valid(ctx,signal))failure(ctx,e,file,restart);
    }
  }
  function present(ref,point,keyboard=false,held=false){
    if(!ref||!allowed())return;
    const dock=!held&&!S.detailId&&!!(pane?.dock||ref.origin.matches('#grid>.card'));
    const layout=pane?.layout;
    close(false,dock);
    const stop=new AbortController(),{signal}=stop;
    const count=h('span',{class:'qp-count','aria-live':'polite'});
    const top=h('header',{class:'qp-head'},icon('pageEye',18),h('strong',{text:lang()}),count,
      button('qp-key qp-close',closeLabel(),backOrClose,'close'));
    const meta=h('div',{class:'qp-meta'}),actions=h('div',{class:'qp-actions'});
    const scroll=h('div',{class:'qp-scroll',tabindex:'0',role:'region','aria-label':lang()});
    const foot=h('footer',{class:'qp-foot','aria-live':'polite'});
    const root=h('section',{id:'page-preview',role:'region',tabindex:'-1','aria-label':lang(),
      'data-card':ref.card.id,'data-mode':held?'hold':'toggle'},top,h('div',{class:'qp-source'},meta,actions),scroll,foot);
    const ctx=pane={ref,root,scroll,count,meta,actions,foot,point,held,stop,keyboard,dock,layout,sequence:S.loadSeq};
    ref.origin.setAttribute('data-previewing','yes');
    document.body.append(root);position(ctx);
    if(dock)requestAnimationFrame(()=>{
      if(signal.aborted||!ref.origin.isConnected||root.dataset.edge!=='dock')return;
      const rect=ref.origin.getBoundingClientRect(),wall=$('wall-scroll')?.getBoundingClientRect();
      if(wall&&(rect.bottom<=wall.top+16||rect.top>=wall.bottom-16))ref.origin.scrollIntoView({block:'nearest',behavior:'instant'});
    });
    root.addEventListener('keydown',e=>{
      e.stopPropagation();
      if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return;
      if(e.key==='Backspace'&&ctx.back){e.preventDefault();ctx.back();return;}
      const r=e.target.closest('.qp-page,.qp-choose');
      if(!r)return;
      const all=[...scroll.querySelectorAll('.qp-page,.qp-choose')];
      const step=scroll.dataset.layout==='two'?2:1;
      const moves={ArrowUp:-step,ArrowDown:step,ArrowLeft:-1,ArrowRight:1,Home:-all.length,End:all.length};
      if(!Object.hasOwn(moves,e.key))return;
      e.preventDefault();
      const next=all[OfficeInk.clamp(all.indexOf(r)+moves[e.key],0,all.length-1)];
      next.focus({preventScroll:true});next.scrollIntoView({block:'nearest',behavior:'instant'});
    });
    root.addEventListener('contextmenu',e=>e.preventDefault());
    root.addEventListener('wheel',e=>{
      if(e.ctrlKey||e.metaKey)return;
      e.stopPropagation();
      if(e.target.closest('.qp-scroll,.qp-large-image'))return;
      e.preventDefault();
      const dest=root.querySelector('.qp-large-image')||scroll;
      dest.scrollBy(0,e.deltaY*(e.deltaMode===1?17:e.deltaMode===2?dest.clientHeight:1));
    },{passive:false});
    window.addEventListener('resize',()=>position(ctx),{signal});
    const check=()=>{
      if(pane!==ctx)return;
      if(!allowed()||ctx.sequence!==S.loadSeq||!root.isConnected)close();
    };
    ctx.observer=new MutationObserver(check);
    for(const node of [$('wall'),$('layer'),$('detail')])ctx.observer.observe(node,{childList:true,attributes:true,attributeFilter:['hidden','inert']});
    const timer=setInterval(check,350);signal.addEventListener('abort',()=>clearInterval(timer),{once:true});
    if(keyboard)root.focus({preventScroll:true});
    function start(){
      const {card,file}=ref;
      const files=ctx.files=file?[file]:(card.attachments||[]).filter(PageArt.possible);
      const ready=files.filter(PageArt.modern);
      if(files.length===1)show(ctx,files[0]);
      else if(ready.length===1)show(ctx,ready[0],0);
      else if(files.length)choose(ctx);
      else{
        ribbon(ctx,card.title);
        fill(scroll,h('div',{class:'qp-empty'},icon('pageEye',24),
          heading(L('這張卡沒有可預覽的文件','No previewable documents on this card'),'qp-reason')));
        note(foot,docKinds());
      }
    }
    if(ref.card.attachments)start();
    else{
      fill(scroll,busy());
      requestData('/api/card?id='+encodeURIComponent(ref.card.id)+'&usage=actions',undefined,signal).then(({card})=>{
        if(!valid(ctx,signal))return;
        if(card.id!==ref.card.id||card.revision!==ref.card.revision)throw Error('conflict');
        ref.card=card;start();
      }).catch(e=>{if(valid(ctx,signal))failure(ctx,e,null,()=>present(ref,point,keyboard,held));});
    }
  }
  function openCard(origin,card){
    if(!origin.isConnected||!allowed())return;
    present({origin,card,id:card.id,focus:origin},null,true);
  }
  function stopPress(){
    if(press)clearTimeout(press.timer);press=null;
  }
  function absorb(event){event.preventDefault();event.stopImmediatePropagation();}
  function release(e){
    if(e.button!==2||!press)return;
    const active=press;stopPress();
    if(active.long&&active.held&&pane?.held)close();
    if(active.long||active.early){
      defer={until:performance.now()+650};absorb(e);
      if(!active.long&&active.early&&!active.cancelled&&active.target.isConnected){
        // Some browser builds send contextmenu on mouse-down. Preserve the
        // short-click action only after distinguishing it from a hold.
        active.target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,
          clientX:active.x,clientY:active.y,view:window}));
      }
    }
  }
  function cancelPress(){
    if(press?.long)defer={until:performance.now()+660};
    stopPress();cancelHover();if(pane?.held)close();
  }
  window.addEventListener('pointerdown',e=>{
    cancelHover();defer=null;stopPress();
    if(!S.overview?.lab_pages||e.pointerType!=='mouse')return;
    const inside=!!e.target.closest?.('#page-preview');
    if(e.button!==2||e.buttons!==2||e.ctrlKey||e.shiftKey||e.altKey||e.metaKey){
      return;
    }
    const ref=inside?null:where(e.target);
    if(!inside&&!ref){
      if(pane)close();
      return;
    }
    const item=press={ref,target:e.target,x:e.clientX,y:e.clientY,held:S.overview.lab_pages==='hold'};
    item.timer=setTimeout(()=>{
      if(press!==item||!allowed()||!item.target.isConnected||item.cancelled)return;
      const now=inside?null:where(item.target);
      if(!inside&&(!now||ref.id!==now.id||ref.card.revision!==now.card.revision))return;
      item.long=true;
      if(pane){close(true);return;}
      if(now)present(now,{x:item.x,y:item.y},false,item.held);
    },405);
  },true);
  window.addEventListener('contextmenu',e=>{
    if(!e.isTrusted||e.button!==2)return;
    if(press){
      if(!press.long)press.early=true;
      absorb(e);return;
    }
    if(defer&&performance.now()<=defer.until){defer=null;absorb(e);return;}
    if(pane&&!e.target.closest?.('#page-preview'))close();
  },true);
  window.addEventListener('pointerup',release,true);
  window.addEventListener('click',e=>{
    if(pane&&!pane.held&&!e.target.closest?.('#page-preview'))close();
  },true);
  window.addEventListener('mouseup',release,true);
  window.addEventListener('auxclick',e=>{
    if(e.button===2&&defer&&performance.now()<=defer.until)absorb(e);
  },true);
  window.addEventListener('pointercancel',cancelPress,true);
  window.addEventListener('blur',cancelPress);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelPress();});
  window.addEventListener('dragstart',()=>{cancelPress();close();},true);
  window.addEventListener('pointermove',e=>{
    if(press&&!press.long&&Math.hypot(press.x-e.clientX,press.y-e.clientY)>9){
      press.cancelled=true;clearTimeout(press.timer);
    }
    if(!pane||pane.zoom||pane.held||press||e.buttons||e.pointerType!=='mouse')return;
    const ref=where(e.target);
    if(!ref||ref.id===pane.ref.id||e.target.closest('#page-preview')){cancelHover();return;}
    const x=e.clientX,y=e.clientY;
    if(over&&over.id===ref.id&&Math.hypot(over.x-x,over.y-y)<6)return;
    cancelHover();
    const ctx=pane;
    const next=over={x,y,id:ref.id};
    next.timer=setTimeout(()=>{
      if(over!==next||pane!==ctx||ctx.zoom||press||!ref.origin.isConnected)return;
      const current=where(document.elementFromPoint(x,y));
      if(current?.id===ref.id)present(current,{x,y});
    },365);
  },{capture:true,passive:true});
  window.addEventListener('pointerout',e=>{if(!e.relatedTarget)cancelHover();},true);
  window.addEventListener('wheel',cancelHover,{passive:true,capture:true});
  window.addEventListener('input',e=>{if(e.target.id==='search'){cancelPress();close();}},true);
  window.addEventListener('keydown',e=>{
    if(!S.overview?.lab_pages||e.defaultPrevented||e.isComposing||e.keyCode===229)return;
    if(e.key==='Escape'&&(pane||press)){
      absorb(e);
      if(press){clearTimeout(press.timer);press.cancelled=true;press.long=true;}
      if(!e.repeat)backOrClose();
      return;
    }
    if(press&&!press.long){press.cancelled=true;clearTimeout(press.timer);}
    if(pane&&((e.altKey&&!e.ctrlKey&&e.key.toLowerCase()==='b')||((e.ctrlKey||e.metaKey)&&/^[kf]$/i.test(e.key))))close();
    if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.key.toLowerCase()!=='p')return;
    if(e.target.closest('textarea,input:not(.tf-check),select,[contenteditable=true]'))return;
    const ref=where(e.target,true);
    if(!ref&&!pane?.root.contains(e.target))return;
    absorb(e);if(e.repeat)return;
    if(pane)close(true);else present(ref,null,true);
  },true);
  return {bind,openCard,settings,close};
})();
