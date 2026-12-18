/* Recovery is separate from save. No automatic opening, relinking, or overwriting. */
'use strict';
const Recovery = (() => {
  const endpoint='/api/drafts';
  const id=()=>crypto.randomUUID().replaceAll('-','');
  const label=()=>L('取回草稿','Recover drafts');
  const notesTitle=()=>L('我的對照筆記','My comparisons');
  let generation, editor, timer, count=0, lastError='', listID=0;
  const comparisons=new Map(), pending=new Set();
  function slot(kind,record) {
    return {key:record?.key||id(),sequence:record?.sequence||0,kind,
      archive:S.overview.archive.path,generation, sent:!!record, previous:'', text:'', closed:false};
  }
  function post(action,more={}) {
    return requestData(endpoint,{action,archive:S.overview.archive.path,...more});
  }
  function status(message='',bad=false) {
    const bar=$('ea-guard');
    if (bar) {bar.textContent=message; bar.classList.toggle('warn',bad);}
    if (bad && message!==lastError) toast(message,'error');
    lastError=bad?message:'';
  }
  function rail() {
    const place=h('div',{id:'ea-awaiting',hidden:!count});
    place.append(navButton(label(),count,false,()=>guard(review),true,'edit'));
    return place;
  }
  async function recount() {
    if (!S.overview?.archive) return;
    const ticket=++listID;
    try {
      const out=await post('list');
      if(ticket!==listID)return;
      count=out.items.length;
      $('ea-awaiting')?.replaceWith(rail());
    } catch (e) { if(ticket===listID && e.code!=='offline')status(e.message,true); }
  }
  function start(o) {
    if (generation===o.generation)return;
    generation=o.generation; count=0; ++listID;
    clearTimeout(timer); editor=null; comparisons.clear(); pending.clear();
    if(o.archive)recount();
  }
  function send(s,closing=false) {
    const packet=s.packet;
    if(!packet||s.generation!==generation||s.sending===packet)return;
    const body=JSON.stringify(packet);
    clearTimeout(s.retry);
    s.sending=packet;
    fetch(endpoint,{method:'POST',cache:'no-store',headers:{...archiveHeaders(s.generation),'Content-Type':'application/json'},
      body,keepalive:(closing||!s.attempts)&&new Blob([body]).size<52000,signal:AbortSignal.timeout(9000)})
      .then(async response=>{
        const result=await response.json();
        if(s.generation!==generation||packet!==s.packet)return;
        if(!response.ok || result.error) throw new ApiError(result.error||{code:'draft_unavailable',
          zh:'無法暫存草稿',en:'Cannot keep draft'});
        if(result.conflict) {
          if(s.closed) {pending.delete(s); recount(); return;}
          // Keep both versions when two windows recover the same draft.
          s.key=id(); s.sequence=0; s.sent=false;
          write(s,packet.data); return;
        }
        if(!result.ok)throw Error();
        pending.delete(s); s.packet=null;
        if(s===editor && !s.closed) status(L('草稿已暫存於本機','Draft kept locally'));
        if(!s.sent||s.closed)recount();
        s.sent=true;
      }).catch(e=>{
        if(s.generation!==generation||packet!==s.packet)return;
        if (!(e instanceof ApiError)) Connection.check();
        // Only local snapshots are safe to retry with the same sequence.
        // Also covers a single lost reply when health never went offline.
        if ((!(e instanceof ApiError)||e.code==='database_busy') && !S.offline && s.attempts<3) {
          s.retry=setTimeout(()=>{if(s.packet===packet&&!S.offline)send(s);},800*2**s.attempts++);
        }
        if(s.closed)status(L('上次草稿尚未移除，連線恢復後會再試。','Draft removal pending. It will retry on reconnect.'),true);
        else status(e instanceof ApiError?e.message:L('尚未暫存，請保留視窗。','Draft pending. Keep this window open.'),true);
      }).finally(()=>{if(s.sending===packet)s.sending=null;});
  }
  function write(s,data,closing=false) {
    s.attempts=0;
    s.packet={action:data?'save':'discard',key:s.key,sequence:++s.sequence,archive:s.archive,kind:s.kind,data};
    pending.add(s); send(s,closing);
  }
  function discard(s) {
    if(!s || s.closed)return;
    s.closed=true;
    if(s.sent||s.packet)write(s,null,true);
  }
  function end() {
    clearTimeout(timer);
    discard(editor); editor=null;
    status();
  }
  function capture(closing=false) {
    clearTimeout(timer);
    if (!S.draft || S.route!=='editor' || generation!==S.overview?.generation)return;
    if (draftKey()===S.draftInitial) {
      if(editor?.previous)end();
      return;
    }
    const d=S.draft;
    if(!editor)editor=slot('editor');
    const data={id:d.id,revision:d.revision,note:!!d.note,title:d.title,summary:d.summary,notes:d.notes,
      content_date:d.content_date||'',pendingTag:d.pendingTag||'',pendingGroup:d.pendingGroup||'',
      pendingCategory:d.pendingCategory||'',categories:[...d.categories],
      tags:d.tags.map(t=>({name:t.name,group:t.group||''})), files:d.attachments.map(a=>a.name||'')};
    const current=JSON.stringify(data);
    if (editor.previous===current){if(closing&&editor.packet)send(editor,true);return;}
    editor.previous=current;
    if (!closing)status(L('正在暫存草稿…','Keeping draft…'));
    write(editor,data,closing);
  }
  function changed() {
    if(S.route!=='editor' || !S.draft)return;
    clearTimeout(timer);timer=setTimeout(()=>capture(),350);
  }
  function compare(page,mode,record) {
    const pair=JSON.stringify(page.ids);
    let s=comparisons.get(pair);
    if(mode==='end') {discard(s); comparisons.delete(pair);return;}
    if(record) {
      s=slot('desk',record); comparisons.set(pair,s);
      s.previous=JSON.stringify(record.data);return;
    }
    if(!page.ids[1] || page.revisions.some(n=>!n))return;
    if(!page.text.trim() && !page.ink.length) {
      if(s)compare(page,'end');
      return;
    }
    if(!s)comparisons.set(pair,s=slot('desk'));
    const current=JSON.stringify(page);
    if(s.previous===current)return;
    s.previous=current; write(s,JSON.parse(current));
  }
  async function ensureWall(){
    if(S.route!=='wall')await go('wall');
    return S.route==='wall' && !S.draft && !S.offline;
  }
  function date(iso){
    return new Date(iso).toLocaleString(S.lang==='en'?'en-US':'zh-TW',{dateStyle:'short',timeStyle:'medium'});
  }
  async function review(){
    if(S.route==='editor'){toast(L('請先儲存或離開目前的編輯。','Save or close the current editor first.'));return;}
    const saved=generation;
    const {items}=await post('list');
    if(generation!==saved)return;
    if(!items.length){recount();toast(L('沒有待取回的草稿。','No drafts waiting.'));return;}
    const list=h('div',{class:'ea-records'});
    const answer=dialog(label(),[h('p',{class:'hint',text:L('只保留最近 30 天的本機草稿，最多 20 份。取回後仍要按儲存。','Local drafts last 30 days, up to 20 at a time. Review and save after recovery.')}),list],
      [{label:L('關閉','Close')}],{wide:true});
    items.forEach(entry=>{
      const name=entry.kind==='desk'?L('對照台','Compare'):L('卡片','Card');
      list.append(h('div',{class:'ea-record'},
        h('button',{type:'button',class:'ea-entry',onclick:()=>guard(async()=>{
          const {item}=await post('get',{key:entry.key});
          if(generation!==saved)return;
          if(!item){closeLayer();recount();toast(L('這份草稿已移除。','This draft is no longer available.'));return;}
          await inspect(item,saved);
        })},h('small',{text:name+'  ·  '+date(entry.updated*1000)}),h('strong',{text:entry.label||L('未命名','Untitled')})),
        h('button',{type:'button',class:'btn',text:L('捨棄','Discard'),onclick:()=>guard(async()=>{
          const yes=await confirmBox(L('捨棄這份草稿？','Discard this draft?'),entry.label||name,L('捨棄','Discard'),true);
          if(generation!==saved)return;
          if(yes){
            const out=await post('discard',{key:entry.key,sequence:entry.sequence+1});
            if(saved!==generation)return;
            if(!out.conflict && entry.kind==='desk'){
              for(const [pair,s] of comparisons)if(s.key===entry.key && s.sequence===entry.sequence){
                clearTimeout(s.retry);s.packet=null;pending.delete(s);
                comparisons.delete(pair);Desk.forget(pair);
              }
            }
            if(out.conflict)toast(L('另一個視窗已修改草稿，請重新確認。','Another window updated this draft. Review it again.'));
            recount();
          }else await review();
        })})));
    });
    return answer;
  }
  async function inspect(item,saved){
    const d=item.data, desk=item.kind==='desk';
    let card=null,stale=false;
    if(!desk && d.id){
      try {card=(await api('/api/card?id='+encodeURIComponent(d.id))).card;}
      catch(e){if(e.code!=='not_found')throw e;}
      stale=!card||card.revision!==d.revision;
    }
    if(saved!==generation)return;
    const files=!desk && JSON.stringify(d.files)!==JSON.stringify((card?.attachments||[]).map(a=>a.name));
    const lines=desk?[d.text]:[d.title,d.summary,d.notes];
    const preview=h('textarea',{class:'input ea-draft-text',readonly:true,rows:6,'aria-label':label()});
    preview.value=lines.filter(Boolean).join('\n\n');
    const body=h('div',{},preview,
      desk&&d.ink.length?h('p',{class:'hint',text:L('含手繪筆跡','Includes ink strokes')}):null,
      stale?h('p',{class:'warn',text:L('原卡已變更或不存在。取回將開成一張新筆記，保留目前的原卡。','Source changed or missing. Recovery opens as a new note, leaving the original intact.')}):null,
      files||stale&&d.files.length?h('p',{class:'hint',text:L('附件異動只記錄檔名。取回後請確認連結。','File changes keep names only. Check links after recovery.')+' '+d.files.join(' · ')}):null);
    const yes=await dialog(label(),body,[{label:L('返回','Back'),value:'back'},
      {label:stale?L('取回為新筆記','Recover as new note'):L('取回編輯','Continue editing'),primary:true,value:'yes'}],{wide:true});
    if(saved!==generation)return;
    if(yes==='back')return review();
    if(yes!=='yes'||!await ensureWall()||saved!==generation)return;
    if(desk){ Desk.open(d.ids,{page:d,recovery:item});return; }
    await openEditor(stale?null:card,{note:stale||d.note,recovery:item});
  }
  function restore(item) {
    const d=item.data;
    for(const k of ['title','summary','notes','content_date','tags','categories','pendingTag','pendingGroup','pendingCategory']) S.draft[k]=d[k];
    editor=slot('editor',item); S.draftInitial='';
    capture();
  }
  async function notes(){
    if(!await ensureWall())return;
    const saved=generation, list=h('div',{class:'ea-records'}), more=h('button',{class:'btn',type:'button',hidden:true,text:L('再看 50 份','Show 50 more')});
    const search=h('input',{class:'input',type:'search',placeholder:L('搜尋標題或觀察文字','Search titles or observations'),'aria-label':notesTitle()});
    const hint=h('p',{class:'hint',text:L('這裡列出用「存成筆記卡」建立的對照。Ctrl+S 只更新對照台書籤。','Saved notes appear here. Ctrl+S updates the Compare bookmark.')});
    let seq=0,offset=0,typing;
    async function load(reset){
      const token=++seq;
      if(reset){offset=0; more.hidden=true; fill(list);}
      more.disabled=true;
      const out=await api('/api/comparisons?q='+encodeURIComponent(search.value)+'&offset='+offset);
      if(saved!==generation||seq!==token||!list.isConnected)return;
      if(!offset&&!out.items.length)list.append(h('p',{class:'hint',text:search.value?L('沒有符合的筆記。','No matching notes.'):L('還沒有對照筆記卡。','No comparisons saved yet.')}));
      for(const c of out.items) list.append(h('button',{class:'ea-entry',type:'button',onclick:()=>{closeLayer();showCard(c.id);}},
        h('small',{text:date(c.updated)}),h('strong',{text:c.title}),h('span',{text:c.summary})));
      offset+=out.items.length;more.hidden=!out.more;more.disabled=false;
    }
    search.oninput=()=>{++seq;clearTimeout(typing);typing=setTimeout(()=>guard(()=>load(true)),160);};
    more.onclick=()=>guard(()=>load(false));
    dialog(notesTitle(),[search,hint,list,more],[{label:L('關閉','Close')}],{wide:true});
    await load(true);
  }
  function reconnect(){
    for(const s of pending)send(s);
    recount();
  }
  window.addEventListener('ea-reconnected',reconnect);
  document.addEventListener('input',changed);
  document.addEventListener('change',changed);
  document.addEventListener('click',changed);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)capture(true);});
  window.addEventListener('pagehide',()=>capture(true));
  window.addEventListener('beforeunload',()=>capture(true));
  return {start,rail,restore,end,changed,compare,notes,notesTitle,
    hint:()=>h('small',{id:'ea-guard',class:'hint',role:'status',text:editor?.sent?L('草稿已暫存於本機','Draft kept locally'):''})};
})();
