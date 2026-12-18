/* Two records, one comparison. A local draft, bookmark and new note are distinct. */
'use strict';
const Desk=(()=>{
  const path=()=>S.overview?.archive?.path;
  const drafts=new Map();
  let here=null,session=null;
  const enabled=()=>S.overview?.archive&&S.route==='wall'&&!S.draft&&!S.offline;
  const home=()=>S.overview?.lab_desk||{sequence:0,ids:[]};
  const title=()=>L('對照台','Compare');
  const code=i=>i?'B':'A';
  const button=(cls,tip,fn,...kids)=>h('button',{type:'button',class:cls,title:tip,'aria-label':tip,onclick:fn},...kids);
  const words=(text,cls)=>h('span',{text,class:cls,dir:'auto'});
  const pairKey=ids=>JSON.stringify(ids);
  const canMove=()=>!Studio.quiet()&&Studio.prefs.ui;
  const markIcon=(name,n=16)=>Studio.mark(name,n);
  function sync(){
    const el=$('lab-compare');
    if(!el)return;
    el.dataset.kept=home().ids.length?'yes':'no';
    el.disabled=!enabled()||!S.cards.length&&!home().ids.length&&!S.detailId&&!S.overview?.lab_shortcuts?.ids?.length;
    el.title=title()+'  ·  '+(S.selected.size===2?L('對照選取的兩張卡','Compare selected cards'):
      home().ids.length?L('繼續上次的對照','Resume the bookmark'):L('可拖入卡片','Drop cards here'))+Toolbox.keyHint('compare');
  }
  function launcher(kind,choose){
    if(!S.overview?.archive)return null;
    const label=kind==='batch'?L('對照兩張','Compare pair'):title();
    const el=button('desk-key dk-'+kind,label,()=>open(choose?.()),markIcon('pair',kind==='main'?18:16),words(label));
    el.setAttribute('aria-haspopup','dialog');
    if(kind==='batch')el.classList.add('btn');
    if(kind==='main'){
      el.id='lab-compare';el.classList.add('lab-button');
      // Only EA's own in-memory references may enter the desk.
      const valid=()=>S.dragOrigin?.isConnected&&S.dragCards?.length&&!Space.active();
      el.ondragover=e=>{if(valid()){e.preventDefault();e.dataTransfer.dropEffect='copy';el.classList.add('drop-hot')}};
      el.ondragleave=()=>el.classList.remove('drop-hot');
      el.ondrop=e=>{
        el.classList.remove('drop-hot');if(!valid())return;
        e.preventDefault();e.stopPropagation();
        const ids=S.dragCards.length===2?S.dragCards.map(c=>c.id):[S.dragOrigin.dataset.id];
        endCardDrag();open(ids);
      };
    }
    return el;
  }
  function primary(ids){
    if(ids?.length)return ids;
    if(S.selected.size===2)return Array.from(S.selected.keys());
    if(S.selected.size===1)return [S.selected.keys().next().value];
    return [];
  }
  function neighbourhood(stage){
    const pool=new Map();
    const add=c=>{if(c?.id&&!pool.has(c.id))pool.set(c.id,c)};
    if(stage?.reading)add(stage.landings[stage.choice]?.data);
    for(const row of stage?.landings||[])add(row.data);
    add(S.detail);
    const onScreen=Windowed.firstVisible()?.dataset.id;
    for(const node of document.querySelectorAll('#grid>.card[data-id]')){
      const i=node.archiveIndex;
      if(!Number.isInteger(i)||S.cards[i]?.id!==node.dataset.id)continue;
      if(pool.size>=24)break;
      if(!onScreen||node.dataset.id===onScreen||pool.has(onScreen))add(WallPages.view(S.cards[i]));
    }
    for(const c of S.cards.slice(0,18))add(WallPages.view(c));
    return [...pool.values()];
  }
  function suggest(ids,near){
    if(ids.length===2)return ids;
    const seed=ids[0]||near[0]?.id;
    if(!seed)return [];
    const active=near.find(r=>r.id===seed),others=near.filter(c=>c.id!==seed);
    let match=others[0];
    if(active&&others.length){
      const graph=traceRecords([active,...others].map(data=>({data})));
      const csv=c=>c?.attachments?.some(a=>a.ext==='CSV');
      match=(S.style==='cyberpunk'&&csv(active)&&others.find(csv))||others[graph[0][0]?.i-1]||match;
    }
    return [seed,match?.id].filter(Boolean);
  }
  function open(ids=[],from=null){
    if(!enabled()||here||$('lab-pin-board')||$('lab-dialog')||$('layer').childElementCount)return;
    if(session!==path()){drafts.clear();session=path()}
    const restore=document.activeElement;
    const hold=Space.holdDesk();
    if(hold?.blocked)return;
    const stage=hold?.stage;
    const selected=primary(ids);
    const preferred=selected.length?selected:stage?.reading?[stage.landings[stage.choice].id]:S.detailId?[S.detailId]:[];
    const resume=!preferred.length&&home().ids.length&&!from;
    const near=neighbourhood(stage);
    const use=resume?[]:from?.trail?preferred:suggest(preferred,near);
    if(!resume&&!use.length)use.push(...(S.overview.lab_shortcuts?.ids||[]).slice(0,2));
    const dlg=here=h('dialog',{id:'lab-desk','aria-labelledby':'dk-title'});
    const scope=path();
    let rev=0,committing=false,busy=false,request=null,mark=null,pair=[],state=null;
    let board=null,dirty=false,savedId=null,stamp='',picking=null,backup=null;
    let noteAdded=false,saveTimer;
    const post=(action,body={},signal)=>requestData('/api/lab/desk',{archive:scope,action,...body},signal);
    const current=()=>dlg===here&&scope===path();
    const text=h('textarea',{class:'dk-text',rows:4,maxlength:4000,dir:'auto','aria-label':L('對照筆記','Comparison notes'),
      placeholder:L('寫下差異，或記下下一步想驗證的事…','What changed? What would you test next?')});
    const status=h('div',{class:'dk-status',role:'status','aria-live':'polite'});
    function say(message='',warning=false){
      status.textContent=message;status.dataset.warning=warning?'yes':'no';
    }
    const info=h('div',{class:'dk-facts'});
    const lines=h('div',{class:'dk-pair'});
    const boardSlot=h('div',{class:'dk-view'});
    const ink=Evidence.signature(change);
    const inkBtn=button('dk-icon dk-pen',L('手寫或畫草圖','Draw a sketch'),()=>{
      ink.el.hidden=!ink.el.hidden;inkBtn.setAttribute('aria-expanded',String(!ink.el.hidden));
      if(!ink.el.hidden)ink.el.scrollIntoView({block:'nearest'});
    },markIcon('pen'));
    const recover=button('dk-recover',L('取回此視窗上一次未存的對照、文字和筆跡','Restore this window’s previous unsaved comparison'),()=>{
      if(!backup||committing||busy)return;
      const prior=JSON.parse(backup);
      loadPair(prior.ids,prior,'recover');
    },markIcon('reopen',13),words(L('回到草稿','Restore draft')));
    recover.hidden=true;
    const save=button('dk-save',L('另存為一張新筆記卡','Make a new note card'),()=>write('note'),markIcon('note'),words(L('存成筆記卡','Save as note')));
    const reveal=button('dk-reveal',L('開啟剛存的筆記','Open the saved note'),()=>go(savedId),words(L('開啟筆記','View note')),markIcon('next',13));
    const selector=h('select',{'aria-label':L('對照台風格','Comparison lens')},Evidence.keys.map(key=>h('option',{value:key,text:Studio.definition(key)[1]})));
    const book=button('dk-book',L('將兩張卡、風格、讀數與筆記保存在這個資料庫','Keep this pair, lens, position and draft in this archive'),()=>write('mark'),
      markIcon('ribbon'),words(L('留書籤','Bookmark')));
    book.title+=' · Ctrl+S';
    const recall=button('dk-icon dk-recall',L('取回書籤','Recall bookmark'),restoreMark,markIcon('reopen'));
    const erase=button('dk-icon dk-clear',L('移除本機書籤，保留目前畫面','Forget bookmark, keep the desk open'),()=>write('clear'),markIcon('unmark'));
    const close=button('dk-icon dk-close',L('回到原處','Return'),()=>finish(),icon('close',17));
    const header=h('header',{class:'dk-head'},
      h('h2',{id:'dk-title'},markIcon('pair',22),title()),
      h('div',{class:'dk-select'},markIcon('layers'),selector),
      h('div',{class:'dk-actions'},recall,book,erase,close));
    const journal=h('section',{class:'dk-journal'},
      h('div',{class:'dk-caption'},h('label',{for:'dk-entry',text:L('我的觀察','Observations')}),recover,inkBtn),
      text,ink.el,h('div',{class:'dk-foot'},reveal,save),status);
    text.id='dk-entry';
    const side=h('aside',{class:'dk-side'},info,journal);
    const work=h('div',{class:'dk-work'},h('div',{class:'dk-left'},lines,boardSlot),side);
    const main=h('div',{class:'dk-core'},header,work);
    const picker=h('section',{class:'dk-picker',hidden:true,'aria-label':L('換卡片','Choose a card')});
    dlg.append(main,picker);dlg.dataset.lens=from?.lens||S.style;dlg.dataset.quiet=canMove()?'no':'yes';
    selector.value=dlg.dataset.lens;recall.hidden=erase.hidden=reveal.hidden=true;
    const normal=()=>JSON.stringify(state);
    const full=()=>!!state&&pair.length===2&&pair.every(Boolean);
    const exact=()=>full()&&JSON.stringify(mark?.page)===normal();
    function repaint(){
      const block=busy||committing,there=!!mark?.page,perfect=exact();
      const ready=full()&&!block;
      save.disabled=!ready||stamp===normal();
      book.disabled=!ready||perfect;book.dataset.active=perfect?'yes':'no';
      book.lastElementChild.textContent=perfect?L('已留書籤','Saved'):there?L('更新書籤','Update bookmark'):L('留書籤','Bookmark');
      erase.hidden=recall.hidden=!there;erase.disabled=block;recall.disabled=block||perfect;
      selector.disabled=!ready;text.disabled=inkBtn.disabled=!ready;close.disabled=committing;
      ink.el.inert=lines.inert=boardSlot.inert=block;
      recover.hidden=!backup;recover.disabled=block;
      reveal.hidden=!savedId;
    }
    function flush(){
      clearTimeout(saveTimer);
      if(dirty&&state&&full())Recovery.compare(state);
    }
    function keep(){
      flush();
      if(!state||!state.ids.length||!state.ids[1])return;
      const key=pairKey(state.ids);
      if(backup||dirty||savedId||state.text||state.ink.length){
        drafts.set(key,{state:normal(),savedId,stamp,dirty,backup,world:S.style});
      }else drafts.delete(key);
    }
    function change(){
      if(!state)return;
      state.text=text.value;state.ink=ink.read();
      if(dlg.dataset.lens!==state.lens)dlg.dataset.lens=state.lens;
      clearTimeout(saveTimer);saveTimer=setTimeout(flush,350);
      if(!dirty){dirty=true;say(L('Ctrl+S 留書籤。要在工作牆找回，請按「存成筆記卡」。','Ctrl+S sets a bookmark. Choose Save as note to find it on the wall.'))}
      repaint();
    }
    function finish(){
      if(committing||!current()&&here!==dlg)return;
      flush();window.removeEventListener("pagehide",flush);
      keep();here=null;request?.abort();board?.destroy();picking?.stop();
      dlg.close();dlg.remove();
      hold?.release();
      if(restore?.isConnected)restore.focus({preventScroll:true});
      sync();WallIdle.activity();
      if(!S.offline&&!Space.active()&&S.route==='wall'){
        if(noteAdded){
          S.stale=false;
          if(savedId)toast(L('已存到「我的對照筆記」。','Saved to My comparisons.'),null,
            {label:L('開啟筆記','View note'),run:()=>showCard(savedId)});
          return guard(async()=>{try{await refresh();}catch(e){S.stale=true;throw e;}});
        }
        if(S.stale&&!S.selected.size)pulse();
      }
    }
    async function go(id){if(id&&!committing){await finish();showCard(id)}}
    function track(next){
      mark=next;S.overview.lab_desk={sequence:mark.sequence,ids:mark.page?.ids||[]};sync();
    }
    async function write(action){
      if(!current()||busy||committing||!mark||action!=='clear'&&!full())return;
      committing=true;repaint();say(L('正在寫入本機資料庫…','Saving locally…'));
      try{
        const out=await post(action,{sequence:mark.sequence,english:S.lang==='en',page:action==='clear'?null:state});
        if(!current())return;
        if(out.mark)track(out.mark);
        if(out.conflict){
          say(L('另一個視窗剛更新書籤。已保留此頁，請先取回書籤核對。','The bookmark changed in another window. Your draft is here. Recall to check.'),true);
        }else if(out.stale){
          say(L('原卡已變更。保留了筆記，請重選來源核對。','A source changed. Your draft is here. Reselect the cards to review.'),true);
        }else if(action==='note'){
          stamp=normal();savedId=out.id;dirty=false;S.stale=true;noteAdded=true;Recovery.compare(state,'end');
          say(L('已存到左側「我的對照筆記」，內含兩張原卡連結。','Find this note and both source links in My comparisons on the left.'));
        }else{
          if(action!=='clear'){dirty=false;Recovery.compare(state,'end');}
          say(action==='clear'?L('書籤已移除。這一頁仍在。','Bookmark removed. This desk stays open.'):L('已留書籤。下次可接續，另按「存成筆記卡」才會新增卡片。','Bookmarked. Use Save as note to create a card.'));
        }
        keep();
      }catch(e){if(current())say(e.message,true)}
      finally{committing=false;if(current())repaint()}
    }
    function restoreMark(){if(mark?.page)loadPair(mark.page.ids,mark.page,'recall')}
    function switchLens(){
      if(!full())return;
      state.lens=selector.value;dlg.dataset.lens=state.lens;change();
      mount();
    }
    function mount(){
      board?.destroy();board=null;
      fill(boardSlot);
      if(!full()){
        fill(boardSlot,h('div',{class:'dk-message'},markIcon('pair',42),
          h('strong',{text:L('再選一張卡片','Choose another card')}),
          button('dk-add',L('選擇來源','Choose source'),()=>pick(pair[0]?1:0),L('挑選卡片','Choose a card'))));
        fill(info);return;
      }
      board=Evidence.create(boardSlot,pair,state,change,()=>pick(1));
      Evidence.facts(info,pair,state);
    }
    function rows(){
      const slots=[0,1].map(i=>{
        const c=pair[i],name=c?.title||L('選擇卡片','Select card');
        const choose=button('dk-choose',L('更換 ','Replace ')+code(i)+'  ·  '+name,()=>pick(i),h('b',{text:code(i)}),
          h('span',{},h('strong',{text:name,dir:'auto'}),
            h('small',{text:c?[typeCode(c),c.date,c.categories[0]].filter(Boolean).join('   ·   '):L('從卡片牆挑選','Choose from the wall')})),markIcon('change',13));
        choose.dataset.slot=code(i);
        const visit=button('dk-source',L('開啟原卡','Open source')+' '+code(i),()=>go(c?.id),markIcon('corner',15));
        visit.disabled=!c;
        return h('div',{class:'dk-slot'},choose,visit);
      });
      const swap=button('dk-swap',L('左右交換','Swap sides'),()=>{
        const rev=[...state.ids].reverse();
        loadPair(rev,{...state,ids:rev,revisions:[...state.revisions].reverse()},'swap');
      },markIcon('swap',19));
      swap.disabled=!full();fill(lines,slots[0],swap,slots[1]);
    }
    async function loadPair(ids,seed=null,mode='choose'){
      if(committing||!current())return;
      keep();
      const turn=++rev;request?.abort();request=new AbortController();
      busy=true;repaint();main.setAttribute('aria-busy','true');
      if(!board)fill(boardSlot,h('div',{class:'dk-loading',role:'status',text:L('正在展開卡片…','Opening cards…')}));
      try{
        const out=await post('read',{ids},request.signal);
        if(!current()||turn!==rev)return;
        track(out.mark);
        if(!ids.length&&out.mark.page){seed=out.mark.page;ids=seed.ids;mode='resume'}
        if(!ids.length&&near.length){loadPair(suggest([],near));return}
        pair=out.cards;
        const stash=drafts.get(pairKey(ids));
        const draft=stash?JSON.parse(stash.state):null;
        if(!seed||mode==='choose'&&draft||mode==='resume'&&stash?.dirty)seed=draft||seed;
        const returned=seed&&pairKey(seed.ids)===pairKey(ids);
        const edited=returned&&seed.revisions.some((k,i)=>pair[i]&&pair[i].revision!==k);
        const source=returned?seed:{};
        // A new theme brings its own instrument to a freshly opened pair.
        // Keep the notes and ink. An explicit bookmark always restores its lens.
        const freshLens=mode==='start'&&stash?.world!==S.style||mode==='choose'&&draft;
        const lens=(freshLens?selector.value:source.lens)||selector.value||S.style;
        state={ids,revisions:pair.map(c=>c?.revision||0),lens,
          position:source.position??500,vertical:source.vertical??477,difference:source.difference===true,channel:source.channel||'A',text:source.text||'',ink:source.ink||[]};
        if(mode==='swap'&&state.lens==='reload'&&!state.difference)state.position=1000-state.position;
        stamp=stash?.stamp||'';savedId=stash?.savedId||null;
        dirty=mode==='recover'||!!(draft&&seed===draft&&stash.dirty);
        // Reading another window's bookmark (or an older note) must never
        // consume our unsaved observation on that same ordered pair.
        backup=stash?.backup||null;
        if(stash?.dirty&&draft!==seed&&stash.state!==normal()&&
          (draft.text!==state.text||JSON.stringify(draft.ink)!==JSON.stringify(state.ink)||!backup))backup=stash.state;
        if(backup===normal())backup=null;
        dlg.dataset.lens=selector.value=state.lens;
        text.value=state.text;
        ink.set(state.ink);ink.el.hidden=!state.ink.length;inkBtn.setAttribute('aria-expanded',String(!ink.el.hidden));
        rows();mount();
        if(!full())say(ids.length===2?L('有一張原卡已不在庫中，請重新選卡。','A source is missing. Choose another card.'):L('請再挑選一張卡。','Please add another card.'),true);
        else if(edited)say(L('原卡有新版本，現在顯示最新內容。請核對先前的筆記。','Showing the latest revision. Review the earlier notes.'),true);
        else if(mode==='recover')say(L('已取回草稿，原卡沒有變更。','Local draft restored. No archive changes.'));
        else if(backup)say(L('保留了本視窗未存的觀察。按「回到草稿」可取回。','An earlier draft is still here. Choose Restore draft to use it.'));
        else if(mode==='recall'||mode==='resume'&&!dirty)say(L('從這個資料庫接續上次的對照。','Resumed your local bookmark.'));
        else if(mode==='reference')say(L('已重開筆記裡的兩張原卡。','Reopened the sources in this note.'));
        else if(returned&&state.text)say(L('已取回此頁的草稿。','Draft restored.'));
        else say();
        if(mode==='recover')text.focus({preventScroll:true});
        if(mode==='choose'&&canMove())boardSlot.animate([{opacity:.57,transform:'translateY(7px)'},{opacity:1,transform:'none'}],{duration:210,easing:'ease-out'});
      }catch(e){
        if(current()&&turn===rev){
          say(e.message,true);
          if(!state)fill(boardSlot,h('div',{class:'dk-message'},e.message,button('dk-add',L('重試','Retry'),()=>loadPair(ids,seed,mode),L('重試','Retry'))));
        }
      }finally{
        if(turn===rev&&current()){busy=false;main.removeAttribute('aria-busy');repaint()}
      }
    }
    function pick(index,trail=false){
      if(picking||busy||committing)return;
      let token=0,raf=0,extra=[];
      const task=new AbortController();
      const back=()=>{token++;cancelAnimationFrame(raf);task.abort();main.inert=false;picker.hidden=true;fill(picker);picking=null};
      const cancel=()=>{back();if(trail&&!full()){finish();return}lines.querySelector('[data-slot="'+code(index)+'"]')?.focus({preventScroll:true})};
      picking={stop:back,cancel};
      const item=pair[index],other=pair[1-index];
      const prompt=L('搜尋標題、分類、標籤或輸入 #序號','Title, category, tag or #number');
      const search=h('input',{type:'search',class:'dk-find',autocomplete:'off','aria-label':prompt,placeholder:prompt});
      const options=h('div',{class:'dk-options'});
      const counts=h('small',{role:'status'});
      const choose=c=>{
        const ids=pair.map(card=>card?.id);ids[index]=c.id;
        const picked=ids.filter(Boolean);back();
        if(picked.length===2&&c.id===item?.id)loadPair(picked,state);
        else loadPair(picked);
        selector.focus({preventScroll:true});
      };
      const key=v=>String(v||'').normalize('NFKC').toLowerCase().trim();
      // A virtual index already contains category and tag names. Do not
      // page in file metadata or issue an archive-wide query behind a drag.
      const wanted=new Map(),outside=new Set(trail?from?.exclude:[]);
      for(const t of other?.tags||[])wanted.set('t:'+key(t.name??t),'#'+(t.name??t));
      for(const c of other?.categories||[])wanted.set('c:'+key(c),L('分類 · ','Category · ')+c);
      const promptFilter=L('依另一張卡的標籤或分類找','Filter by the other card');
      const filter=h('select',{class:'dk-related','aria-label':promptFilter},
        h('option',{value:'',text:L('全部卡片','All records')}),
        h('option',{value:'*',text:L('同標籤或同分類','Shared tag or category')}),
        ...[...wanted].slice(0,50).map(([value,text])=>h('option',{value,text})));
      filter.value=trail&&wanted.size?'*':'';
      const label=h('label',{class:'dk-branch'},h('span',{dir:'auto',text:(other?code(1-index)+'  ·  ':'')+(other?.title||'')}),filter);
      label.hidden=!wanted.size;
      function list(){
        const query=key(search.value).trim(),page=/^#\d+$/.test(query)?Number(query.slice(1))-1:null;
        const local=++token,seen=new Set(),related=filter.value;
        const accepts=token=>related==='*'?wanted.has(token):token===related;
        const getEvidence=c=>{
          for(const t of c.tags||[]){const k='t:'+key(t.name??t);if(accepts(k))return wanted.get(k)}
          for(const title of c.categories||[]){const k='c:'+key(title);if(accepts(k))return wanted.get(k)}
        };
        cancelAnimationFrame(raf);fill(options);options.scrollTop=0;
        let cursor=0;
        function append(c,i=null){
          if(!c||seen.has(c.id)||other?.id===c.id||seen.size>=36)return;
          if(page!==null&&i!==page||related&&outside.has(c.id))return;
          const proof=related&&getEvidence(c);
          if(related&&!proof)return;
          if(page===null&&query&&![c.title,...(c.categories||[]),...(c.tags||[]).map(t=>t.name??t)].some(v=>key(v).includes(query)))return;
          seen.add(c.id);
          const n=button('dk-result',c.title,()=>choose(c),h('b',{text:c.cover?typeCode(c):i===null?'EA':'#'+(i+1)}),
            h('span',{},h('strong',{dir:'auto',text:c.title}),h('small',{dir:'auto',text:proof||[c.date,...(c.categories||[]),
              ...(c.tags||[]).slice(0,3).map(t=>'#'+(t.name??t))].filter(Boolean).join('  ·  ')})),
            markIcon(c.id===item?.id?'check':'next',15));
          n.dataset.id=c.id;if(proof)n.dataset.proof=proof;options.append(n);
        }
        if(page===null)for(const c of [...extra,...pair,...near])append(c);
        if(page!==null){append(S.cards[page],page);cursor=S.cards.length}
        const scan=()=>{
          if(local!==token||!picking)return;
          const start=performance.now();
          while(cursor<S.cards.length&&seen.size<36){
            append(S.cards[cursor],cursor);cursor++;
            if(cursor%100===0&&performance.now()-start>5)break;
          }
          if(cursor<S.cards.length&&seen.size<36){counts.textContent=L('搜尋中…','Searching…');raf=requestAnimationFrame(scan)}
          else counts.textContent=!seen.size?related?L('沒有其他相符的卡片。可改選「全部卡片」。','No further match. Try All records.'):L('找不到其他卡片。請換個關鍵字或調整卡片牆篩選。','No other cards. Try another query or adjust wall filters.'):
            (related&&outside.size?L('台上以外的卡牆結果','Beyond the stage'):L('目前卡片牆與快捷卡片','Wall and shortcuts'))+'   ·   '+seen.size+(cursor<S.cards.length?'+':'');
        };
        scan();
      }
      search.oninput=list;filter.onchange=list;
      search.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter'){e.preventDefault();options.firstElementChild?.click()}};
      fill(picker,h('div',{class:'dk-catalog'},h('header',{},h('h3',{text:trail?L('從卡牆找關聯','Explore outside the stage'):L('更換卡片 ','Replace card ')+code(index)}),
        button('dk-icon',L('取消','Cancel'),cancel,icon('close',17))),h('div',{class:'dk-searchbox'},label,search),counts,options));
      picker.hidden=false;main.inert=true;list();search.focus({preventScroll:true});
      if(Pins.count())Pins.records(null,task.signal).then(data=>{
        if(!task.signal.aborted&&picking&&search===document.activeElement){extra=data.cards;list()}
      }).catch(()=>{});
    }
    selector.onchange=switchLens;text.oninput=change;
    dlg.oncancel=e=>{e.preventDefault();picking?picking.cancel():finish()};
    dlg.onkeydown=e=>{
      e.stopPropagation();
      if(e.isComposing)return;
      if(e.key==='Escape'){e.preventDefault();picking?picking.cancel():finish()}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
        e.preventDefault();if(!book.disabled&&!picking)write('mark');
      }
    };
    dlg.addEventListener('click',e=>{if(e.target===dlg&&!committing)(picking?picking.cancel():finish())});
    dlg.addEventListener('close',()=>{if(here===dlg)finish()});
    window.addEventListener('pagehide',flush);
    document.body.append(dlg);dlg.showModal();close.focus({preventScroll:true});
    if(canMove()){
      const origin=from?.point||[innerWidth*.5,innerHeight*.5],rect=dlg.getBoundingClientRect();
      const x=Math.max(0,Math.min(rect.width,origin[0]-rect.left)),y=Math.max(0,Math.min(rect.height,origin[1]-rect.top));
      dlg.animate([{opacity:.45,transform:'scale(.899)',transformOrigin:x+'px '+y+'px'},{opacity:1,transform:'none',transformOrigin:x+'px '+y+'px'}],
        {duration:274/Number(Studio.prefs.speed),easing:'cubic-bezier(.16,.81,.23,1)'});
    }
    loadPair(use,from?.page,from?.recovery?'recover':from?.page?'reference':resume?'recall':'start').then(()=>{
      if(current()&&state&&from?.recovery)Recovery.compare(state,'read',from.recovery);
      if(current()&&from?.trail&&pair[0])pick(1,true);
    });
  }
  function reference(src,observation=''){
    if(!S.overview?.archive||src.length>48000)return null;
    let raw;
    try{raw=JSON.parse(src)}catch{return null}
    const ok=(a,fn)=>Array.isArray(a)&&a.length===2&&a.every(fn);
    if(!raw||!ok(raw.ids,k=>typeof k==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(k))||raw.ids[0]===raw.ids[1]||
      !ok(raw.revisions,k=>Number.isSafeInteger(k)&&k>0)||!ok(raw.labels,l=>typeof l==='string'&&l.length<=300)||
      !Evidence.keys.includes(raw.lens)||!['A','B'].includes(raw.channel)||
      !Number.isInteger(raw.position)||raw.position<0||raw.position>1000||!Evidence.validInk(raw.ink))return null;
    if(raw.vertical!==undefined&&(!Number.isInteger(raw.vertical)||raw.vertical<0||raw.vertical>1000))return null;
    if(raw.difference!==undefined&&typeof raw.difference!=='boolean')return null;
    raw.text=typeof observation==='string'&&observation.length<=4000?observation:'';
    const preview=Evidence.signature(()=>{});preview.set(raw.ink);preview.el.inert=true;
    preview.el.hidden=!raw.ink.length;
    const label=L('重開對照台','Reopen comparison');
    return h('section',{class:'dk-reference'},button('dk-reference-open',label,()=>open(raw.ids,{page:raw}),markIcon('pair'),label,markIcon('next',13)),
      ...raw.ids.map((id,i)=>button('dk-reference-item',raw.labels[i],()=>showCard(id),h('b',{text:code(i)}),words(raw.labels[i]))),preview.el);
  }
  return {open,launcher,sync,reference,active:()=>!!here,forget:key=>drafts.delete(key)};
})();
