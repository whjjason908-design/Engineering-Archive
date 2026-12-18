/* Little echoes on the working surface. Never install a loop, take input
   focus, or keep an offscreen card alive just to play a flourish. */
'use strict';
const Ink=(()=>{
  const ns='http://www.w3.org/2000/svg';
  const element=(name,attrs={})=>{
    const el=document.createElementNS(ns,name);
    for(const [a,b] of Object.entries(attrs))el.setAttribute(a,b);
    return el;
  };
  let sensed=null,hover=null,timer=null,conduit=null,returning=null,stroke=null;
  const allowed=()=>Studio.enabled()&&!Space.active()&&!document.hidden;
  const once=(el,frames,ms,easing='ease-out',delay=0)=>{
    const a=el.animate(frames,{duration:Studio.delay(ms),delay:Studio.delay(delay),fill:'both',easing});
    a.onfinish=a.oncancel=()=>el.remove();return a;
  };
  function clear(){
    clearTimeout(timer);timer=null;sensed=null;
    hover?.remove();hover=null;conduit?.remove();conduit=null;
  }
  function stop(){
    clear();returning?.remove();returning=null;stroke?.remove();stroke=null;
  }
  // Draw at most two neighbouring wires. Work from the scroll window,
  // never all results, even for archives with a compressed 300k-row track.
  function threads(card){
    const wall=$('wall-scroll'),grid=$('grid');if(!wall||!grid)return;
    const b=wall.getBoundingClientRect(),r=card.getBoundingClientRect();
    if(b.width<403||r.width<126||r.height<69)return;
    const view=el=>{
      const row=S.cards[el.archiveIndex];
      return row&&row.id===el.dataset.id?WallPages.view(row):null;
    };
    const data=view(card);if(!data)return;
    const records=[{data,r}];
    for(const el of grid.children){
      if(el===card||!el.dataset.id)continue;
      const box=el.getBoundingClientRect();
      if(box.top>b.bottom)break;
      if(box.bottom<b.top+24)continue;
      const data=view(el);
      if(data)records.push({data,r:box});
      if(records.length>=20)break;
    }
    const paired=traceRecords(records)[0].slice(0,2);
    if(!paired.length)return;
    const layer=conduit=element('svg',{class:'ea-vein','aria-hidden':'true',viewBox:'0 0 '+b.width+' '+b.height});
    Object.assign(layer.style,{left:b.left+'px',top:b.top+'px',width:b.width+'px',height:b.height+'px'});
    const start=[r.left-b.left+17,r.top-b.top+1],channel=Math.max(3,r.top-b.top-5);
    for(const {i} of paired){
      const dest=records[i].r;
      const to=[dest.left-b.left+17,dest.top-b.top+1];
      if(to[1]<=0||to[1]>=b.height)continue;
      // Run over the actual gap between cards. Keep titles unobscured.
      const x=dest.left-b.left-5;
      const path=element('path',{d:'M'+start[0]+' '+start[1]+' V'+channel+' H'+x+' V'+(to[1]-6)+' H'+to[0]+' V'+to[1],
        fill:'none',stroke:'#fa365d','stroke-width':1.55,'stroke-linejoin':'round',pathLength:1});
      layer.append(path);
      path.animate([{strokeDashoffset:1},{strokeDashoffset:0}],{duration:Studio.delay(353),easing:'ease-out',fill:'both'});
      path.style.strokeDasharray='1 1';
      for(const [cx,cy] of [start,to]){
        const knot=element('path',{d:'M0 -5 L5 0 0 5 -5 0Z',fill:'#ff355b',stroke:'#fff1dd','stroke-width':1.1,
          transform:'translate('+cx+' '+cy+')'});
        layer.append(knot);
      }
    }
    document.body.append(layer);
    once(layer,[{opacity:0},{opacity:1,offset:.16},{opacity:.84,offset:.73},{opacity:0}],1130);
  }
  const signs={
    standard:'M2 10V6h8l2 3h10v11H2ZM6 6V3h12v6M5 14h14M6 17h8',
    slash:'M2 19 9 5h4L6 19H2ZM11 19l7-14h4l-7 14h-4Z',
    phantom:'M1 7l8 2L6 1l8 7 8-4-4 8 5 5-9-1-3 7-2-7-8 3 4-7Z',
    reload:'M12 2C10 6 5 10 5 14a7 7 0 1 0 14 0c0-4-5-8-7-12ZM8 14q0 3 3 4',
    revival:'M5 2l6 5 6-5M2 7h20v14H2zM6 11h9v6H6zM18 12h1M18 16h1',
    viridian:'M12 2 21 12 12 22 3 12ZM12 6l5 6-5 6-5-6ZM12 10v4',
    neko:'M3 10 4 2l6 5h4l6-5 1 8C26 25-2 25 3 10ZM8 11v2m8-2v2m-6 3q2 2 4 0',
    cyberpunk:'M2 9V2h7m6 0h7v7m0 6v7h-7m-6 0H2v-7m5-3h10m-5-5v10',
    paper:'M13 15V5a4 4 0 0 0-8 0v11a6 6 0 0 0 12 0V5m-8 1v11a2 2 0 0 0 4 0v-3',
    dragon:'M5 8Q1 5 6 1Q6 5 10 6M14 6Q18 5 18 1Q23 5 19 8C25 24-1 24 5 8ZM7 11h3v2q-1.5 2-3 0ZM14 11h3v2q-1.5 2-3 0ZM10 16q1 1 2 0q1 1 2 0'
  };
  const glyph=style=>{
    const svg=element('svg',{viewBox:'0 0 24 24','aria-hidden':true,fill:'none',stroke:'currentColor','stroke-width':style==='dragon'?1.48:1.72,'stroke-linecap':'round','stroke-linejoin':'round'});
    svg.append(element('path',{d:signs[style]||signs.standard,pathLength:1}));return svg;
  };
  function visit(card){
    clear();
    if(!allowed()||!card||card.classList.contains('row-card'))return;
    sensed=card;
    timer=setTimeout(()=>{
      if(!allowed()||sensed!==card||!card.isConnected||!card.matches(':hover')||S.detailId||S.selected.size)return;
      cooldown=performance.now()+1480;
      if(S.style==='viridian'){threads(card);return}
      const r=card.getBoundingClientRect();
      if(r.height<108||r.width<134)return;
      const tag=hover=h('i',{class:'ea-glimpse','aria-hidden':'true'},glyph(S.style));
      tag.dataset.no=String(card.archiveIndex+1).padStart(2,'0');
      const cover=card.querySelector('.cover:not(.cover-none)');
      if(!cover||cover.clientHeight<61)return;
      cover.append(tag);
      const sign=tag.firstChild.firstChild;sign.style.strokeDasharray='1 1';
      sign.animate([{strokeDashoffset:1},{strokeDashoffset:0}],{duration:Studio.delay(273),easing:'ease-out',fill:'both'});
      once(tag,[{opacity:0,transform:'translateY(4px) scale(.82)'},{opacity:1,transform:'none',offset:.28},
        {opacity:.98,offset:.72},{opacity:0,transform:'translateY(-3px)'}],836);
    },338);
  }
  // Locate the actual node again after the detail pane has closed. Never
  // restore focus or disturb the user's keyboard selection here.
  function back(id){
    if(!id||!allowed())return;
    requestAnimationFrame(()=>{
      if(!allowed()||S.route!=='wall'||S.detailId||ReadingPlace.id!==id)return;
      const card=[...($('grid')?.children||[])].find(n=>n.dataset.id===id);
      if(!card)return;
      const r=card.getBoundingClientRect();
      if(r.bottom<=0||r.top>=innerHeight)return;
      returning?.remove();
      const mark=returning=h('span',{class:'ea-read-mark','aria-hidden':'true'},glyph(S.style));
      card.append(mark);
      const vertical=S.style==='paper'||S.style==='standard';
      const from=vertical?'translateY(-94%)':S.style==='slash'?'translate(12px,-14px) skew(-22deg)':
        S.style==='cyberpunk'?'scaleX(.1)':S.style==='reload'?'translateY(13px) scale(.34)':'scale(.46) rotate(-18deg)';
      once(mark,[{opacity:.1,transform:from},{opacity:1,transform:vertical?'translateY(3px)':'scale(1.1)',offset:.15},
        {opacity:1,transform:'none',offset:.27},{opacity:.96,offset:.77},{opacity:0,transform:'translateY(-6px)'}],1108);
    });
  }
  let last=-1000,cooldown=-1000;
  function input(e){
    const now=performance.now();
    if(!allowed()||e.isComposing||now-last<585||!e.target.matches('textarea.note-area,#search,#page textarea:not([readonly]),#layer textarea:not([readonly])'))return;
    const box=e.target.id==='search'?e.target.parentElement:e.target.closest('.panel,.form');
    if(!box)return;
    const line=e.target.id==='search'?e.target:box.querySelector('.note-toolbar,.panel-head')||e.target;
    const b=line.getBoundingClientRect();
    if(!b.width||b.bottom<0||b.bottom>innerHeight)return;
    last=now;stroke?.remove();
    const mark=stroke=h('i',{class:'ea-notation','aria-hidden':'true'});
    const size=Math.min(168,b.width*.54);
    Object.assign(mark.style,{top:(b.bottom-2)+'px',left:(b.left+7)+'px',width:size+'px'});
    document.body.append(mark);
    const wipe=S.style==='paper'?'skewX(-26deg) scaleX(.04)':S.style==='slash'?'translateX(74%) scaleX(.3)':'scaleX(.057)';
    once(mark,[{opacity:.2,transform:wipe},{opacity:.87,transform:'scaleX(.73)',offset:.4},
      {opacity:0,transform:'scaleX(1)'}],406,S.style==='revival'?'steps(7)':'ease-out');
  }
  function ready(){
    document.addEventListener('pointerout',e=>{
      if(sensed&&sensed.contains(e.target)&&!(e.relatedTarget instanceof Node&&sensed.contains(e.relatedTarget)))clear();
    },{passive:true});
    for(const key of ['pointerdown','scroll','dragstart','visibilitychange'])document.addEventListener(key,stop,{capture:true,passive:true});
    document.addEventListener('input',input,true);
  }
  function glance(card){
    if(!Studio.prefs.ambient||performance.now()<cooldown)return;
    visit(card);
  }
  return {ready,glance,stop,back,glyph};
})();
