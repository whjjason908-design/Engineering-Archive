/* Motion Lab 16. The wall and the attachment picker use the same evidence
   from this search. No path lookup or document read happens on hover. */
'use strict';
const SearchSources = (() => {
  let active=null, enterTimer=0;
  const formatLabel=()=>L('格式','Format');
  const fieldName=field=>field==='format'?formatLabel():field==='notes'?L('個人備註','Notes'):FIELD_LABELS()[field];
  const label=tier=>tier===3?L('同卡相關','Across files'):L('完全符合','Full match');
  const plain=s=>s.replace(/^["'「『“‘]|["'」』”’]$/g,'');
  function word(term) {
    const exact=termsOf(S.query).find(t=>foldHighlight(t)===foldHighlight(term));
    return plain(exact||term);
  }
  const available=()=>S.route==='wall'&&!S.offline&&!Space.active()&&!$('wall-scroll')?.inert;
  const bestSource=(proof,hit)=>proof.best.includes(hit.att);
  const cap=text=>h('span',{class:'src-chip',text});
  function originLabel(item,files) {
    if(!item || !files.some(a=>a.id!==item.id&&a.name.toLowerCase()===item.name.toLowerCase()))return '';
    const parts=p=>p.path.split(/[\\/]/).slice(0,-1);
    let n=2;
    const end=a=>parts(a).slice(-n).join(' / ');
    while(n<parts(item).length && files.some(a=>a.path!==item.path&&end(a)===end(item)))n++;
    return end(item);
  }
  function position(hit) {
    const raw=hit.field==='content'&&hit.loc ? locText(hit.loc):'';
    const where=/undefined|NaN|null/.test(raw)?'':raw;
    return (hit.copy_sha?L('保存副本 · ','Saved copy · '):'')+(where||fieldName(hit.field));
  }
  function lead(card) {
    const {proof,attachments}=card;
    const sources=proof.terms.flatMap(t=>t.hits.filter(h=>!h.att||!proof.best.length||bestSource(proof,h)));
    const content=sources.filter(h=>h.field==='content');
    const actual=content.find(h=>bestSource(proof,h))||content[0];
    const strong=field=>sources.find(h=>h.field===field&&bestSource(proof,h))||sources.find(h=>h.field===field);
    const main=actual||strong('filename')||strong('title')||strong('tag')||strong('category')||
      strong('summary')||strong('notes')||strong('folder')||strong('format');
    const file=attachments.find(a=>a.id===main.att);
    const formats=[...new Set(sources.filter(h=>h.field==='format').map(h=>h.text))];
    let caption=position(main), text=main.text;
    if(proof.tier===3) {
      const keys=new Set(sources.map(h=>h.att));
      const types=[...new Set(attachments.filter(a=>keys.has(a.id)).map(a=>a.ext||'FILE'))];
      caption=types.length>1?types.join(' + '):L('不同附件','Different files');
    } else if(main.field==='format') {
      caption=formats.join(' / ');text=file?.name||text;
    } else if(!actual) {
      const fields=[...new Set(sources.filter(h=>!h.att).map(h=>fieldName(h.field)))];
      const details=main.att?[caption]:fields;
      caption=[...details,...formats].join(' · ');
    }
    return {caption,text};
  }
  function hide(focus=false) {
    clearTimeout(enterTimer);active?.dismiss(focus);
  }
  function summary(card) {
    const proof=card.proof;
    const leadHit=lead(card), related=proof.tier===3;
    const inspect=label(proof.tier)+L('，查看搜尋來源',' · See sources');
    const anchor=h('button',{class:'src-trigger',type:'button',draggable:'false',
      'data-related':related?'yes':'no','aria-haspopup':'dialog','aria-label':inspect,
      'aria-expanded':'false'},label(proof.tier),h('span',{'aria-hidden':'true',text:'›'}));
    anchor.addEventListener('pointerenter',e=>{
      clearTimeout(enterTimer);
      if(active?.anchor===anchor){active.stay();return;}
      if(e.pointerType!=='mouse'||e.buttons||S.dragCards||active?.pinned)return;
      enterTimer=setTimeout(()=>{
        if(anchor.matches(':hover')&&anchor.isConnected&&!active?.pinned&&
            !S.dragCards&&(!$('layer').children.length||active)) open(anchor,card,false);
      },265);
    });
    anchor.addEventListener('pointerleave',()=>{
      clearTimeout(enterTimer);
      if(active?.anchor===anchor)active.leave();
    });
    anchor.addEventListener('click',e=>{
      e.stopPropagation();clearTimeout(enterTimer);
      if(active?.anchor===anchor) {
        if(active.pinned)hide(true);
        else active.pin();
      }else open(anchor,card,true);
    });
    anchor.addEventListener('dragstart',e=>{e.preventDefault();e.stopPropagation();});
    const head=h('div',{class:'match-head'},anchor,
      h('span',{class:'match-where',text:leadHit.caption,title:leadHit.caption}));
    return h('div',{class:'card-summary card-match src-summary'},head,
      marked(leadHit.text,'src-summary-text',proof.terms.map(t=>plain(t.word))));
  }

  function detail(hit,term,file,origin) {
    const path=file?.path;
    const where=hit.field==='format'?formatLabel()+' · '+hit.text:position(hit);
    const quote=['filename','format'].includes(hit.field)?null:
      marked(hit.text,'src-quote',[plain(term)]);
    return h('div',{class:'src-entry','data-field':hit.field,'data-file':file?.id},
      h('div',{class:'src-place'},h('span',{text:where}),
        file?h('strong',{title:path},marked(file.name,'',[plain(term)])):null),
      origin?h('span',{class:'src-folder',text:origin,title:path}):null,
      quote);
  }
  function section(card,step,files) {
    const ordered=[...step.hits];
    const score=h=>h.att?(bestSource(card.proof,h)?0:1):2;
    ordered.sort((a,b)=>score(a)-score(b));
    return h('section',{class:'src-term'},
      h('h4',{class:'src-word',text:word(step.word)}),
      h('div',{class:'src-hits'},ordered.map(hit=>{
        const f=files.get(hit.att);
        return detail(hit,step.word,f,originLabel(f,card.attachments));
      })));
  }
  function open(anchor,card,pinned) {
    if(!available()||!anchor.isConnected)return;
    const el=anchor.closest('article'), id=card.id;
    if(!el||S.cards[el.archiveIndex]?.id!==id)return;
    hide();TakeFiles.hide();closeLayer();
    const {proof}=card, related=proof.tier===3;
    const layer=$('layer'),stop=new AbortController(),{signal}=stop;
    const title=L('搜尋來源','Search sources'), files=new Map(card.attachments.map(a=>[a.id,a]));
    const explanation=related?L('關鍵字分布在不同附件。','Your terms occur in different files.'):
      !proof.best.length?L('來自卡片資訊。','Found in the card fields.'):
      proof.tier===0?L('同一份附件符合全部條件。','One file matches every term.'):
      L('一份附件搭配卡片資訊即可符合。','One file and this card’s fields match all terms.');
    const close=h('button',{type:'button',class:'src-close','aria-label':L('關閉','Close'),onclick:()=>dismiss(true)},icon('close',16));
    const body=h('div',{class:'src-body',tabindex:'0'},proof.terms.map(step=>section(card,step,files)));
    const trigger=el.querySelector('.tf-trigger');
    const choose=trigger?h('button',{class:'btn src-choose',type:'button',onclick:()=>{
      dismiss();if(trigger.isConnected) trigger.click();
    }},icon('tfPaperclip',14),L('挑選附件','Choose files')):null;
    const root=h('div',{class:'src-panel',id:'search-sources',role:'dialog',tabindex:'-1',
      'aria-label':title+' · '+card.title,'data-related':related?'yes':'no'},
      h('header',{class:'src-head'},h('div',{class:'src-title'},
        h('strong',{text:title}),cap(label(proof.tier))),close),
      h('div',{class:'src-caption',text:card.title,title:card.title}),body,
      h('footer',{class:'src-foot'},h('span',{text:explanation}),choose));
    let leaveTimer;
    const observer=new MutationObserver(()=>{
      if(!anchor.isConnected||!root.isConnected||!available()||S.cards[el.archiveIndex]?.id!==id)dismiss();
    });
    function dismiss(focus=false) {
      if(signal.aborted)return;
      stop.abort();clearTimeout(leaveTimer);observer.disconnect();
      anchor.setAttribute('aria-expanded','false');anchor.removeAttribute('aria-controls');
      root.remove();
      if(active===panel)active=null;
      if(focus&&anchor.isConnected)anchor.focus({preventScroll:true});
    }
    function place() {
      const b=anchor.getBoundingClientRect(),r=root.getBoundingClientRect();
      const clamp=(v,max)=>Math.max(8,Math.min(v,max-8));
      let x=b.left,y=b.bottom+6;
      if(b.bottom+r.height+14>innerHeight) {
        if(b.right+r.width+14<=innerWidth){x=b.right+5;y=b.top-10;}
        else if(b.left>=r.width+14){x=b.left-r.width-5;y=b.top-10;}
        else if(b.top>innerHeight/2)y=b.top-r.height-6;
      }
      root.style.left=clamp(x,innerWidth-r.width)+'px';
      root.style.top=clamp(y,innerHeight-r.height)+'px';
    }
    const stay=()=>clearTimeout(leaveTimer);
    const pin=()=>{stay();panel.pinned=true;body.focus({preventScroll:true});};
    const leave=()=>{
      stay();if(!panel.pinned)leaveTimer=setTimeout(()=>{
        if(!panel.pinned&&!root.matches(':hover')&&!anchor.matches(':hover'))dismiss();
      },320);
    };
    const panel=active={anchor,pinned,stay,pin,leave,dismiss};
    anchor.setAttribute('aria-expanded','true');anchor.setAttribute('aria-controls',root.id);
    layer.append(root);place();
    if(pinned) pin();
    observer.observe(layer,{childList:true});observer.observe($('grid'),{childList:true});
    root.addEventListener('pointerenter',stay);
    root.addEventListener('pointerleave',leave);
    root.addEventListener('pointerdown',()=>{stay();panel.pinned=true;});
    const outside=e=>{
      if(!root.contains(e.target)&&!anchor.contains(e.target))dismiss();
    };
    document.addEventListener('pointerdown',outside,{signal,capture:true});
    document.addEventListener('focusin',outside,{signal,capture:true});
    document.addEventListener('input',outside,{signal,capture:true});
    document.addEventListener('keydown',e=>{
      if(e.isComposing||e.keyCode===229)return;
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss(root.contains(e.target));}
      else if(!panel.pinned&&!root.contains(e.target)&&e.key!=='Enter')dismiss();
    },{capture:true,signal});
    $('wall-scroll').addEventListener('scroll',()=>dismiss(),{signal,passive:true});
    window.addEventListener('resize',()=>dismiss(),{signal});
  }

  // The service has already resolved the user's words. Derive the picker
  // from actual attachment IDs, never by parsing a name or guessing a tag.
  function picks(cards) {
    const formats=new Set(), matching=new Set(), recommended=new Set(), visible=new Set(), notes=new Map();
    for(const c of cards) {
      if(!c?.proof)continue;
      const proof=c.proof;
      for(const step of proof.terms) {
        for(const hit of step.hits) {
          if(!hit.att)continue;
          const id=hit.att;
          if(!notes.has(id))notes.set(id,[]);
          if(hit.field==='format'){
            formats.add(word(step.word));matching.add(id);
            if(!proof.best.length||proof.best.includes(id))visible.add(id);
          }
          else if(hit.field==='content'||hit.field==='filename')
            notes.get(id).push({word:word(step.word),hit});
        }
      }
      for(const id of proof.best)recommended.add(id);
    }
    const kinds=S.filters.kinds.filter(k=>!['folder','note','collection'].includes(k));
    const accepts=f=>formats.size?visible.has(f.id):kinds.includes(f.kind);
    const narrow=formats.size>0||kinds.length>0;
    return {narrow,accepts,description:formats.size?[...formats].join(' · '):kinds.map(kindLabel).join(' · '),
      precheck:f=>accepts(f)&&(!formats.size||recommended.has(f.id)),
      rank:f=>recommended.has(f.id)?0:notes.get(f.id)?.length?1:2,
      hint:f=>{
        const info=notes.get(f.id)||[];
        const item=info.find(i=>i.hit.field==='content')||info[0];
        if(item)return [...new Set(info.filter(i=>position(i.hit)===position(item.hit)).map(i=>i.word))].join(' · ')+'　'+position(item.hit);
        if(matching.has(f.id)&&!recommended.has(f.id))
          return L('格式符合，其他條件在別份附件','Format only · other terms in another file');
        return '';
      }};
  }
  return {summary,hide,picks,word,position,originLabel,label};
})();
