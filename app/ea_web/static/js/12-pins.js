/* Six persistent 3D shortcuts. Only a small list of archive-local IDs lives
   between launches. The wall's query, selection and scroll anchor are not
   used as a store for shortcuts. Nothing is written to the source cards. */
'use strict';
const Pins=(()=>{
  const empty=()=>({ids:[],only:false});
  const prefs=()=>S.overview?.lab_shortcuts||empty();
  const count=()=>prefs().ids.length;
  const active=id=>prefs().ids.includes(id);
  const path=()=>S.overview?.archive?.path;
  const number=i=>String(i+1).padStart(2,'0');
  const title=()=>L('3D 快捷卡片','3D shortcuts');
  let writing=false;
  const button=(name,fn,...kids)=>h('button',{type:'button',title:name,'aria-label':name,onclick:fn},...kids);
  function paint(el,id){
    const on=active(id);
    const name=on?L('取消固定','Unpin'):L('固定到 3D','Pin to 3D');
    fill(el,icon('pin',15),h('span',{text:name}));
    el.title=on?L('從 3D 快捷移除','Remove from 3D shortcuts'):name;
    el.setAttribute('aria-label',el.title);
    el.setAttribute('aria-pressed',String(on));
    el.disabled=writing;
  }
  function detail(card){
    if(!S.overview?.archive)return null;
    const el=button(title(),()=>guard(()=>toggle(card.id)));
    el.id='lab-pin';el.className='lab-pin';
    paint(el,card.id);
    return el;
  }
  function sync(){
    const pin=$('lab-pin');
    if(pin&&S.detailId)paint(pin,S.detailId);
    for(const el of document.querySelectorAll('.lab-quick')){
      const n=count(),tip=title()+'  ·  '+n+' / 6'+(el.id==='lab-quick'?Toolbox.keyHint('quick'):'');
      el.title=tip;el.setAttribute('aria-label',tip);
      el.dataset.count=String(n);el.querySelector('b').textContent=n||'';
    }
  }
  async function records(update=null,signal=null){
    const archive=path();
    if(!S.overview?.archive||!archive||!update&&!count())return {...empty(),cards:[]};
    const data=await requestData('/api/lab/shortcuts',{archive,...update},signal);
    if(path()!==archive||data.cards.some((c,i)=>c.id!==data.ids[i]))throw new Error(L('資料庫已變更','The archive changed'));
    if(!signal?.aborted&&(update||!writing)){
      S.overview.lab_shortcuts={ids:data.ids,only:data.only};sync();Studio.updateButtons();
    }
    return data;
  }
  async function save(ids,only){
    if(writing)return;
    writing=true;sync();
    try{return await records({ids,only:!!only})}
    finally{writing=false;sync()}
  }
  async function toggle(id,addOnly=false){
    if(writing||!id)return;
    const on=active(id);
    if(on&&addOnly)return;
    if(!on&&count()>=6){await manage(null,id);return}
    const list=prefs().ids.filter(k=>k!==id);
    if(!on)list.push(id);
    const data=await save(list,prefs().only);
    if(!data)return;
    toast((on?L('已從 3D 快捷移除','Removed from shortcuts'):L('已固定到 3D','Pinned to 3D'))+'　'+list.length+' / 6',null,
      {label:L('調整順序','Arrange'),run:()=>Space.shortcuts()});
  }
  function control(short=false){
    if(!S.overview?.archive)return null;
    const el=button(title(),()=>Space.shortcuts(),icon('pin',16),h('span',{text:L('快捷','Pins')}),h('b',{text:count()||''}));
    el.id=short?'lab-stage-pins':'lab-quick';el.dataset.count=String(count());
    el.className='lab-button lab-quick';el.setAttribute('aria-haspopup','dialog');
    const valid=()=>!writing&&S.dragCards&&S.dragOrigin?.isConnected&&!Space.active();
    el.ondragover=e=>{if(valid()){e.preventDefault();e.dataTransfer.dropEffect='copy';el.classList.add('drop-hot')}};
    el.ondragleave=()=>el.classList.remove('drop-hot');
    el.ondrop=e=>{
      el.classList.remove('drop-hot');
      if(!valid())return;
      e.preventDefault();e.stopPropagation();
      const id=S.dragOrigin.dataset.id;endCardDrag();
      guard(()=>toggle(id,true));
    };
    return el;
  }
  // Resolve a slot to the live wall element if present. An off-screen
  // shortcut flies to the pin control. It must never land in another ID's
  // cell, page the wall behind the reader, or overwrite an active filter.
  function arrange(s,b,pool){
    const pins=s.pins||empty(),rows=[];
    const anchor=Toolbox.visible('quick')?.getBoundingClientRect();
    for(const [i,card] of (pins.cards||[]).entries()){
      let d=s.visible.find(v=>v.node.dataset.id===card.id);
      if(!d){
        const edge=anchor?anchor.left-b.left+anchor.width*.5:b.width*.84;
        d={node:null,ix:-1,x:Math.min(b.width-24,Math.max(24,edge))-.5*b.width+(i-2.5)*5,
          y:b.height*.5+72,w:86,h:81,id:card.id,remote:true};
      }
      d.pinned=true;d.data=card;rows.push(d);
    }
    const reserved=rows.length;
    const candidates=pool.filter(d=>!rows.includes(d));
    const n=pins.only&&reserved?0:Math.min(candidates.length,6-reserved);
    for(let i=0;i<n;i++)rows.push(candidates[Math.round(i*(candidates.length-1)/Math.max(1,n-1))]);
    // A preference can reserve a visible position. Only a direct user
    // command may borrow one of the saved shortcuts.
    const available=reserved<6&&(!pins.only||!reserved);
    const keepId=s.ticket?.id||(available?ReadingPlace.requested:'');
    const match=keepId&&s.visible.find(d=>d.node.dataset.id===keepId);
    if(match&&!rows.includes(match)){
      if(rows.length===reserved&&rows.length<6)rows.push(match);
      else{
        // An explicit Alt+B or drag may borrow one position for this trip.
        // The new record is never inserted into the saved set implicitly.
        const dist=d=>Math.hypot(d.x-match.x,d.y-match.y);
        let index=Math.min(reserved,rows.length-1);
        for(let i=index+1;i<rows.length;i++)if(dist(rows[i])<dist(rows[index]))index=i;
        rows[index]=match;
      }
    }
    return rows;
  }
  // Search only the compact in-memory wall index. Yield between groups to
  // keep typing and Escape responsive even with hundreds of thousands of IDs.
  function matches(card,term){
    if(!term)return true;
    if(card.title.toLowerCase().includes(term))return true;
    if(card.categories?.some(t=>t.toLowerCase().includes(term)))return true;
    return card.tags?.some(t=>('#'+(typeof t==='string'?t:t.name)).toLowerCase().includes(term));
  }
  async function manage(s,offer=null){
    if(writing||$('lab-pin-board')||$('layer').childElementCount||$('lab-dialog')||S.route!=='wall'||!S.overview?.archive)return;
    const previous=document.activeElement,archive=path();
    const dlg=h('dialog',{id:'lab-pin-board','aria-labelledby':'lab-pin-title'});
    const countLabel=h('output'),status=h('span',{class:'pin-status',role:'status'});
    const chosen=h('ol',{class:'pin-chosen','aria-label':L('固定順序','Pinned order')});
    const input=h('input',{class:'input',type:'search',autocomplete:'off',
      placeholder:L('標題、分類、標籤或 #序號','Title, category, tag or #number'),
      'aria-label':L('從目前結果搜尋','Search current results')});
    const results=h('div',{class:'pin-results','aria-label':L('工作牆結果','Wall results')});
    const only=h('input',{type:'checkbox'});
    const reset=button(L('清除固定','Clear pins'),()=>{ids=[];only.checked=false;refresh();input.focus()},L('清除固定','Clear pins'));
    const close=()=>{
      if(busy)return;
      revision++;controller.abort();
      dlg.close();dlg.remove();
      if(previous?.isConnected)previous.focus({preventScroll:true});
    };
    const apply=button(L('儲存','Save'),commit,L('儲存','Save'));
    const cancel=button(L('取消','Cancel'),close,L('取消','Cancel'));
    const cross=button(L('關閉','Close'),close,icon('close',17));
    apply.className='btn btn-primary';cancel.className='btn';
    const note=L('拖曳排序或用箭頭調整。切換分類後仍會保留。','Drag or use the arrows to reorder. Pins stay when you filter.');
    const info=h('p',{class:'pin-info',text:note});
    const header=h('div',{class:'pin-head'},h('div',{},h('small',{text:'EA    /    QUICK ACCESS'}),
      h('h2',{id:'lab-pin-title',text:title()})),countLabel,cross);
    const supply=h('section',{class:'pin-source'},h('h3',{text:L('從工作牆挑選','Choose from the wall')}),
      h('label',{class:'pin-find'},icon('search',16),input),results);
    const slots=h('section',{class:'pin-order'},h('div',{},h('h3',{text:L('展示順序','Display order')}),reset),
      chosen,h('label',{class:'pin-only'},only,L('只顯示固定卡片','Pinned cards only')),
      h('small',{class:'pin-policy'}));
    const foot=h('div',{class:'pin-foot'},status,cancel,apply);
    dlg.append(header,info,h('div',{class:'pin-scroll'},slots,supply),foot);
    let ids=[],busy=false,revision=0,dragId=null,loaded=false;
    const controller=new AbortController(),known=new Map(),suggestions=new Map();
    const remember=c=>{if(c?.id)known.set(c.id,c)};
    const suggest=c=>{if(c?.id){suggestions.set(c.id,c);remember(c)}};
    if(offer)suggest(S.detailId===offer?S.detail:S.cards.find(c=>c.id===offer));
    if(s?.reading)suggest(s.landings[s.choice]?.data);
    for(const v of s?.landings||[])suggest(v.data);
    if(S.detail)suggest(S.detail);
    const visible=[...$('grid').querySelectorAll(':scope>.card')];
    const zone=$('wall-scroll').getBoundingClientRect();
    for(const el of visible){
      const r=el.getBoundingClientRect();
      if(r.bottom>zone.top&&r.top<zone.bottom)suggest(S.cards[el.archiveIndex]);
    }
    const desc=c=>[c.categories?.[0],...((c.tags||[]).slice(0,2).map(t=>'#'+(typeof t==='string'?t:t.name)))].filter(Boolean).join('  ·  ')||
      [c.kind?kindLabel(c.kind):'',cardDate(c)?.text].filter(Boolean).join('  ·  ')||L('未分類','Uncategorized');
    function badge(c){
      return h('span',{class:'pin-copy',dir:'auto'},h('strong',{text:c.title}),h('small',{text:desc(c)}));
    }
    const caption=c=>c.title+'  /  '+desc(c);
    function shift(from,to){
      if(busy||to<0||to>=ids.length||from<0||from===to)return;
      const [id]=ids.splice(from,1);ids.splice(to,0,id);
      refresh();const row=chosen.children[to];
      row?.focus({preventScroll:true});row?.scrollIntoView({block:'nearest'});
    }
    function toggleDraft(c){
      if(busy)return;
      if(ids.includes(c.id))ids=ids.filter(key=>key!==c.id);
      else if(ids.length===6){status.textContent=L('已滿六張，請先移除一張。','Six slots in use. Remove one to add another.');return}
      else{ids.push(c.id);remember(c)}
      refresh();
    }
    function redraw(){
      const current=document.activeElement,selected=current?.closest('.pin-chosen li');
      const index=selected?[...chosen.children].indexOf(selected):-1;
      const slots=ids.map((id,i)=>{
        const c=known.get(id);
        const up=button(L('上移','Move up')+' · '+c.title,()=>shift(i,i-1),icon('down',16));
        up.className='pin-up';up.disabled=!i;
        const down=button(L('下移','Move down')+' · '+c.title,()=>shift(i,i+1),icon('down',16));
        down.disabled=i===ids.length-1;
        const remove=button(L('移除快捷','Unpin')+' · '+c.title,()=>toggleDraft(c),icon('close',14));
        remove.className='pin-remove';
        const item=h('li',{draggable:'true',tabindex:'0',title:caption(c),'aria-keyshortcuts':'Alt+ArrowUp Alt+ArrowDown',
          onkeydown:e=>{
            if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();shift(i,i+(e.key==='ArrowUp'?-1:1))}
          },
          ondragstart:e=>{dragId=id;e.stopPropagation();e.dataTransfer.effectAllowed='move'},
          ondragover:e=>{if(dragId){e.preventDefault();item.classList.add('pin-drop')}},
          ondragleave:()=>item.classList.remove('pin-drop'),
          ondragend:()=>{dragId=null;item.classList.remove('pin-drop')},
          ondrop:e=>{if(dragId){e.stopPropagation();e.preventDefault();shift(ids.indexOf(dragId),i);dragId=null}}
        },h('i',{text:number(i)}),badge(c),up,down,remove);
        return item;
      });
      if(!ids.length)slots.push(h('li',{class:'pin-blank'},icon('pin',25),h('strong',{text:L('自動挑選','Automatic selection')}),
        h('span',{text:L('點選一張卡片，把它留在這裡。','Choose a card to keep it here.')})));
      fill(chosen,...slots);
      if(index>=0)(ids.length?chosen.children[Math.min(ids.length-1,index)]:input)?.focus({preventScroll:true});
      countLabel.textContent=ids.length+' / 6';
      only.disabled=reset.disabled=!ids.length;
      if(!ids.length)only.checked=false;
      dlg.querySelector('.pin-policy').textContent=only.checked?
        L('只用這些卡片，依照上方順序翻找。','Browse just these cards in order.'):
        L('空位由目前可見的卡片補上。','Visible cards fill unused slots.');
      status.textContent=offer&&ids.length===6&&!ids.includes(offer)?L('已滿六張，請先移除一張。','Remove one to make room.'):L('最多固定六張','Up to six pins');
    }
    function pick(c,index=-1){
      const n=ids.indexOf(c.id);
      const item=button(caption(c),()=>toggleDraft(c),h('i',{text:index>=0?'#'+(index+1):
        s?.reading&&s.landings[s.choice]?.id===c.id?L('翻找中','Held'):L('目前','Here')}),badge(c),icon(n>=0?'check':'plus',16));
      item.dataset.key=c.id;item.setAttribute('aria-pressed',String(n>=0));return item;
    }
    function list(){
      const token=++revision,seen=new Set();
      const query=input.value.trim().toLowerCase();
      const ix=/^#\d+$/.test(query)?Number(query.slice(1))-1:null;
      fill(results);
      const append=(c,i)=>{
        if(!c||seen.has(c.id))return;
        seen.add(c.id);results.append(pick(c,i));
      };
      if(!query)suggestions.forEach(c=>append(c,-1));
      const rows=S.cards;
      let cursor=0;
      function batch(){
        if(token!==revision||!dlg.open)return;
        const start=performance.now(),frag=document.createDocumentFragment();
        const cap=seen.size+28;
        while(cursor<rows.length&&seen.size<cap){
          const i=cursor++,c=rows[i];
          if(!seen.has(c.id)&&matches(c,query)){seen.add(c.id);frag.append(pick(c,i))}
          if(!(cursor%256)&&performance.now()-start>5){
            results.append(frag);setTimeout(batch,0);return;
          }
        }
        results.append(frag);
        if(cursor<rows.length){
          const more=button(L('顯示更多','Show more'),()=>{more.remove();batch()},L('顯示更多','Show more'));
          more.className='pin-more';results.append(more);
        }
        if(!seen.size)results.append(h('p',{text:L('目前結果沒有符合的卡片。','No match in these results.')}));
      }
      if(ix!==null){append(rows[ix],ix);cursor=rows.length}
      batch();
    }
    function refresh(){
      redraw();
      for(const el of results.querySelectorAll('[data-key]')){
        const has=ids.includes(el.dataset.key);
        if(el.getAttribute('aria-pressed')===String(has))continue;
        el.setAttribute('aria-pressed',String(has));el.lastChild.replaceWith(icon(has?'check':'plus',16));
      }
    }
    async function commit(){
      if(!loaded||busy||path()!==archive)return;
      busy=true;apply.disabled=true;chosen.inert=results.inert=only.disabled=reset.disabled=true;
      try{
        const next=await save(ids,only.checked);
        if(next&&s?.stage.isConnected)await Space.reseat(s,next);
        busy=false;close();
      }catch(error){
        status.textContent=error.message;busy=false;apply.disabled=false;
        chosen.inert=results.inert=only.disabled=reset.disabled=false;
      }
    }
    input.addEventListener('input',list);only.addEventListener('change',redraw);
    input.addEventListener('keydown',e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();results.querySelector('button[data-key]')?.click()}
    });
    dlg.onkeydown=e=>e.stopPropagation();
    dlg.oncancel=e=>{e.preventDefault();close()};
    dlg.onpointerdown=e=>{if(e.target===dlg){
      const r=dlg.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();
    }};
    document.body.append(dlg);dlg.showModal();
    if(Studio.enabled())dlg.animate([{transform:'translateY(9px)',clipPath:'inset(0 0 14% 0)'},{transform:'none',clipPath:'inset(0)'}],
      {duration:Studio.delay(186),easing:'cubic-bezier(.14,.7,.22,1)'});
    input.disabled=apply.disabled=reset.disabled=only.disabled=true;
    try{
      const saved=await records(null,controller.signal);
      if(!dlg.open)return;
      saved.cards.forEach(remember);ids=saved.ids.slice();only.checked=saved.only;
      redraw();list();loaded=true;input.disabled=apply.disabled=false;
      if(matchMedia('(pointer:fine)').matches)input.focus({preventScroll:true});
    }catch(error){if(dlg.open)status.textContent=error.message}
  }
  return {manage,active,records,count,arrange,detail,control,sync,toggle};
})();
