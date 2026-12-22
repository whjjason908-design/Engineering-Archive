/* A bounded, row-aligned window over EA's own result list.
   Card keys, pointer ranges and drag payloads always use the absolute result index. */
'use strict';
const Windowed=(()=>{
  // Individual CSS padding values saturate around 16.7 million CSS pixels in
  // Chromium. Compress the scroll track, never the cards. Both ends remain 1:1.
  const TRACK=12000000;
  let model=null,box=null,frame=0,requested=null,cached=null,resize=null;
  function remember(){
    const grid=$('grid'),scroll=$('wall-scroll');
    if(!grid||!scroll||!scroll.scrollTop)return;
    const boundary=scroll.getBoundingClientRect().top;
    const node=[...grid.querySelectorAll(':scope > .card')].find(n=>n.getBoundingClientRect().bottom>boundary);
    if(node)requested={ix:atEnd(scroll)?S.cards.length-1:Math.max(0,S.cards.findIndex(c=>c.id===node.dataset.id)),offset:0};
  }
  function reset(){
    model=null;requested=null;cached=null;
    if(box)box.scrollTop=0;
    cancelAnimationFrame(frame);frame=0;
  }
  function track(){
    const next=$('wall-scroll');
    if(next===box)return;
    resize?.disconnect();box?.removeEventListener('scroll',schedule);
    box=next;
    if(!box)return;
    box.addEventListener('scroll',schedule,{passive:true});
    resize=new ResizeObserver(remeasure);resize.observe(box);
  }
  function atEnd(el){return el.scrollTop>0&&el.scrollHeight-el.clientHeight-el.scrollTop<=2}
  function metrics(grid){
    const cs=getComputedStyle(grid),list=S.view==='list';
    const cols=list?1:Math.max(1,cs.gridTemplateColumns.split(' ').length);
    const gap=parseFloat(cs.rowGap)||0;
    const height=parseFloat(cs.getPropertyValue('--lab-row'))||302;
    const head=list?(grid.querySelector('.row-head')?.offsetHeight||0)+gap:0;
    const step=height+gap,rows=Math.ceil(S.cards.length/cols);
    const length=rows*step,track=Math.min(length,TRACK),extra=length-track;
    const inset=getComputedStyle(box);
    const topPad=parseFloat(inset.paddingTop)||0;
    const tail=head-gap+topPad+(parseFloat(inset.paddingBottom)||0)-box.clientHeight;
    // Keep one uncompressed viewport plus just the mounted overscan at both
    // ends. A fixed 128-row apron bent the thumb curve by ~150 cards at 300k.
    const visible=Math.max(1,Math.ceil(box.clientHeight/step)+1);
    const apron=2+Math.max(2,Math.ceil(460/step),Math.ceil((Math.ceil(36/cols)-visible)/2));
    const edge=Math.min(track/4,(apron+1)*step+box.clientHeight);
    return {cols,step,height,head,rows,extra,track,edge,tail,topPad};
  }
  function shift(m,y,back=false){
    if(!m.extra)return 0;
    const span=m.track+m.tail-2*m.edge+(back?m.extra:0);
    return Math.round(m.extra*Math.max(0,Math.min(1,(y-m.edge)/span)));
  }
  function logical(m,y){return y+shift(m,y)}
  function physical(m,y){return y-shift(m,y,true)}
  function windowFor(m,scrollTop) {
    const {cols,step,head,rows,track}=m;
    const top=logical(m,scrollTop),total=S.cards.length;
    const buffer=Math.max(2,Math.ceil(460/step));
    const visible=Math.max(1,Math.ceil(box.clientHeight/step)+1);
    const n=Math.min(rows,Math.max(visible+buffer*2,Math.ceil(36/cols)));
    const first=Math.max(0,Math.min(rows-n,Math.floor((top-head)/step)-Math.floor((n-visible)/2)));
    const padding=track-n*step;
    const before=Math.min(padding,Math.max(0,first*step-(top-scrollTop)));
    return {start:first*cols,end:Math.min(total,(first+n)*cols),virtual:true,before,after:padding-before};
  }
  function pad(grid,win){
    grid.style.paddingTop=win.before+'px';
    grid.style.paddingBottom=win.after+'px';
  }
  function range(grid,measured=null){
    track();
    const on=S.cards.length>CARD_PAGE;
    grid.classList.toggle('lab-window',on);
    box.classList.toggle('lab-window-scroll',on);
    if(!on){
      grid.style.removeProperty('padding-top');grid.style.removeProperty('padding-bottom');
      if(requested){
        const key=S.cards[requested.ix]?.id;requested=null;
        if(key)queueMicrotask(()=>{const n=Array.from(grid.children).find(x=>x.dataset.id===key);if(n)n.scrollIntoView({block:'start'})});
      }
      model=null;cached=null;
      return {start:0,end:S.cards.length,virtual:false};
    }
    const m=measured||metrics(grid);
    if(requested){
      const offset=requested.center?m.head+m.topPad+(m.height-box.clientHeight)/2:requested.offset;
      const top=Math.floor(Math.min(requested.ix,S.cards.length-1)/m.cols)*m.step+offset;
      cached=Math.max(0,physical(m,top));
      requested=null;
    }
    const w=windowFor(m,cached??box.scrollTop);
    pad(grid,w);
    model={...m,...w,top:cached??box.scrollTop,view:S.view};
    return model;
  }
  function mounted(grid){
    if(cached!==null){
      box.scrollTop=cached;cached=null;
    }
    if(!model)return;
    model.top=box.scrollTop;
    model.head=grid.querySelector('.row-head')?.offsetHeight||0;
    model.viewport=box.clientHeight;
    model.available=box.clientWidth;
    model.endPinned=atEnd(box);
  }
  function schedule(){
    if(!model)return;
    // Save the incoming scroll position before the wall folds its header.
    // A width change can temporarily truncate the old grid, so ignore that clamp.
    if(model.available===box.clientWidth&&model.viewport===box.clientHeight){
      model.top=box.scrollTop;model.endPinned=atEnd(box);
    }
    if(frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(!model||S.route!=='wall'||!box?.isConnected||Space.active())return;
      if(box.clientWidth!==model.available||box.clientHeight!==model.viewport){remeasure();return}
      model.top=box.scrollTop;
      model.endPinned=atEnd(box);
      const win=windowFor(model,model.top);
      if(win.start!==model.start||win.end!==model.end)renderResultsNow(true);
      else if(model.before!==win.before){
        pad($('grid'),win);Object.assign(model,win);
      }
    });
  }
  function remeasure(){
    // The transient overscan above the wall is exactly offset by padding
    // during a reader turn. Rebuild once, when the real viewport is ready.
    if(WallFlow.active)return;
    if(!model||!box?.isConnected||S.route!=='wall'||!box.clientWidth||!$('grid'))return;
    const m=metrics($('grid'));
    if(m.cols!==model.cols||m.step!==model.step||model.viewport!==box.clientHeight||model.available!==box.clientWidth){
      if(model.available===box.clientWidth&&m.cols===model.cols&&m.step===model.step&&
          Math.abs(model.top-box.scrollTop)>Math.abs(model.viewport-box.clientHeight)+2){
        model.top=box.scrollTop;model.endPinned=atEnd(box);
      }
      const top=logical(model,model.top),row=Math.floor(top/model.step);
      const bottom=model.endPinned;
      requested={ix:bottom?S.cards.length-1:row*model.cols,offset:bottom?0:Math.min(top-row*model.step,m.step-1)};
      // Reuse the geometry read above for this synchronous viewport change.
      renderResultsNow(true,m);
    }
  }
  // A theme can change both the column count and header height. Resolve
  // by ID before transferring a record, without focusing or opening a card.
  function keep(index,key){
    if(!S.cards[index]||S.cards[index].id!==key)return false;
    const grid=$('grid');
    if(!grid)return false;
    const match=()=>[...grid.children].find(el=>el.dataset.id===key);
    let node=match();
    if(!node&&model){requested={ix:index,center:true};renderResultsNow(true);node=match()}
    if(!node)return false;
    const area=$('wall-scroll').getBoundingClientRect(),rect=node.getBoundingClientRect();
    if(rect.bottom<=area.top+5||rect.top>=area.bottom-5)reveal(node);
    return true;
  }
  function to(index){
    const grid=$('grid');if(!grid||!S.cards[index])return;
    Space.finish();
    if(model){requested={ix:index,center:true};renderResultsNow(true)}
    const key=S.cards[index].id;
    const n=Array.from(grid.children).find(el=>el.dataset.id===key);
    if(!n)return;
    if(!model)n.scrollIntoView({block:'center',behavior:'instant'});
    n.focus({preventScroll:true});
    n.classList.add('lab-found');
    setTimeout(()=>n.classList.remove('lab-found'),2200);
  }
  function reveal(node){
    if(!model||!model.extra){node.scrollIntoView({block:'nearest',inline:'nearest'});return}
    const area=box.getBoundingClientRect(),r=node.getBoundingClientRect();
    const dy=r.top<area.top+model.head?r.top-area.top-model.head:r.bottom>area.bottom?r.bottom-area.bottom:0;
    if(dy)box.scrollTop=physical(model,logical(model,box.scrollTop)+dy);
  }
  // A precise return trip uses the actual scrollbar. An active-card
  // correction is a distance in *logical* (uncompressed) row coordinates.
  function restoreScroll(top){
    track();
    if(!box)return;
    if(model){cached=top;requested=null;renderResultsNow(true)}
    else box.scrollTop=top;
  }
  function moveScroll(dy){
    if(!box)return;
    const y=model?physical(model,logical(model,box.scrollTop)+dy):box.scrollTop+dy;
    restoreScroll(Math.max(0,y));
  }
  function firstVisible(){
    if(!model)return null;
    const area=box.getBoundingClientRect();
    return Array.from($('grid').children).find(n=>n.dataset.id&&n.getBoundingClientRect().bottom>area.top+model.head+2);
  }
  async function jump(){
    if(!S.cards.length||S.route!=='wall')return;
    Space.finish();
    const total=S.cards.length;
    const input=h('input',{class:'input',type:'number',min:1,max:total,value:Math.min(total,1+(model?Math.floor(logical(model,box.scrollTop)/model.step)*model.cols:0)),required:true,inputmode:'numeric'});
    const field=h('label',{class:'field'},h('span',{class:'field-label',text:L('目前排序中的位置（1 ～ '+total+'）','Position in these results (1 – '+total+')')}),input);
    const answer=dialog(L('跳至資料卡','Jump to card'),field,[
      {label:L('取消','Cancel'),value:false},{label:L('前往','Go'),primary:true,value:true}
    ]);
    const ok=$('layer').querySelector('.dialog-actions .btn-primary');
    ok.addEventListener('click',e=>{if(!input.reportValidity())e.stopImmediatePropagation()},true);
    input.select();input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();ok.click()}};
    if(await answer)to(input.valueAsNumber-1);
  }
  // The checkbox, menu and merge preview need current records in result
  // order. Only accept the short interval when it accounts for every ID.
  // A range across windows, a changed filter or an evicted row takes the
  // normal full path. Never retain copies across a data revision.
  function picked(){
    const {selected,cards}=S;
    if(!selected.size)return [];
    if(model&&model.end<=cards.length&&selected.size<=model.end-model.start){
      const local=[];
      for(let i=model.start;i<model.end;i++){
        const row=cards[i];
        if(selected.has(row.id))local.push(row);
      }
      if(local.length===selected.size)return local;
    }
    return cards.filter(row=>selected.has(row.id));
  }
  return {range,reset,remember,mounted,remeasure,jump,to,reveal,firstVisible,keep,picked,restoreScroll,moveScroll};
})();

