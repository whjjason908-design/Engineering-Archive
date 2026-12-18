/* Small gestures for the real EA surface. All effects have a finite lifetime.
   No cloned form controls, synthetic card data or per-card event listeners. */
'use strict';
const Gestures = (() => {
  const ns='http://www.w3.org/2000/svg';
  const settle='cubic-bezier(.17,.73,.23,1)';
  const glide='cubic-bezier(.21,.56,.35,1)';
  const still={opacity:1,transform:'none'};
  // d is travel in CSS pixels. These are also the 2D vocabularies for menus,
  // chips and inspector panels. Masks keep the text sharp as it is revealed.
  const voices={
    standard:{
      beat:168,ease:settle,origin:'0 50%',
      in:d=>[{transform:'translateY('+(-d*.5)+'px)',opacity:.2},
        {transform:'translateY(1px)',opacity:1,offset:.78},still],
      out:d=>[still,{transform:'translateX('+d+'px)',opacity:0}],
      art:['M1 13V1H25L28 2H53','M5 99H99V87'],
      seal:'M2 6H9L11 8H22V20H2ZM4 4H10L12 6H19'
    },
    slash:{
      beat:175,ease:'cubic-bezier(.1,.78,.25,1)',origin:'0 100%',
      in:d=>[{transform:'translateX('+d+'px) skewX(-7deg)',opacity:.35,clipPath:'polygon(65% 0,115% 0,99% 100%,47% 100%)'},
        {...still,clipPath:'polygon(0 0,115% 0,100% 100%,-20% 100%)'}],
      out:d=>[still,{opacity:0,transform:'translateX('+(-d*1.2)+'px) skewX(9deg)'}],
      art:['M2 45L17 1H90','M98 64L86 99H18','M6 41L16 11M95 62L87 87'],
      seal:'M2 20L12 4M8 20L18 4M14 20L22 7'
    },
    phantom:{
      beat:191,ease:'cubic-bezier(.21,.75,.34,1)',origin:'78% 30%',
      in:d=>[{transform:'translate('+d*.55+'px,'+(-d*.34)+'px) rotate(1.9deg) scale(.92)',opacity:.1},
        {transform:'rotate(-.46deg) scale(1.014)',offset:.59,opacity:1},still],
      out:d=>[still,{transform:'scale(1.025) rotate(-.8deg)',offset:.26},
        {opacity:0,transform:'translate('+d+'px,'+d*.53+'px) rotate(2deg) scale(.92)'}],
      art:['M2 27L8 15L4 16L13 1M1 37L13 19M15 1L34 1','M98 73L92 85L96 84L87 99M99 63L87 81M85 94L66 98'],
      seal:'M3 4L10 7L15 2L16 8L23 9L18 14L21 21L14 18L9 23L8 16L1 14L6 10Z'
    },
    reload:{
      beat:270,ease:glide,origin:'50% 90%',
      in:d=>[{transform:'translate('+(d*.21)+'px,'+d+'px)',opacity:.08},
        {transform:'translate(-1px,-2px)',opacity:.96,offset:.81},still],
      out:d=>[still,{opacity:.67,transform:'translate(1px,-2px)',offset:.23},
        {opacity:0,transform:'translate('+(d*.45)+'px,'+d+'px)'}],
      art:['M1 92Q15 99 41 96T99 92','M1 96Q15 101 41 99T99 95'],
      seal:'M2 10Q7 6 12 10T22 10M2 15Q7 11 12 15T22 15M7 4Q13 9 17 4'
    },
    revival:{
      beat:184,ease:'steps(10,end)',origin:'50% 50%',
      in:d=>[{clipPath:'inset(47% 5% round 5px)',opacity:.3,transform:'translateX(-2px)'},
        {clipPath:'inset(30% 1% round 3px)',opacity:.95,transform:'translateX(2px)',offset:.31},
        {...still,clipPath:'inset(0 round 0px)'}],
      out:d=>[{...still,clipPath:'inset(0 round 0px)'},
        {clipPath:'inset(46% 2% round 4px)',opacity:.85,offset:.77},
        {clipPath:'inset(50% 20% round 5px)',opacity:0}],
      art:['M2 1H6M7 1H15M16 1H22M26 1H42M48 1H70','M99 99H91M89 99H77M76 99H71M69 99H41'],
      seal:'M3 6H21V19H3ZM8 2L12 6L16 2M5 10H19M5 14H19M9 22H15'
    },
    viridian:{
      beat:234,ease:'cubic-bezier(.42,.15,.12,1)',origin:'50% 50%',
      in:d=>[{opacity:.22,transform:'translateY('+(-d*.46)+'px)',clipPath:'polygon(50% 43%,62% 50%,50% 57%,38% 50%)'},
        {...still,clipPath:'polygon(50% -52%,152% 50%,50% 152%,-52% 50%)'}],
      out:d=>[still,{transform:'translateY(3px)',offset:.43},{opacity:0,transform:'translate('+(-d*.45)+'px,'+d*.61+'px)'}],
      art:['M3 97L3 47L9 39L3 31V6L7 2H45','M9 97L66 97L71 90L76 97H97V47','M1 84L5 88L1 92'],
      seal:'M12 1L21 12L12 23L3 12ZM12 5V19M8 9L16 15'
    },
    neko:{
      beat:250,ease:'cubic-bezier(.16,.74,.29,1)',origin:'50% 92%',
      in:d=>[{opacity:.1,transform:'translate('+d*.47+'px,'+d*.6+'px) rotate(1deg) scale(.95)'},
        {opacity:1,transform:'translate(-2px,-3px) rotate(-.25deg) scale(1.01)',offset:.57},
        {opacity:1,transform:'translateY(1px)',offset:.86},still],
      out:d=>[still,{transform:'translateY(2px) scale(1.007)',offset:.32},
        {opacity:0,transform:'translate('+d*.58+'px,'+(-d)+'px) rotate(-1.4deg) scale(.98)'}],
      art:['M2 94Q27 105 69 96Q98 91 99 75','M5 2Q26 1 56 2'],
      seal:'M4 16Q1 11 4 4L9 8Q12 7 15 8L20 4Q23 11 20 16Q12 23 4 16ZM9 12V14M15 12V14'
    },
    cyberpunk:{
      beat:158,ease:'cubic-bezier(.15,.7,.16,1)',origin:'100% 50%',
      in:d=>[{opacity:.6,transform:'translateX('+d+'px)',clipPath:'inset(8% 0 8% 78%)'},
        {opacity:1,transform:'translateX(-2px)',clipPath:'inset(3% 0 3% 0)',offset:.66},
        {...still,clipPath:'inset(0)'}],
      out:d=>[{...still,clipPath:'inset(0)'},{opacity:.88,clipPath:'inset(8% 0 8% 0)',offset:.36},
        {opacity:0,clipPath:'inset(8% 0 8% 87%)',transform:'translateX('+d+'px)'}],
      art:['M2 18V3H18M82 3H98V18','M2 82V97H18M82 97H98V82','M1 50H4M96 50H99M50 1V5M50 95V99'],
      seal:'M3 9V3H9M15 3H21V9M3 15V21H9M15 21H21V15M12 8V16M8 12H16'
    },
    dragon:{
      beat:207,ease:'cubic-bezier(.23,.73,.24,1)',origin:'28% 89%',
      in:d=>[{opacity:.34,transform:'translate('+(-d*.46)+'px,'+d+'px) rotate(-1.28deg)'},
        {transform:'translate(1px,-2px) rotate(.31deg)',opacity:1,offset:.69},still],
      out:d=>[still,{transform:'translate(1px,2px) rotate(.12deg)',offset:.28},
        {opacity:0,transform:'translate('+d*.43+'px,'+(-d)+'px) rotate(1deg)'}],
      art:['M2 85Q1 94 10 96C41 100 47 88 76 95Q99 101 99 82','M2 7Q5 1 17 1H37'],
      seal:'M12 2C13 9 15 11 22 12C15 13 13 15 12 22C11 15 9 13 2 12C9 11 11 9 12 2ZM18 2V7M16 4H21'
    },
    paper:{
      beat:226,ease:'cubic-bezier(.22,.65,.27,1)',origin:'95% 54%',
      in:d=>[{opacity:.14,transform:'perspective(980px) translateX('+d*.48+'px) rotateY(-8deg) rotate(.45deg)'},
        {opacity:1,transform:'perspective(980px) rotateY(.7deg) rotate(-.08deg)',offset:.78},still],
      out:d=>[still,{transform:'perspective(980px) translateX('+d*.31+'px) rotateY(-11deg) rotate(.65deg)',opacity:0}],
      art:['M2 9V2H32M97 79V87L88 98H72','M88 98V87H97'],
      seal:'M5 2H20V18L16 22H5ZM16 22V18H20M8 7H17M8 11H16M8 15H13'
    }
  };
  const voice=()=>voices[S.style]||voices.standard;
  const ok=()=>Studio.enabled()&&!document.hidden;
  const effects=new Set();
  const tiles=new Map();
  let hovering=null,scrollingUntil=0,count=0,indicator=null;
  function animate(el,frames,opts={},after){
    const a=el.animate(frames,opts);
    effects.add(a);
    const done=()=>{if(effects.delete(a))after?.()};
    a.onfinish=done;a.oncancel=done;
    return a;
  }
  function clean(){
    Ink.stop();
    for(const a of effects)a.cancel();
    for(const mark of tiles.values())mark.remove();
    tiles.clear();hovering=null;
  }
  function play(el,phase='in',d=13,scale=1,delay=0){
    if(!el||!ok())return;
    const v=voice();
    const frames=v[phase](d).map(f=>({...f,transformOrigin:v.origin}));
    return animate(el,frames,{duration:Studio.delay(v.beat*scale),delay:Studio.delay(delay),easing:v.ease,fill:'backwards'});
  }
  // For category/view changes. The separate inspector reflow uses
  // each live card's coordinates and has no outgoing sheet.
  function panelMask(t){
    const k=t===1?0:Math.sin(t*Math.PI),x=t*100,r=1-t;
    const edge=points=>'polygon('+points.map((dx,i)=>(x+dx*k)+'% '+(i*100/(points.length-1))+'%').join(',')+',100% 100%,100% 0%)';
    switch(S.style){
    case 'paper':return edge([-6,-5,-3,0,5,13,26]);
    case 'slash':return edge([32,-32]);
    case 'phantom':return edge([-19,11,1,15,-10,26,-11,4,2]);
    case 'reload':{
      const water=Array.from({length:13},(_,i)=>(i/12*100)+'% '+(x+k*5*Math.sin(i*.78+8*t))+'%');
      return 'polygon('+water.join(',')+',100% 100%,0% 100%)';
    }
    case 'revival':return 'inset('+x/2+'% '+(t*t*t*19)+'% round '+t*6+'px)';
    case 'viridian':return 'polygon(50% '+(50-101*r)+'%,'+(50+101*r)+'% 50%,50% '+(50+101*r)+'%,'+(50-101*r)+'% 50%)';
    case 'neko':return 'ellipse('+(r*94)+'% '+(r*78)+'% at '+(50+t*29)+'% '+(50-t*11)+'%)';
    case 'cyberpunk':return 'inset('+k*12+'% 0% '+k*12+'% '+x+'%)';
    case 'dragon':return 'circle('+(86*r)+'% at '+(50+t*22)+'% '+(50-t*37)+'%)';
    default:return 'inset(0% 0% 0% '+x+'%)';
    }
  }
  function path(root,d,unit=false){
    const p=document.createElementNS(ns,'path');p.setAttribute('d',d);
    if(unit){p.setAttribute('vector-effect','non-scaling-stroke');p.setAttribute('pathLength','1')}
    root.append(p);return p;
  }
  function svg(size){
    const g=document.createElementNS(ns,'svg');
    for(const [k,v] of Object.entries({viewBox:'0 0 '+size+' '+size,'aria-hidden':'true',fill:'none',stroke:'currentColor','stroke-width':1.6,'stroke-linecap':'round','stroke-linejoin':'round'}))g.setAttribute(k,v);
    return g;
  }
  function stamp(){
    const icon=svg(24);
    icon.setAttribute('class','ea-seal');
    path(icon,voice().seal);
    return icon;
  }
  function receipt(el,action){
    const mark=stamp();
    el.dataset.operation=action;
    el.prepend(mark);
    if(!ok())return;
    play(mark,action==='remove'?'out':'in',10,1.35,38);
  }
  function erode(card){
    const mark=tiles.get(card);
    if(mark){mark.remove();tiles.delete(card)}
  }
  function trace(card,mode,px=.72,py=.32){
    if(!ok()||!card?.isConnected||Space.active())return;
    const hover=mode==='hover',release=mode==='release',key=S.style,v=voice();
    if(hover&&hovering&&hovering!==card&&tiles.get(hovering)?.dataset.cue==='hover')erode(hovering);
    if(hover)hovering=card;
    if(hover&&tiles.has(card))return;
    erode(card);
    const mark=h('span',{class:'ea-imprint','data-cue':mode,'aria-hidden':'true'});
    // Long ledger rows have no useful perimeter to draw. Reserve a
    // fixed, square spot in the type area and print with an unscaled die.
    if(S.view==='list'||S.view==='dense'||key==='paper'){
      const seal=h('i',{class:'ea-die'},Ink.glyph(key));
      mark.append(seal);card.append(mark);tiles.set(card,mark);
      const dur=Studio.delay(release?242:hover?640:520);
      const press=key==='paper'?'rotate(12deg) scale(1.3)':key==='revival'?'scaleY(.04)':key==='dragon'||key==='neko'?'translateY(6px) rotate(-18deg) scale(.44)':'scale(.5)';
      animate(seal,[{transform:press,opacity:0},{transform:'scale(.92)',opacity:.97,offset:.16},
        {transform:'scale(1)',opacity:1,offset:.32},{transform:'scale(1)',opacity:1,offset:.77},
        {transform:'scale(1)',opacity:0}],{duration:dur,direction:release?'reverse':'normal',easing:'linear'},
        ()=>{if(tiles.get(card)===mark){erode(card);if(hovering===card)hovering=null}});
      return;
    }
    const art=svg(100);art.setAttribute('preserveAspectRatio','none');
    const ms=Studio.delay(v.beat*(hover?1.53:release?1.17:1.83));
    v.art.forEach((d,i)=>{
      const p=path(art,d,true);
      const dash=release?[0,.15,1]:[1,.11,0];
      animate(p,{strokeDasharray:['1 1','1 1'],strokeDashoffset:dash},{delay:ms*i*.065,duration:ms*.8,easing:v.ease,fill:'both'});
    });
    mark.append(art);
    mark.style.setProperty('--px',(px*100).toFixed(1)+'%');
    mark.style.setProperty('--py',(py*100).toFixed(1)+'%');
    const extra=h('b');
    mark.append(extra);
    if(!hover&&!release){
      const seal=stamp();mark.append(seal);
      play(seal,'in',12,1.09,22);
    }
    card.append(mark);tiles.set(card,mark);
    const reverse=release?'reverse':'normal';
    // A detail at photographic scale, inset clear of the checkbox and text.
    if(key==='reload'){
      animate(extra,[{opacity:0,transform:'scale(.04)'},{opacity:.88,offset:.24},{opacity:0,transform:'scale(1.35)'}],{duration:ms,easing:glide,direction:reverse});
    }else if(key==='neko'){
      animate(extra,[{transform:'translate(-40px,12px) scale(.22) rotate(-35deg)'},{transform:'translate(-8px,-3px) scale(1.15)',offset:.64},{transform:'translate(0,0) scale(.32) rotate(45deg)'}],{duration:ms,easing:v.ease,direction:reverse});
    }else if(key==='dragon'){
      animate(extra,[{transform:'translate(-14px,9px) rotate(-34deg) scale(.2)'},{transform:'translate(2px,-2px) rotate(11deg) scale(.93)',offset:.65},
        {transform:'scale(.7)'}],{duration:ms,easing:settle,direction:reverse});
    }else if(key==='paper'){
      animate(extra,[{transform:'scale(.16)'},{transform:'scale(1.04)',offset:.61},{transform:'scale(.85)'}],{duration:ms,easing:glide,direction:reverse});
    }else if(key==='cyberpunk'){
      animate(art,[{transform:'scale(.78,.7)'},{transform:'scale(1.02)'},{transform:'scale(1)'}],{duration:ms*.67,easing:settle,direction:reverse});
    }else if(key==='revival'){
      animate(extra,[{top:'3%'},{top:'96%'}],{duration:ms*.83,easing:'steps(15,end)',direction:reverse});
    }else if(key==='slash'){
      animate(extra,[{left:'-6%'},{left:'110%'}],{duration:ms*.86,easing:settle,direction:reverse});
    }else if(key==='phantom'){
      animate(extra,[{transform:'rotate(8deg) scale(.3)'},{transform:'rotate(-4deg) scale(1.17)'},{transform:'rotate(-6deg) scale(.88)'}],{duration:ms*.82,easing:settle,direction:reverse});
    }else if(key==='viridian'){
      animate(extra,[{transform:'rotate(45deg) scale(.12)'},{transform:'rotate(135deg) scale(1)'}],{duration:ms*.92,easing:v.ease,direction:reverse});
    }else{
      animate(extra,{transform:['scaleX(.12)','scaleX(1)']},{duration:ms*.68,easing:settle,direction:reverse});
    }
    animate(mark,[{opacity:.05},{opacity:hover?.69:1,offset:.22},{opacity:hover?.61:1,offset:.65},{opacity:0}],
      {duration:ms,easing:'linear'},()=>{if(tiles.get(card)===mark)erode(card);if(hovering===card)hovering=null});
  }
  function releaseSelection(){
    if(!ok())return;
    const box=$('wall-scroll');
    if(!box)return;
    const shown=Array.from(box.querySelectorAll('.card-picked')).filter(c=>onScreen(c,box));
    shown.slice(0,6).forEach(c=>trace(c,'release'));
  }
  // For search and overlapping filters keep existing cards on their tracks.
  // Full view changes still use the planar transitions built into EA.
  function reflow(shot,visible,empty){
    if(!ok())return;
    const before=new Map(shot.seen.map(x=>[x.id,x.rect])),v=voice();
    const next=visible.slice(0,40).map(el=>({el,a:before.get(el.dataset.id),b:el.getBoundingClientRect()}));
    for(const [i,{el,a,b}] of next.entries()){
      if(!a){play(el,'in',S.view==='list'?8:16,.92,Math.min(i,6)*6);continue}
      const dx=a.left-b.left,dy=a.top-b.top,d=Math.hypot(dx,dy);
      // A long FLIP can send two translucent titles through one cell. Keep
      // direction, but constrain the follow-through to the cell gutter.
      const x=dx*Math.min(1,8/(d||1)),y=dy*Math.min(1,(S.view==='list'?3:9)/(d||1));
      if(d<1)continue;
      if(d>Math.max(390,b.width*1.2)){play(el,'in',12,.85);continue}
      const frames=[{transform:'translate('+x+'px,'+y+'px)',opacity:.74}];
      const bump=(dx,dy,t)=>frames.push({transform:'translate('+(x*(1-t)+dx)+'px,'+(y*(1-t)+dy)+'px)',offset:t,opacity:.97});
      if(S.style==='neko')bump(3,-5,.58);
      if(S.style==='reload')bump(-5,-5,.71);
      if(S.style==='standard')bump(x*.29,0,.36);
      if(S.style==='slash')bump(-4,6,.53);
      if(S.style==='revival'){bump(4,0,.31);bump(-2,0,.49)}
      if(S.style==='viridian')bump(0,-6,.61);
      if(S.style==='cyberpunk')bump(0,.45*y,.45);
      if(S.style==='dragon')bump(2,-3,.62);
      if(S.style==='paper')bump(-2,-4,.7);
      if(S.style==='phantom')bump(-x*.09,-y*.09,.86);
      frames.push(still);
      animate(el,frames,{duration:Studio.delay(v.beat*.94),easing:v.ease});
    }
    const title=empty?.querySelector('.empty-code');
    if(title){
      const badge=stamp();title.prepend(badge);
      play(title,'in',19,1.18);
    }
  }
  function preview(){
    if(!ok())return;
    Array.from($('page').querySelectorAll('.imp-item:not(.imp-off)')).slice(0,4).forEach((el,i)=>play(el,'in',12,.95,i*18));
  }
  // One delayed, non-modal status for concurrent requests. The indicator has no
  // access to payloads, names, queries or response data. Quiet mode stays static.
  function busy(url){
    if(!/^\/api\/(?:cards\?|cards\/(?:batch|merge)|card\/(?:save|delete)|import\/(?:preview|apply)|watch\/(?:scan|add|preview)|folders\?)/.test(url))return;
    let shown=false;
    const timer=setTimeout(()=>{
      if(!document.body)return;
      shown=true;
      if(count++)return;
      indicator=h('div',{class:'ea-progress',role:'status','aria-label':L('正在處理','Working')},h('i'),stamp());
      document.body.append(indicator);
    },170);
    return ()=>{clearTimeout(timer);if(shown&&!--count){indicator?.remove();indicator=null}};
  }
  function ready(){
    Ink.ready();
    document.addEventListener('scroll',()=>scrollingUntil=performance.now()+110,{capture:true,passive:true});
    document.addEventListener('pointerover',e=>{
      if(!ok()||WallFlow.active||e.buttons||e.pointerType!=='mouse'||performance.now()<scrollingUntil||Space.active())return;
      const card=e.target.closest('#grid > .card');
      if(!card||card.contains(e.relatedTarget instanceof Node?e.relatedTarget:null))return;
      const r=card.getBoundingClientRect();
      trace(card,'hover',(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
      if(S.style!=='paper'&&S.view==='compact')Ink.glance(card);
    },{passive:true});
    document.addEventListener('pointerout',e=>{
      if(!hovering||!hovering.contains(e.target)||hovering.contains(e.relatedTarget instanceof Node?e.relatedTarget:null))return;
      if(tiles.get(hovering)?.dataset.cue==='hover')erode(hovering);
      hovering=null;
    },{passive:true});
    document.addEventListener('focusin',e=>{
      if(!ok()||!e.target.matches)return;
      if(e.target.matches('#grid > .card:focus-visible'))trace(e.target,'hover');
      if(e.target.matches('textarea.note-area,.note-preview,#page textarea:not([readonly])')){
        const target=e.target.closest('.panel,.form')?.querySelector('.note-toolbar,.panel-head h2');
        if(target)play(target,'in',6,.85);
      }
    });
    document.addEventListener('change',e=>{
      if(e.target.matches('#grid .pick'))trace(e.target.closest('.card'),e.target.checked?'pick':'release',.85,.19);
    });
    document.addEventListener('click',e=>{
      const el=e.target.closest('.note-toolbar button,#page .panel .seg,.lab-tabs button,.lab-modes button,.lab-style-grid button,.lab-switch input,.lab-options select,.lab-reset,.nav-sub,.chip-btn,#batch .btn');
      if(!el||!ok())return;
      const pic=el.querySelector('canvas');
      if(pic){
        const pick=voices[el.dataset.look];
        if(pick)animate(pic,pick.in(14),{duration:Studio.delay(pick.beat),easing:pick.ease});
      }else play(el.querySelector('svg')||el,'in',5,.74);
    },true);
  }
  return {ready,busy,trace,releaseSelection,play,panelMask,reflow,preview,receipt,clean};
})();
