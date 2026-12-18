/* A ten-part cut for the working inspector. Each contour is sampled once
   at the final pane size. A native CSS polygon and its SVG trim use the
   same coordinates and clock, so no screenshot of an editor is required. */
'use strict';
const Folio=(()=>{
  const pi=Math.PI,sin=Math.sin,cos=Math.cos;
  const ease='cubic-bezier(.29,.08,.22,1)';
  const ink='var(--accent-ink)';
  // [open, replace, close, edge layers (px, paint, opacity, dash), opening curve]
  const craft={
    standard:[308,208,196,[[18,'var(--card)',1],[4,ink,.95],[1,'var(--panel)',.9,'3 5']]],
    slash:[297,205,190,[[18,'#121b2a',.86],[12,'#ff7c32',.92],[3,'#ffe4b0',1]],'cubic-bezier(.23,.61,.17,1)'],
    phantom:[333,238,216,[[26,'#0b0810',1],[15,'#fff8e6',1],[9,'#ef002d',1],[4,'#0e0912',.86,'1 6']],'cubic-bezier(.2,.67,.19,1)'],
    reload:[412,297,283,[[40,'#30cefd',.13],[17,'#228cf8',.31],[7,'#6ee4ff',.65],[2,'#f4ffff',.96]],'cubic-bezier(.35,.14,.29,1)'],
    revival:[344,226,219,[[17,'#09091a',.86],[12,'#fc5a6e',1],[8,'#35e3da',1],[4,'#ffed69',1],[2,'#0d1528',.67,'2 3']],'steps(24,end)'],
    viridian:[385,270,282,[[23,'#032213',.79],[12,'#41ee8f',.78],[9,'#0c2522',.93],[2.5,'#ff4b5b',1]],'cubic-bezier(.47,.05,.2,.96)'],
    neko:[367,240,242,[[26,'#100524',.44],[14,'#fd81ca',.91],[9,'#351644',1],[4,'#71f4ff',1],[3,'#ffec81',1,'2 22']]],
    cyberpunk:[316,222,206,[[25,'#0c1320',.92],[16,'#f6f338',1],[12,'#0c1320',1],[4,'#44f2f5',1,'13 4']],'cubic-bezier(.37,.08,.13,.99)'],
    paper:[428,306,265,[[54,'#2e1a0d',.09],[36,'#321c0c',.14],[27,'var(--card)',1],[21,'#c9ad72',.31],[15,'var(--card)',1],[2,'var(--paper-edge)',1],[1,ink,.73,'4 5']],'cubic-bezier(.37,.01,.23,1)'],
    dragon:[386,264,244,[[31,'#847bff',.2],[14,'#e5d2ff',.92],[9,'#736cbf',.7],[4,'#c4f3ff',1],[3,'#fff8cd',1,'1 15']],'cubic-bezier(.3,.09,.23,1)']
  };
  // Coordinates extend beyond the viewport by a few pixels at both ends.
  // Horizontal slots, gussets and ripples are physical sizes in CSS pixels.
  function cut(theme,p,w,h,at,mode){
    const k=sin(pi*p),close=mode==='close',swap=mode==='switch';
    const direction=close?-1:1,X=w*(1-p),Y=h*(1-p);
    const steps=(n,fn)=>Array.from({length:n+1},(_,i)=>fn(i/n));
    const wrap=curve=>({path:curve,shape:curve,loop:true});
    const right=path=>({path,shape:path.concat([[w+1,h+1],[w+1,-1]])});
    const left=path=>({path,shape:path.concat([[-1,h+1],[-1,-1]])});
    const bottom=path=>({path,shape:path.concat([[w+1,h+1],[-1,h+1]])});
    if(theme==='standard'){
      const y=h*(swap?.17:.1)+k*19,r=Math.min(h*.087,48);
      return right([[X,0],[X,y],[X-23*k,y+8],[X-23*k,y+r],[X,y+r+9],[X,h]]);
    }
    if(theme==='slash'){
      const a=k*w*(close?-.39:.39);
      return right([[X+a*.75,0],[X-a*.08,h*.52],[X+a*.16,h*.52],[X-a*.74,h]]);
    }
    if(theme==='phantom'){
      const teeth=[0,.078,-.054,.025,.3,-.03,.138,-.008,.039,.19,-.053,.06,-.137,.09,0];
      const y=h*at;
      return left(teeth.map((a,i)=>{
        const u=i/14,v=u<.5?u*2*y:y+2*(u-.5)*(h-y);
        return [w*(p+k*(a+.19*(.5-u)*direction)),v];
      }));
    }
    if(theme==='reload'){
      return bottom(steps(48,t=>[w*t,Y+k*(sin(t*9.4+5.6*p)*14+sin(t*14-8*p)*4+(t-.5)*37*direction)]));
    }
    if(theme==='revival'){
      const y=(at-.5)*h*(1-p)*.67+h*.5,rx=w*.5*Math.min(1,p*4.4),ry=h*.5*(.036*p+.964*p*p);
      const t=2.3*k;
      const top=steps(18,u=>[w*.5+rx*(2*u-1),y-ry+t*((2*u-1)**2)]);
      return wrap(top.concat([...top].reverse().map(([x,b])=>[x,2*y-b])));
    }
    if(theme==='viridian'){
      const m=at*(1-p)+.5*p,y=h*m,a=w*(1.05*p),b=h*(1.05*p),x=w*(.5+.18*k);
      return wrap([[x-k*16,y-b],[x+a,y-8*k],[x+12*k,y+b],[x-a,y+13*k]]);
    }
    if(theme==='neko'){
      const d=Math.min(89,h*.14)*k;
      return bottom([[0,Y],[w*.1,Y-.23*d],[w*.16,Y-1.22*d],[w*.35,Y-.45*d],[w*.5,Y-.52*d],
        [w*.65,Y-.45*d],[w*.84,Y-1.22*d],[w*.9,Y-.23*d],[w,Y]]);
    }
    if(theme==='cyberpunk'){
      const x=X+10*k*dial(p),a=17*k,y=h*(.31+.15*k);
      return right([[x,0],[x,y-a],[x-a,y],[x-a,y+17],[x+a,y+17],[x+a,y+31],[x,y+31],[x,h*.79],[x-a,h*.79+a],[x-a,h]]);
    }
    if(theme==='paper'){
      // As the corner lifts it leads the binding. The bow flattens on contact.
      return right(steps(28,v=>[X+k*w*((swap?.13:.25)*(v-.5)*direction-.103*sin(pi*v)+.09*v**4),v*h]));
    }
    const cx=w*(.54+.19*(1-p)),cy=h*(.5+((close?.17:at)-.5)*(1-p));
    return wrap(steps(60,u=>{
      const a=2*pi*u,r=p*(1+.089*k*sin(5*a+direction*5*p)+.044*k*cos(8*a));
      return [cx+w*.83*r*cos(a),cy+h*.83*r*sin(a)];
    }));
  }
  function dial(t){return t<.41?1:t<.58?-.72:0}
  const ns='http://www.w3.org/2000/svg';
  const fixed=n=>Number(n.toFixed(2));
  const xy=p=>fixed(p[0])+'px '+fixed(p[1])+'px';
  const poly=points=>'polygon('+points.map(xy).join(',')+')';
  const pathData=({path,loop})=>'path("M'+path.map(p=>fixed(p[0])+' '+fixed(p[1])).join('L')+(loop?'Z':'')+'")';
  let current=null;
  // Keep at most one already-rendered, read-only set of nodes during a
  // replacement. There are no cloned IDs, actions or editable controls.
  function prior(el){
    if(!el||el.hidden||el.querySelector('textarea,iframe,video,canvas,input:not([type=checkbox]),[contenteditable]'))return;
    const nodes=[...el.children],y=el.querySelector('.d-body')?.scrollTop||0;
    if(!nodes.length)return;
    return ()=>{
      if(nodes.some(n=>n.isConnected))return;
      const old=h('aside',{class:'detail ea-previous','aria-hidden':'true'});
      old.inert=true;
      old.append(...nodes);
      for(const n of old.querySelectorAll('[id],[href],[data-id],[name],[autofocus]'))
        for(const field of ['id','href','data-id','name','autofocus'])n.removeAttribute(field);
      return {old,y};
    };
  }
  function timing(mode){
    return (craft[S.style]||craft.standard)[mode==='open'?0:mode==='switch'?1:2];
  }
  // Reversing a live contour keeps both the visible portion and its exact
  // seam. The original clock also drives the wall, its lip and the toolbar.
  // A zero-time close settles directly to avoid reverse()'s automatic seek.
  function redirect(mode,done){
    const job=current;
    if(!job||job.base==='switch'||!Studio.enabled()||document.hidden)return false;
    if(job.mode===mode)return true;
    const t=Number(job.main.currentTime||0);
    const {delay,duration}=job.main.effect.getTiming();
    const forward=mode===job.base;
    const end=forward?t>=delay+duration-1:t<=delay+1;
    const rate=(forward?1:-1)*timing(job.base)/timing(mode);
    const turn=a=>{
      if(end||a.playState==='idle')return;
      a.currentTime=t;
      a.playbackRate=rate;
    };
    job.mode=mode;
    job.done=WallFlow.redirect(turn,mode==='open',done);
    for(const a of [job.main,...job.moves])turn(a);
    if(end)job.complete();
    return true;
  }
  // A second choice while the pane itself is travelling stays inside its
  // current silhouette. Keep one detached reading surface at most.
  let inset=null;
  function dropInset(){
    if(!inset)return;
    const {sheet,track}=inset;inset=null;
    sheet.remove();track.cancel();
  }
  function retarget(el,render){
    dropInset();
    const previous=el.dataset.card!==S.detailId?prior(el):null;
    render();
    const old=previous?.();
    if(!old||el.hidden)return;
    const sheet=old.old,w=el.clientWidth,h=el.clientHeight;
    sheet.classList.add('ea-inset');
    el.append(sheet);
    const body=sheet.querySelector('.d-body');if(body)body.scrollTop=old.y;
    const frames=Array.from({length:17},(_,i)=>({clipPath:poly(cut(S.style,1-i/16,w,h,.48,'switch').shape)}));
    const track=sheet.animate(frames,{id:'ea-inset',duration:Studio.delay(timing('switch')*.87),fill:'both',easing:ease});
    inset={sheet,track};
    const clean=()=>{if(inset?.sheet===sheet)dropInset()};
    track.addEventListener('finish',clean,{once:true});track.addEventListener('cancel',clean,{once:true});
  }
  // A cold raster pass can occupy several display intervals. Limit only
  // that lost part of the path, rather than jumping 1/3 of a row on the
  // next paint. Do not slow steady displays, user scrubbing, an in-flight
  // 3D handoff, a second choice, or a background tab. The budget is finite.
  function pace(job,duration){
    const {main,moves}=job;
    let seen=0,slack=Math.min(176,duration*.52);
    const step=()=>{
      if(current!==job||job.mode!==job.base||document.hidden||main.playState!=='running')return;
      const t=main.currentTime;
      if(t!=null){
        const gap=t-seen;
        if(gap>40&&t<duration&&slack>0){
          const trim=Math.min(slack,gap-26);
          seen=t-trim;
          slack-=trim;
          for(const a of [main,...moves]){
            if(a.playState==='running')a.currentTime=seen;
          }
          WallFlow.sync(seen);
        }else seen=t;
      }
      if(slack>0&&seen<duration-35)job.frame=requestAnimationFrame(step);
    };
    job.frame=requestAnimationFrame(step);
  }
  function settle(){dropInset();current?.complete();WallFlow.finish()}
  function play(el,mode,source,old,done,lead=0){
    current?.complete();
    const theme=S.style,b=el.getBoundingClientRect();
    const prev=old?.(),host=prev?.old||el;
    if(mode==='switch'&&!prev){done();return}
    const {width:w,height:h}=b;
    if(!w||!h||!Studio.enabled()||document.hidden){done();return}
    const spec=craft[theme]||craft.standard,opening=mode==='open';
    const duration=Studio.delay(timing(mode));
    const delay=Studio.delay(lead);
    const easing=mode==='close'?'cubic-bezier(.44,.02,.55,.98)':spec[4]||ease;
    const at=source?Math.max(.22,Math.min(.75,(source.top+source.height*.45-b.top)/h)):.37;
    const bounds={left:b.left+'px',top:b.top+'px',width:w+'px',height:h+'px'};
    if(prev){
      Object.assign(host.style,bounds);document.body.append(host);
      const body=host.querySelector('.d-body');if(body)body.scrollTop=prev.y;
    }
    const svg=document.createElementNS(ns,'svg');svg.setAttribute('class','ea-seam');svg.setAttribute('aria-hidden','true');
    svg.setAttribute('viewBox','0 0 '+w+' '+h);Object.assign(svg.style,bounds);
    const cuts=Array.from({length:21},(_,i)=>cut(theme,opening?i/20:1-i/20,w,h,at,mode));
    const frames=cuts.map(({shape})=>({clipPath:poly(shape),opacity:1}));
    const trim=cuts.map((segment,i)=>({d:pathData(segment),opacity:Math.min(i/2,(20-i)/2,1)}));
    const opts={duration,delay,fill:'both',easing};
    const moves=[];
    const main=host.animate(frames,{...opts,id:'ea-folio-'+theme+'-'+mode});
    if(CSS.supports('d','path("M0 0L1 1")')){
      for(const [px,color,weight,dash] of spec[3]){
        const path=document.createElementNS(ns,'path');
        path.setAttribute('stroke-width',String(px));path.setAttribute('stroke',color);
        path.setAttribute('stroke-opacity',String(weight));
        if(dash)path.setAttribute('stroke-dasharray',dash);
        svg.append(path);
      }
      document.body.append(svg);
      for(const p of svg.children)moves.push(p.animate(trim,{...opts,id:'ea-folio-line'}));
    }
    // DOM type stays sharp throughout. Only the illustration and the small
    // registration mark settle independently. Typing and selection stay live.
    if(mode!=='close'){
      const cover=el.querySelector('.d-body .i-thumb'),tab=el.querySelector('.d-code');
      if(!lead&&cover&&cover.getBoundingClientRect().top<innerHeight){
        const startPose={
          standard:'translateY(-12px)',slash:'translate(17px,-6px)',phantom:'scale(1.083) rotate(-1deg)',
          reload:'translateY(14px) scale(1.025)',revival:'scaleY(.88)',viridian:'translateY(-13px)',
          neko:'translateY(9px) rotate(-2deg)',cyberpunk:'translateX(11px)',
          paper:'perspective(850px) rotateY(-11deg)',dragon:'translateY(11px) rotate(1deg)'
        }[theme]||'translateX(8px)';
        moves.push(cover.animate([{transform:startPose},{transform:'none'}],
          {...opts,easing:'cubic-bezier(.22,.51,.35,1)',id:'ea-folio-photo'}));
      }
      if(tab)moves.push(tab.animate([{transform:'translateY(-4px)'},{transform:'translateY(1px)',offset:.73},{transform:'none'}],
        {...opts,id:'ea-folio-label'}));
    }
    let finished=false;
    const complete=()=>{
      if(finished)return;
      finished=true;current=null;cancelAnimationFrame(job.frame);
      svg.remove();prev?.old.remove();
      for(const a of moves)a.cancel();
      main.cancel();
      if(job.mode==='close')dropInset();
      job.done();
    };
    const job=current={complete,main,mode,moves,done,base:mode,frame:0};
    if(!lead&&mode!=='switch'&&main.playState==='running')pace(job,duration);
    main.addEventListener('finish',complete,{once:true});main.addEventListener('cancel',complete,{once:true});
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)settle()});
  window.addEventListener('resize',settle,{passive:true});
  return {prior,play,redirect,retarget,settle,timing,get phase(){return current?.mode}};
})();