// The large, unfiltered laboratory wall has a narrow ordered catalogue.
// No scroll requests are made by ordinary, filtered or searched responses.
// The small LRU belongs to this one result, never to a global revision.
const WallPages=(()=>{
  const limit=768,span=192;
  const EMPTY=Object.freeze([]);
  let state=null;
  const key='id revision title organize_state categories tags';
  function open(header){
    if(header.window!==1||header.card_fields.join(' ')!==key||!Array.isArray(header.seed)||header.seed.length!==144)throw Error('Invalid wall window');
    return header.seed;
  }
  function compact(row){
    if(typeof row[0]!=='string'||!row[0]||!Number.isSafeInteger(row[1])||typeof row[2]!=='string'||
       typeof row[3]!=='string'||!(row[4]===null||Array.isArray(row[4]))||!(row[5]===null||Array.isArray(row[5])))throw Error('Invalid inventory');
    return {id:row[0],revision:row[1],title:row[2],organize_state:row[3],categories:row[4]||EMPTY,tags:row[5]||EMPTY};
  }
  function matches(card,row){
    return card&&row&&card.id===row.id&&card.revision===row.revision&&card.title===row.title&&
      card.organize_state===row.organize_state&&card.cover&&Array.isArray(card.attachments)&&
      Array.isArray(card.tags)&&Array.isArray(card.categories)&&Array.isArray(card.matches);
  }
  function checkSeed(cards,initial){
    const items=[...cards.slice(0,96),...cards.slice(-48)];
    const byId=new Map(initial.map(card=>[card.id,card]));
    if(byId.size!==items.length||items.some(row=>!matches(byId.get(row.id),row)))throw Error('Incomplete initial window');
  }
  function publish(data){
    clearTimeout(state?.retry);
    state?.controller?.abort();
    state=data.seed?{cards:data.cards,cache:new Map(data.seed.map(c=>[c.id,c])),request:null,controller:null,
      first:0,end:0,cursor:0,paused:false,notice:false,failures:0,retry:0,nextTry:0}:null;
  }
  async function fetchWindow(snapshot,rows,signal){
    const items=rows.map(c=>[c.id,c.revision]);
    const result=await requestData('/api/wall/views',{items},signal);
    if(snapshot!==state||signal?.aborted)return;
    if(result.stale){
      S.stale=true;snapshot.paused=true;
      if(!S.selected.size&&!Space.active())setTimeout(()=>{if(state===snapshot&&S.stale)pulse()},0);
      throw new ApiError({code:'stale',zh:'有卡片剛剛變更，將在目前操作完成後更新。',en:'One or more cards changed. The wall will refresh after this action.'});
    }
    if(!Array.isArray(result.cards)||result.cards.length!==rows.length||result.cards.some((card,i)=>!matches(card,rows[i]))){
      throw new ApiError({code:'incomplete',zh:'這一區的資料尚未完整載入。',en:'This section has not finished loading.'});
    }
    return result.cards;
  }
  // Merging up to 100 off-screen items also needs the number of attachments
  // and whether each item has a summary. Recheck that the selection survived.
  async function forMerge(rows){
    if(!state)return rows;
    const snapshot=state;
    const records=await fetchWindow(snapshot,rows);
    if(state!==snapshot||!records||S.selected.size!==rows.length||S.route!=='wall'||
       rows.some(c=>S.selected.get(c.id)!==c.revision))return;
    return records;
  }
  function view(row){
    if(!state)return row;
    const cache=state.cache,item=cache.get(row.id);
    if(!item)return row;
    cache.delete(row.id);cache.set(row.id,item);
    return item;
  }
  function paint(){
    if(S.route!=='wall'||!$('grid')?.querySelector('.card[aria-busy=true]'))return;
    renderResultsNow(true);
  }
  function fill(snapshot,first,end){
    const rows=snapshot.cards,cache=snapshot.cache;
    const movement=first-snapshot.cursor;
    snapshot.cursor=first;
    if(snapshot.paused||performance.now()<snapshot.nextTry)return;
    let missing=-1;
    for(let i=first;i<end;i++)if(!cache.has(rows[i].id)){missing=i;break}
    const ahead=missing<0,reverse=movement<0||end===rows.length;
    if(ahead){
      // On an ordinary scroll, look just beyond the mounted buffer. Never
      // delay an interaction for a speculative read or fetch every skipped page.
      if(snapshot.request||!movement||(Math.abs(movement)>span&&end!==rows.length))return;
      const look=Math.min(48,Math.max(24,end-first));
      for(let j=0;j<look;j++){
        const i=reverse?first-1-j:end+j;
        if(!rows[i])break;
        if(!cache.has(rows[i].id)){missing=i;break}
      }
      if(missing<0)return;
    }
    if(snapshot.request&&missing>=snapshot.first&&missing<snapshot.end)return;
    snapshot.controller?.abort();
    const c=snapshot.controller=new AbortController();
    const anchor=ahead?(reverse?missing-span+1:missing):
      Math.min(first,Math.max(end-span,missing-(reverse?span-60:56)));
    const start=Math.max(0,Math.min(rows.length-span,anchor));
    snapshot.first=start;snapshot.end=Math.min(rows.length,start+span);
    const ask=rows.slice(start,snapshot.end).filter(row=>!cache.has(row.id));
    snapshot.request=fetchWindow(snapshot,ask,c.signal).then(cards=>{
      if(!cards||state!==snapshot||c.signal.aborted)return false;
      for(const card of cards)cache.set(card.id,card);
      while(cache.size>limit)cache.delete(cache.keys().next().value);
      clearTimeout(snapshot.retry);
      snapshot.notice=false;snapshot.failures=0;snapshot.nextTry=0;
      paint();
      return true;
    }).catch(e=>{
      if(c.signal.aborted||state!==snapshot)return false;
      // A failed look-ahead is silent until its rows actually enter the wall.
      // Stale revisions are handled by pulse, never by retrying outdated data.
      if(!snapshot.paused&&(S.route!=='wall'||!$('grid')?.querySelector('.card[aria-busy=true]')))return false;
      const retry=()=>{
        if(state!==snapshot)return;
        clearTimeout(snapshot.retry);snapshot.nextTry=0;
        if(S.stale||snapshot.paused)pulse();else paint();
      };
      if(!snapshot.paused){
        // One bounded recovery. Further scrolls can request a new view even
        // after the eight-second action toast has expired.
        clearTimeout(snapshot.retry);
        snapshot.failures++;
        snapshot.nextTry=performance.now()+(snapshot.failures===1?945:1500);
        if(snapshot.failures===1)snapshot.retry=setTimeout(retry,1000);
      }
      if(!snapshot.notice){
        snapshot.notice=true;
        toast(e.message,'error',{label:L('重試','Retry'),run:retry});
      }
      return false;
    }).finally(()=>{
      if(snapshot.controller===c){snapshot.request=snapshot.controller=null}
    });
  }
  function prefetch(first,end){
    if(state)fill(state,first,end);
  }
  async function ready(){
    const snapshot=state;
    while(snapshot===state&&document.querySelector('#grid>.card[aria-busy=true]')){
      if(!snapshot?.request||snapshot.paused)return false;
      if(!await snapshot.request&&!snapshot.request)return false;
    }
    return snapshot===state;
  }
  return {open,compact,checkSeed,publish,view,prefetch,forMerge,ready,stored:()=>state?.cache.size||0};
})();
