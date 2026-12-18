/* Native wall motion while opening the reader. The current cells stay
   interactive. Only the old trailing margins get inert printed edges. Bounded
   by the mounted interval of the existing result, never by archive size. */
'use strict';
const WallFlow=(()=>{
  let live=null,bookmark=null,heading=null;
  // An automatic nudge is not a wheel gesture. Let the original title
  // stay put; resume normal folding as soon as the reader scrolls.
  function keepsHeading(box){
    if(heading?.box===box&&Math.abs(heading.y-box.scrollTop)<1.5)return true;
    heading=null;
    if(bookmark?.box===box)bookmark=null;
    return false;
  }
  const clamp=x=>Math.max(0,Math.min(1,x));
  const mix=(a,b,u)=>a+(b-a)*u;
  function curve(t,a=0,b=1){
    const x=clamp((t-a)/(b-a));
    return x*x*(3-2*x);
  }
  const px=x=>Math.round(x*1000)/1000+'px';
  // The path is shared; the weight, lift and slight banking depend on
  // the materials of the ten inspectors. No per-frame font scaling.
  const feel={
    standard:[.12,2,0],slash:[.052,4,-.24],phantom:[.085,6,-.48],
    reload:[.024,13,.32],revival:[.115,2,0],viridian:[.159,2,0],
    neko:[.052,11,.66],cyberpunk:[.146,0,0],paper:[.082,8,-.62],dragon:[.058,12,.55]
  };
  function capture(box,grid){
    const frame=box.getBoundingClientRect(),cells=new Map();
    for(const el of grid.children){
      const id=el.dataset.id;
      if(!id&&!el.classList.contains('row-head'))continue;
      const r=el.getBoundingClientRect();
      cells.set(id||'_',{id,el,r,ix:el.archiveIndex,seen:r.width&&r.bottom>frame.top&&r.top<frame.bottom});
    }
    const area=grid.getBoundingClientRect(),cs=getComputedStyle(grid);
    return {frame,cells,top:box.scrollTop,l:area.left,r:area.right,gap:parseFloat(cs.columnGap)||0,
      cols:S.view==='list'?1:cs.gridTemplateColumns.split(' ').length};
  }
  function finish(){
    if(!live)return;
    const run=live;live=null;
    run.ac.abort();run.edge?.remove();
    for(const a of run.moves)a.cancel();
    for(const a of run.dock)a.cancel();
    for(const el of run.nodes)el.removeAttribute('data-flow');
    run.grid.removeAttribute('data-flowing');
    if(run.grid.isConnected){Windowed.remeasure();queueFit()}
  }
  function reset(){finish();bookmark=heading=null}
  function anchor(box,grid,before,opening,id){
    const saved=bookmark;
    bookmark=null;
    const k=before.cells.get(id);
    const home=!opening&&saved&&saved.box===box&&saved.rows===S.cards&&saved.view===S.view&&
      saved.width===innerWidth&&saved.height===innerHeight&&Math.abs(saved.open-before.top)<1.25;
    if(home){
      Windowed.restoreScroll(saved.top);
    }else if(k?.seen){
      // A last-column click can move down by an entire row after folding.
      // Scroll just enough for the chosen title to remain in view.
      const area=box.getBoundingClientRect(),cell=S.cards[k.ix];
      if(cell?.id===id){
        const el=k.el.isConnected?k.el:[...grid.children].find(n=>n.dataset.id===id);
        if(el){
          const r=el.getBoundingClientRect();
          const bar=S.view==='list'?grid.querySelector('.row-head')?.offsetHeight||0:0;
          const available=Math.max(0,area.height-bar);
          const margin=Math.min(7,Math.max(0,(available-r.height)/2));
          const h=Math.min(available-2*margin,r.height),top=area.top+bar+margin;
          const dy=r.top<top?r.top-top:Math.max(0,r.top+h-area.bottom+margin);
          if(Math.abs(dy)>1)Windowed.moveScroll(dy);
        }else Windowed.keep(k.ix,id);
      }
    }
    heading={box,y:box.scrollTop};
    if(opening)bookmark={box,rows:S.cards,view:S.view,top:before.top,open:box.scrollTop,width:innerWidth,height:innerHeight};
  }
  // One lane per visible line. Neighbours follow the row instead of
  // crossing the card in front of them. A cell which wraps can enter
  // through the left margin while the old end slips under the reader.
  function rows(snap){
    const rowMap=new Map();
    for(const q of snap.cells.values()){
      if(!q.id||!q.seen)continue;
      const n=Math.floor(q.ix/snap.cols);
      let r=rowMap.get(n);
      if(!r)rowMap.set(n,r={i:n*snap.cols,items:[],y:q.r.top,w:q.r.width,h:q.r.height});
      r.items.push(q);r.y=Math.max(r.y,q.r.top);
    }
    return [...rowMap.values()];
  }
  function edge(run,from,after){
    if(!run.edge){
      const g=run.grid;
      const host=h('div',{class:'ea-flow-cut ea-wall-face '+g.className,'aria-hidden':'true'});
      host.inert=true;
      // Pin to the bottom of the scrollport. The upper padding can change
      // as the action strip wraps, without moving the printed margin.
      Object.assign(host.style,{bottom:px(-after.top),height:px(after.frame.height+run.apron)});
      run.edge=host;
    }
    const p=from.el.cloneNode(true);
    p.removeAttribute('id');p.removeAttribute('data-id');p.removeAttribute('tabindex');p.draggable=false;
    for(const part of p.querySelectorAll('input,button,source,.ea-glimpse,.ea-imprint,.ea-read-mark'))part.remove();
    for(const part of p.querySelectorAll('[id],[data-id],[href],[tabindex],[name]')){
      for(const key of ['id','data-id','href','tabindex','name'])part.removeAttribute(key);
    }
    eagerImgs(p);p.setAttribute('aria-hidden','true');
    Object.assign(p.style,{left:px(from.r.left-after.frame.left),top:px(from.r.top-after.frame.top+run.apron),
      width:px(from.r.width),height:px(from.r.height)});
    run.edge.append(p);return p;
  }
  // A clicked card may move by several hundred pixels between press and
  // release. Keep that stationary click addressed to the original record.
  // Never intercept controls. Hand a real drag back to the browser.
  function keepClick(e){
    if(!e.isPrimary||e.button!==0||e.defaultPrevented||e.pointerType!=='mouse')return;
    if(e.target.closest('input,button,a,textarea,label,select,[contenteditable],.pick-wrap'))return;
    const card=e.target.closest('#grid>.card[data-flow][data-id]');
    if(!card||!card.isConnected||!card.setPointerCapture||!e.isTrusted)return;
    const id=e.pointerId,x=e.clientX,y=e.clientY;
    try{card.setPointerCapture(id)}catch{return}
    const active=new AbortController(),options={signal:active.signal,passive:true};
    const end=next=>{if(next.pointerId===id)active.abort()};
    for(const event of ['lostpointercapture','pointerup','pointercancel'])card.addEventListener(event,end,options);
    card.addEventListener('pointermove',next=>{
      if(next.pointerId!==id||Math.hypot(next.clientX-x,next.clientY-y)<6)return;
      if(card.hasPointerCapture(id))card.releasePointerCapture(id);
      active.abort();
    },options);
  }
  function project(run,before,after,opening,id,duration,lead){
    const {box,nodes,moves}=run;
    const [lag,lift,lean]=feel[S.style]||feel.standard;
    const list=S.view==='list',direction=opening?1:-1;
    const delay=Studio.delay(lead);
    const options={duration,delay,easing:'linear',fill:'both'};
    const full=before.frame,final=after.frame,gap=after.gap;
    const dy=full.y-final.y;
    run.apron=Math.max(0,-dy);
    if(Math.abs(dy)>.25){
      // A second row of filters should unveil a little at a time. The
      // frame and its top padding move oppositely so the contents remain
      // in native document coordinates. Never resize a grid row to fake this.
      const cs=getComputedStyle(box),m=parseFloat(cs.marginTop),p=parseFloat(cs.paddingTop);
      const frames=[];
      for(let i=0;i<=20;i++){
        const t=i/20;
        const u=dy<0?1-curve(t,.009,.527):curve(1-t,.009,.527);
        frames.push(dy<0?{marginTop:px(m+dy*u),paddingTop:px(p-dy*u)}:
          {clipPath:'inset('+px(dy*u)+' 0 0 0)'});
      }
      moves.push(box.animate(frames,{...options,id:'ea-flow-lip'}));
    }
    const A=rows(before),B=rows(after);
    const first=before.cells.get(id),last=after.cells.get(id);
    const carry=!!(first?.seen&&last?.seen&&!list&&Math.abs(first.r.y-last.r.y+final.y-full.y)>last.r.height*.43);
    // A pair of control points implements the exact smoothstep curve.
    // Only the lifted card needs intermediate poses. At 3440 px this
    // saves several thousand transform and crop declarations per turn.
    const glide='cubic-bezier(.333333,0,.666667,1)';
    const issue=(el,kind,level,fn,start=0,end=1)=>{
      const frames=[];
      if(start===null){
        for(let i=0;i<=16;i++)frames.push({...fn(i/16),offset:i/16});
      }else{
        const a=fn(0),b=fn(1);
        if(start>0)frames.push({...a,offset:0});
        frames.push({...a,offset:start,easing:glide},{...b,offset:end});
        if(end<1)frames.push({...b,offset:1});
      }
      nodes.push(el);el.dataset.flow=level;
      moves.push(el.animate(frames,{...options,id:'ea-flow-'+kind}));
    };
    const straight=(from,to,header=false)=>{
      const a=from.r,b=to.r;
      const name=to.id===id?'anchor':'track';
      issue(to.el,name,header?'10':name==='anchor'?'9':'4',t=>{
        const k=1-curve(t,.015,.986);
        return {width:px(mix(b.width,a.width,k)),transform:'translate('+px((a.x-b.x)*k)+','+px((a.y-b.y)*k)+')'};
      },.015,.986);
    };
    if(list){
      for(const [key,to] of after.cells){
        const from=before.cells.get(key);
        if(from&&(from.seen||to.seen))straight(from,to,key==='_');
      }
    }else{
      if(carry){
        const a=first.r,b=last.r;
        issue(last.el,'anchor','9',t=>{
          // Let the lifted item get clear of the advancing page first.
          const s=opening?t:1-t;
          const u=curve(s,0,.795),v=curve(s,.032,.966);
          const x=opening?1-u:u,y=opening?1-v:v;
          const arc=Math.sin(Math.PI*v);
          const tx=(a.x-b.x)*x,ty=(a.y-b.y)*y-arc*lift*1.7;
          const pose={width:px(mix(b.width,a.width,x)),transform:'translate('+px(tx)+','+px(ty)+') rotate('+lean*arc*2+'deg)'};
          if(Math.abs(a.height-b.height)>.03)pose.height=px(mix(b.height,a.height,y));
          return pose;
        },null);
      }
      const count=Math.max(A.length,B.length);
      for(let k=0;k<count;k++){
        const a=A[k],b=B[k];
        const shift=a&&b?a.i-b.i:0;
        // Deeper rows may be dozens of places apart. Bound their
        // displacement to ONE row by turning over in the same slots.
        const turnover=!a||!b||Math.abs(shift)>2||!a.items.some(q=>b.items.some(p=>q.id===p.id));
        const f=k/Math.max(1,count-1),from=a||b,to=b||a;
        const phase=Math.min(.171,lag*.45+f*.138),end=.881+.119*f;
        const present=new Set((b?.items||[]).map(t=>t.id));
        const attach=(q,out)=>{
          if(carry&&q.id===id)return;
          const old=before.cells.get(q.id);
          if(out&&!turnover&&present.has(q.id))return;
          const live=out?edge(run,q,after):q.el;
          const l=q.r;
          const index=out?q.ix-from.i:q.ix-to.i;
          const leftA=turnover?before.l+index*(from.w+before.gap):before.l+(q.ix-from.i)*(from.w+before.gap);
          const leftB=turnover?after.l+index*(to.w+gap):after.l+(q.ix-to.i)*(to.w+gap);
          const x0=out?l.x:!turnover&&old?.seen&&Math.abs(old.r.y-from.y)<14?old.r.x:leftA;
          const y0=out?l.y:from.y;
          const x1=out?leftB:l.x,y1=out?to.y:l.y;
          const c0=out?l.width:from.w,c1=out?to.w:l.width;
          const h0=out?l.height:from.h,h1=out?to.h:l.height;
          const focusing=!out&&q.id===id;
          const trimL=x0<before.l-4||x1<after.l-4;
          const trimR=x0+c0>before.r+4||x1+c1>after.r+4;
          const output=u=>{
            const x=u?x1:x0,y=u?y1:y0,w=u?c1:c0,h=u?h1:h0;
            const side=(u?gap:before.gap)*.34;
            const shift=turnover?(out?u:u-1)*(h+side*3)*direction:0;
            const frame={transform:'translate('+px(x-l.x)+','+px(y+shift-l.y)+')'};
            if(Math.abs(c0-c1)>.03)frame.width=px(w);
            if(Math.abs(h0-h1)>.03)frame.height=px(h);
            if(turnover||trimL||trimR){
              // Let a cell keep its own shadow as it comes to rest. A
              // negative inset moves with the opening without cutting ink.
              const right=trimR?x+w-(u?after.r:before.r)-side:-side;
              const left=trimL?(u?after.l:before.l)-x-side:-side;
              frame.clipPath='inset('+px(-shift-side)+' '+px(right)+' '+px(shift-side)+' '+px(left)+')';
            }
            return frame;
          };
          issue(live,out?'edge':focusing?'anchor':turnover?'turn':'track',out?'2':focusing?'9':'4',
            output,opening?phase:1-end,opening?end:1-phase);
        };
        if(a)for(const q of a.items)attach(q,true);
        if(b)for(const q of b.items)attach(q,false);
      }
    }
    if(run.edge)box.append(run.edge);
    if(!moves.length)return;
    const done=()=>{if(live===run)finish()};
    moves[0].addEventListener('finish',done,{once:true});
    moves[0].addEventListener('cancel',done,{once:true});
    const signal=run.ac.signal;
    run.grid.addEventListener('pointerdown',keepClick,{passive:true,signal});
    box.addEventListener('scroll',()=>{if(Math.abs(box.scrollTop-after.top)>1)done()},{passive:true,signal});
    window.addEventListener('resize',done,{passive:true,signal});
    document.addEventListener('visibilitychange',done,{signal});
  }
  // A click can arrive after the first disclosure frame. Turn the existing
  // tracks around at the same instant as the pane, including the controls.
  // Keep the real scroll position if the user took the wheel in between.
  function redirect(turn,opening,done){
    const run=live;
    if(!run)return done;
    for(const a of [...run.moves,...run.dock])turn(a);
    return ()=>{
      const same=run.grid.isConnected&&run.rows===S.cards&&run.view===S.view&&
        Math.abs(run.box.scrollTop-run.end)<1.5&&S.route==='wall';
      finish();
      done();
      if(same&&opening!==run.opening&&run.w===innerWidth&&run.h===innerHeight){
        Windowed.remeasure();
        Windowed.restoreScroll(run.start);
        bookmark=run.memory;
        heading={box:run.box,y:run.box.scrollTop};
      }
    };
  }
  function sync(ms){
    if(!live)return;
    for(const a of [...live.moves,...live.dock]){
      if(a.playState==='running')a.currentTime=ms;
    }
  }
  function change(draw,opening,id,lead=0){
    finish();
    const box=$('wall-scroll'),grid=$('grid');
    if(!box||!grid||!Studio.enabled()||document.hidden){draw();return}
    const before=capture(box,grid),memory=bookmark;
    const ms=Folio.timing(opening?'open':'close');
    const dock=followPanel(ms,lead);
    grid.dataset.flowing=opening?'open':'close';
    draw();
    if(!box.isConnected||!box.clientWidth){grid.removeAttribute('data-flowing');return}
    Windowed.remeasure();
    anchor(box,grid,before,opening,id);
    const after=capture(box,grid);
    const run=live={box,grid,ac:new AbortController(),nodes:[],moves:[],dock:dock(),
      opening,rows:S.cards,view:S.view,w:innerWidth,h:innerHeight,start:before.top,end:after.top,memory};
    try{project(run,before,after,opening,id,Studio.delay(ms),lead)}
    finally{if(!run.moves.length)finish()}
  }
  return {change,finish,reset,redirect,sync,keepsHeading,get active(){return !!live}};
})();
