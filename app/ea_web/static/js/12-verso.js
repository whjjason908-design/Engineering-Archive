/* 一張卡片的旅行 · on the reverse of the current record. No stored
   history or file contents. Discard unused journeys in this window. */
'use strict';
const Verso=(()=>{
  const routes=new Map(),maxRoutes=16;
  let archive;
  function visit(id,...places){
    const scope=S.overview?.archive?.path;
    if(archive!==scope){routes.clear();archive=scope}
    const journey=routes.get(id)||{list:[],pressed:0};
    for(const k of places)if(k&&!journey.list.includes(k))journey.list.push(k);
    routes.delete(id);routes.set(id,journey);
    if(routes.size>maxRoutes)routes.delete(routes.keys().next().value);
    return journey;
  }
  // Small individual hand-cut seals. Keep stroke widths, titles and dates
  // independent of the WebGL quality level.
  const seals={
    paper:   ['#a83f2a',-9,'M10 9 50 7 52 50 9 52ZM14 13 46 11 48 46 13 48Z',
      'M17 20Q24 17 30 22Q36 17 43 20V39Q36 36 30 41Q24 36 17 39ZM30 22V40M34 21v9l2-2 2 2v-10M21 25h5m-5 5h5'],
    standard:['#925023',4,'M5 15H22L26 11H55V49H5ZM9 19H51V45H9Z',
      'M15 29h30l-3 11H17ZM18 29v-7h9l2 3h12v4M25 34h10'],
    phantom: ['#b82336',-12,'M30 3 35 11 46 7 46 17 56 19 50 29 58 37 47 40 47 51 36 48 30 57 24 49 13 53 13 42 3 40 9 30 4 22 14 19 14 9 24 12Z',
      'M15 28 31 16 28 24 43 21 20 44 26 31ZM35 34l6 4m-8 0 3 5'],
    slash:   ['#a7411f',7,'M17 10H57L43 50H3ZM20 14H52L40 46H8Z',
      'M15 41 29 20H37L23 41ZM30 41 44 20M18 27h5m14 7h5'],
    viridian:['#06714e',3,'M30 2 57 30 30 58 3 30ZM30 8 51 30 30 52 9 30Z',
      'M29 15 40 30 29 45 20 30ZM30 24l5 6-5 7-5-7ZM13 30h7m20 0h7'],
    neko:    ['#9c3466',-7,'M30 5a25 25 0 1 0 .1 0M30 9a21 21 0 1 0 .1 0M10 12l-5-2 2-5 5 2Z',
      'M17 27 18 15 26 21h8l8-6 1 12Q47 44 30 44T17 27ZM22 28l2 3 2-3m8 0 2 3 2-3M26 35q2 3 4 0 2 3 4 0'],
    revival: ['#336370',-4,'M10 10H50Q55 10 55 15V45Q55 50 50 50H10Q5 50 5 45V15Q5 10 10 10ZM11 15H49V45H11Z',
      'M15 24h23v15H15ZM21 19l5 5 5-5M42 26h3m-3 5h3m-3 5h3M20 32l3-3 4 5 6-5'],
    cyberpunk:['#78540c',9,'M19 5H41L55 19V41L41 55H19L5 41V19ZM20 10H40L50 20V40L40 50H20L10 40V20Z',
      'M22 17H38L45 30 38 43H22L15 30ZM26 23H34L38 30 34 37H26L22 30ZM26 23 38 17M38 30 38 43M26 37 15 30'],
    reload:  ['#096280',-3,'M30 4a26 26 0 1 0 .1 0M14 17Q30 -1 46 17M14 43Q30 61 46 43',
      'M9 32Q16 26 23 32T37 32T51 32M14 37Q19 33 24 37T36 37T46 37M30 13Q19 27 30 28Q41 27 30 13Z'],
    dragon:  ['#5c4894',7,'M44 10A24 24 0 1 0 51 18M43 6l3 5 7 2-6 3-1 6-4-5h-6l4-5Z',
      'M15 29Q10 24 17 14Q18 20 24 22L29 19 32 22 36 21Q36 24 42 24Q53 44 30 45Q9 45 15 29ZM18 30h8v4q-4 6-8 0ZM33 30h8v4q-4 6-8 0ZM26 39q2 2 4 0 2 2 4 0M21 26h1m14 0h1']
  };
  function stamp(k,i){
    const [dye,angle,rim,shape]=seals[k]||seals.standard;
    const g=document.createElementNS('http://www.w3.org/2000/svg','svg');
    g.setAttribute('viewBox','0 0 60 60');g.setAttribute('aria-hidden','true');
    for(const [path,width] of [[rim,1.65],[shape,2.2]]){
      const mark=document.createElementNS(g.namespaceURI,'path');
      mark.setAttribute('d',path);mark.setAttribute('stroke-width',width);g.append(mark);
    }
    g.style.transform='rotate('+angle+'deg)';
    const name=Studio.definition(k)[1];
    const seal=h('li',{'data-visit':k,title:(i+1)+'  ·  '+name},g,h('span',{text:name}));
    seal.style.setProperty('--dye',dye);
    return seal;
  }
  const tip=()=>L('翻面看摘要和旅程','Turn over for the summary and journey')+'  ·  Z';
  function trigger(flip){
    const btn=h('button',{class:'lab-flip',type:'button',title:tip(),'aria-label':tip(),'aria-keyshortcuts':'Z',
      onclick:flip},Studio.mark('turn',17),h('span',{text:L('翻面','Flip')}));
    return btn;
  }
  function print(s,close,read){
    const d=s.landings[s.choice],data=d.data||{},trip=visit(d.id,s.style);
    const stamps=trip.list.map(stamp);
    const head=h('header',{},h('div',{},h('b',{text:'EA'}),h('span',{text:'LIVING ARCHIVE'})),
      h('span',{class:'lab-proof-number',text:d.remote?'◆ '+String(s.choice+1).padStart(2,'0'):'№ '+String(d.ix+1).padStart(4,'0')}));
    const meta=cardDate(data);
    const tags=(data.tags||[]).slice(0,4).map(tag=>'#'+(typeof tag==='string'?tag:tag.name));
    const topics=(data.categories||[]).slice(0,2);
    const summary=data.summary||d.summary||(data.notes?mdPlain(data.notes.slice(0,520)):'');
    const fields=[meta?.text,...topics].filter(Boolean).join('   /   ');
    const source=d.photo||d.node?.querySelector('img.cover-img,img.dense-thumb');
    const portrait=h('div',{class:'lab-imprint'});
    if(source?.naturalWidth){
      const cut=h('canvas',{width:220,height:180,'aria-hidden':'true'});
      const fit=data.cover?.mode==='pptx'?Math.min:Math.max;
      const ratio=fit(220/source.naturalWidth,180/source.naturalHeight);
      const w=source.naturalWidth*ratio,hg=source.naturalHeight*ratio;
      cut.getContext('2d').drawImage(source,(220-w)/2,(180-hg)/2,w,hg);
      portrait.append(cut);
    }else portrait.append(Ink.glyph(s.style));
    const content=h('div',{class:'lab-proof-record'},portrait,
      h('small',{dir:'auto',text:fields||d.topic||L('檔案卡','Archive record')}),
      h('h3',{dir:'auto',text:d.title,title:d.title}),
      h('p',{dir:'auto',text:summary.slice(0,400),title:summary.slice(0,400)}),
      h('div',{class:'lab-proof-tags',dir:'auto',text:tags.join('　')}));
    const title=h('div',{class:'lab-route-title'},h('b',{text:L('本次旅程','This journey')}),
      h('i'),h('span',{text:String(stamps.length).padStart(2,'0')+'  /  '+String(Studio.itinerary().length).padStart(2,'0')}));
    const trail=h('ol',{'aria-label':L('這張卡片經過的主題','Themes visited by this card')},...stamps);
    const back=h('button',{type:'button',onclick:close,title:'Z · Esc'},Studio.mark('turn',16),L('翻回正面','Return'));
    const open=h('button',{type:'button',onclick:read},L('打開卡片','Open card'),Studio.mark('next',15));
    const sheet=h('article',{class:'lab-proof',tabindex:'-1','aria-label':tip()},
      head,content,title,trail,h('footer',{},back,open));
    sheet.style.setProperty('--seal',(seals[s.style]||seals.standard)[0]);
    sheet.style.setProperty('--press-h',Math.min(s.height-22,554)+'px');
    sheet.dataset.size=s.height<315?'micro':s.height<432?'slim':s.height<550?'short':'full';
    if(s.width<323)sheet.dataset.tiny='yes';
    if(stamps.length>5)sheet.dataset.double='yes';
    if(trip.list.length===Studio.itinerary().length)sheet.dataset.complete='yes';
    const fresh=trip.pressed<trip.list.length;
    let ready=false;
    return {sheet,back,trip,
      paint(r){
        if(!fresh||ready)return;
        const step=Math.min(1,Math.max(0,(r-.024)/.19));
        const k=1-Math.pow(1-step,3);
        const hit=Math.sin(Math.min(1,Math.max(0,(r-.116)/.168))*Math.PI);
        const ink=stamps.at(-1).style;
        ink.opacity=String(Math.min(1,step*2.5));
        ink.transform='scale('+(1+.68*(1-k)-.074*hit)+') rotate('+((1-k)*-26)+'deg)';
        sheet.style.translate='0 '+(hit*2.2)+'px';
        if(r>=.298){ready=true;trip.pressed=trip.list.length;sheet.style.removeProperty('translate');ink.removeProperty('transform')}
      }};
  }
  return {visit,print,trigger,stamp};
})();
