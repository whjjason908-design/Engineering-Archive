/* From the live 3D stage to an actual record or route. Hold one frame,
   release WebGL immediately and let the real navigation decide when it
   can be uncovered. All three layers are inert and have no control IDs. */
'use strict';
const Bridge=(()=>{
  let active=null;
  const assign=(el,box)=>Object.assign(el.style,{left:box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px'});
  const enabled=()=>Studio.enabled()&&!document.hidden;
  const ease='cubic-bezier(.32,.05,.26,.99)';
  function cancel(ticket=active){
    if(!ticket||ticket!==active)return;
    active=null;
    clearTimeout(ticket.limit);
    ticket.abort.abort();
    ticket.waitingPhoto?.classList.remove('ea-wait-photo');
    for(const n of [ticket.sheet,ticket.card]){
      if(!n)continue;
      for(const a of n.getAnimations({subtree:true}))a.cancel();
      n.remove();
      for(const c of n.querySelectorAll('canvas'))c.width=c.height=1;
    }
  }
  function paper(s,box,id){
    if(!s.reading||s.landings[s.choice]?.id!==id)return;
    const points=s.scene?.places?.areas[s.choice],p=points?.points;
    const image=s.images[s.choice],d=s.landings[s.choice];
    const proof=s.port?.proof?.sheet;
    const from=proof?.getBoundingClientRect();
    if(!image||!from&&!points?.active)return;
    const w=from?.width||Math.hypot(p[2]-p[0],p[3]-p[1]);
    const hgt=from?.height||Math.hypot(p[4]-p[2],p[5]-p[3]);
    if(w<12||hgt<12||w>box.width*1.6||hgt>box.height*1.6)return;
    const rect=from||new DOMRect(box.left+(p[0]+p[2]+p[4]+p[6])/4-w/2,box.top+(p[1]+p[3]+p[5]+p[7])/4-hgt/2,w,hgt);
    const rot=from?0:Math.atan2(p[3]-p[1],p[2]-p[0])*180/Math.PI;
    const copy=h('canvas',{width:image.width,height:image.height});
    copy.getContext('2d').drawImage(image,0,0);
    const card=h('div',{class:'ea-flight','aria-hidden':'true'},copy);
    card.inert=true;assign(card,rect);card.style.transform='rotate('+rot+'deg)';
    const photo=d.photo?.naturalWidth?d.photo.currentSrc||d.photo.src:null;
    // For the first few frames retain the exact lighting and refraction
    // of the projected print. The flat print takes over only after lift.
    let lens;
    if(!from&&!s.parked&&s.scene&&s.quality!=='low'){
      s.scene.render(s);
      const w2=Math.min(1136,Math.ceil(w*1.6)),h2=Math.min(1136,Math.ceil(hgt*1.6));
      lens=h('canvas',{width:w2,height:h2});
      const g=lens.getContext('2d');
      g.translate(w2/2,h2/2);g.scale(w2/w,h2/hgt);g.rotate(-rot*Math.PI/180);
      g.drawImage(s.canvas,box.x-rect.x-w/2,box.y-rect.y-hgt/2,box.width,box.height);
      card.append(lens);
    }
    // When opening from the stamped side, keep the visible handwriting,
    // photograph and seals. The cover must never pop in at pointer-up.
    let back=null;
    if(proof){
      back=proof.cloneNode(true);
      const bits=proof.querySelectorAll('canvas');
      back.querySelectorAll('canvas').forEach((c,i)=>c.getContext('2d').drawImage(bits[i],0,0));
      back.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));
      back.inert=true;
      Object.assign(back.style,{width:w+'px',height:hgt+'px',transform:'scaleX(-1)',translate:'none'});
      card.dataset.reverse='yes';
      card.style.transform='perspective(1180px) rotateY(-180deg)';
      card.append(back);
    }
    return {card,source:rect,rot,photo,back,lens,aperture:d.flightAperture||d.aperture};
  }
  function take(s,kind,id){
    cancel();
    if(!s?.shown||!s.stage?.isConnected||!enabled()||s.t>.8||s.waiting||s.idle)return null;
    const box=s.stage.getBoundingClientRect();
    if(!box.width||!box.height)return null;
    const sheet=h('div',{class:'ea-custody','data-cause':kind,'aria-hidden':'true'});
    const plane=h('canvas',{width:s.canvas.width,height:s.canvas.height});
    const ctx=plane.getContext('2d');
    if(!ctx)return null;
    let face;
    try{
      face=kind==='record'&&paper(s,box,id);
      // The sheet now has a separate job. Render the same camera with
      // just that leaf removed, retaining the correct depth of neighbours.
      if(face)s.inTransit=s.choice;
      if(!s.parked)s.scene.render(s);
      ctx.drawImage(s.canvas,0,0);
    }catch{return null}finally{delete s.inTransit}
    assign(sheet,box);
    sheet.inert=true;
    plane.style.opacity=s.canvas.style.opacity;
    const bg=s.back.cloneNode(false);
    sheet.append(bg,plane);
    if(s.port?.proof){
      const shade=h('i',{class:'ea-proof-shade'});
      const style=getComputedStyle(s.stage,'::after');
      shade.style.backgroundImage=style.backgroundImage;shade.style.opacity=style.opacity;
      sheet.append(shade);
    }
    if(s.mono)sheet.style.filter='grayscale(1)';
    if(s.stage.style.clipPath!=='none')sheet.style.clipPath=s.stage.style.clipPath;
    for(const old of [s.heading,s.reading?s.reader.bar:s.bottom]){
      if(!old||old.hidden||!old.clientHeight||s.port||s.paused)continue;
      const label=old.cloneNode(true);
      label.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));
      label.querySelectorAll('input,select').forEach(n=>n.remove());
      sheet.append(label);
      label.animate([{opacity:getComputedStyle(old).opacity},{opacity:0}],{duration:Studio.delay(135),fill:'forwards'});
    }
    document.body.append(sheet);
    if(face)document.body.append(face.card);
    const abort=new AbortController();
    const t=active={sheet,plane,kind,id,key:s.style,abort,box,...face};
    const stop=()=>cancel(t),opts={capture:true,passive:true,signal:abort.signal};
    for(const name of ['pointerdown','wheel','keydown','visibilitychange','beforeinput'])document.addEventListener(name,stop,opts);
    window.addEventListener('resize',stop,opts);
    // Bound the wait if the API or renderer stalls. Late replies can
    // still reach their native destination, never a stale flying copy.
    t.limit=setTimeout(()=>show(t),kind==='pins'?1750:750);
    return t;
  }
  function depart(t){
    const right=t.kind==='record',key=t.key;
    const length=Studio.delay(right?337:key==='paper'?418:349);
    const bounds=t.box,petMoves=[];
    const mask=Array.from({length:21},(_,i)=>{
      const t=i/20;
      // The pet and the aperture share a moving centre so the rim cannot
      // cut the face in two as the bubble recedes.
      let clipPath=Gestures.panelMask(t);
      if(key==='dragon'||key==='neko'){
        // The star field is part of the dragon's canvas. Round its corners
        // before moving the plane, keeping the aperture inside all four edges.
        const a=Math.min(1,t/.35),b=(t-.35)>0?(t-.35)/.65:0;
        const x=(key==='dragon'?-3:7)*b,y=(key==='dragon'?-12:-7)*b;
        const turn=(key==='dragon'?-5:7)*b;
        const {width:w,height:h}=bounds;
        const radius=Math.hypot(w,h)*.509*(1-a)+Math.min(w,h)*.482*a*(1-b);
        clipPath='circle('+Math.max(0,radius)+'px at '+(50+x)+'% '+(50+y)+'%)';
        petMoves.push({offset:t,transform:'translate('+x+'%,'+y+'%) rotate('+turn+'deg) scale('+Math.max(.001,1-b)+')'});
      }
      return {clipPath,offset:t};
    });
    const movement={
      standard:'translateY(9%)',slash:'translate(16%,-8%) skewX(-11deg)',phantom:'scale(1.16) rotate(-4deg)',
      reload:'translateY(14%) scale(1.08)',revival:'scaleY(.61)',viridian:'scale(.81) rotate(-4deg)',
      cyberpunk:'translateX(11%) scaleX(.94)',
      paper:'perspective(1520px) rotateY(-17deg) translateX(8%)'
    }[key];
    const opts={duration:length,fill:'forwards',easing:key==='revival'?'steps(25,end)':ease};
    t.plane.animate(petMoves.length?petMoves:[{transform:'none'},{transform:movement||'scale(.92)'}],{...opts,id:'ea-scene-settle'});
    t.sheet.querySelector('.ea-proof-shade')?.animate([{opacity:1},{opacity:0}],{...opts,id:'ea-scene-shade'});
    const a=t.sheet.animate(mask,{...opts,id:'ea-scene-out'});
    a.onfinish=()=>{
      t.sheet.remove();t.plane.width=t.plane.height=1;
      if(!t.card)cancel(t);
    };
  }
  // Normalised route for the travelling face. Its endpoints come from
  // projection and layout, never a template position or a text match.
  function route(key,u){
    const arc=Math.sin(Math.PI*u),wave=Math.sin(2*Math.PI*u)*arc;
    switch(key){
    case 'paper':return [-17*arc,-76*arc, -10*arc,23*wave,1+.08*arc];
    case 'phantom':return [36*wave,-20*wave,10*wave,-16*arc,1+.18*arc];
    case 'slash':return [19*arc,-35*arc,-8*arc,24*arc,1];
    case 'reload':return [14*wave,-47*arc+13*wave,4*wave,-15*wave,1+.07*arc];
    case 'revival':return [6*wave,0,0,0,1-.086*arc];
    case 'viridian':return [-38*wave,17*arc,-4*arc,23*arc,1-.05*arc];
    case 'neko':return [24*wave,-67*arc-14*wave,9*wave,11*wave,1+.06*arc];
    case 'cyberpunk':return [16*wave,-9*arc,0,-15*arc,1-.042*arc];
    case 'dragon':return [23*wave,-86*arc+19*wave,8*wave,-12*arc,1+.14*arc];
    default:return [0,-28*arc,-3*arc,11*arc,1];
    }
  }
  function fly(t,panel){
    const {card,source:r,rot,key}=t;
    if(!card)return;
    const trim=panel?.querySelector('.d-body .i-thumb .cover-img');
    const cover=trim?.getBoundingClientRect();
    const hasPhoto=cover&&t.photo&&cover.height>15&&cover.bottom<innerHeight+10;
    const b=hasPhoto?cover:panel?.querySelector('.d-title')?.getBoundingClientRect();
    if(!b?.width||!b.height){card.remove();t.card=null;return}
    const deltaX=b.left+b.width*.5-r.left-r.width*.5,deltaY=b.top+b.height*.5-r.top-r.height*.5;
    const factor=Math.min(b.width/r.width,b.height/r.height);
    const frames=Array.from({length:21},(_,i)=>{
      const u=i/20,v=Math.max(0,Math.min(1,(u-.52)/.48)),a=v*v*(3-2*v);
      const [x,y,z,depth,bump]=route(key,u);
      const scale=bump*(1-a)+factor*a;
      const angle=rot*(1-u)+z;
      const dx=deltaX*u+x,dy=deltaY*u+y*Math.min(1,r.top/129);
      const tw=hasPhoto?r.width+(b.width-r.width)*a:r.width;
      const th=hasPhoto?r.height+(b.height-r.height)*a:r.height;
      const faceAngle=t.back&&u<=.4?-180+450*u:t.back?depth*Math.min(1,(u-.4)*6):depth;
      return {offset:u,width:tw+'px',height:th+'px',
        transform:'perspective(1180px) translate3d('+(dx-(tw-r.width)/2)+'px,'+(dy-(th-r.height)/2)+'px,0) rotateY('+faceAngle+'deg) rotate('+angle+'deg) scale('+(hasPhoto?1+.034*Math.sin(Math.PI*u):scale)+')',
        opacity:hasPhoto||u<.76?1:Math.min(1,(1-u)/.213)};
    });
    const duration=Studio.delay((({paper:548,dragon:523,reload:518,standard:430,neko:496,phantom:450})[key]||448)+(t.back?95:0));
    const opts={duration,fill:'both',easing:'cubic-bezier(.39,.09,.34,1)'};
    if(t.back){
      const turn=[{opacity:1},{offset:.2,opacity:1},{offset:.2,opacity:0},{opacity:0}];
      t.back.animate(turn,{...opts,id:'ea-flight-turn'});
    }
    if(t.lens)t.lens.animate([{opacity:1},{opacity:0}],{duration:duration*.23,fill:'both',id:'ea-flight-lens'});
    if(hasPhoto){
      // Expand the exact image window within the travelling sheet. Object
      // fit handles changes of aspect without distorting the photograph.
      const last=h('img',{src:t.photo,alt:''});
      const [u,y,v,z]=t.aperture||[0,.38,1,1];
      const start={left:(100*u)+'%',top:100*(1-z)+'%',width:100*(v-u)+'%',height:100*(z-y)+'%'};
      t.waitingPhoto=trim;trim.classList.add('ea-wait-photo');
      card.append(last);
      last.animate([{...start,opacity:0},{...start,opacity:1,offset:.27},
        {left:'0%',top:'0%',width:'100%',height:'100%',offset:.705,opacity:1},
        {left:'0%',top:'0%',width:'100%',height:'100%',opacity:1}],{...opts,id:'ea-flight-image'});
    }
    const flight=card.animate(frames,{...opts,id:'ea-flight'});
    flight.onfinish=()=>cancel(t);
  }
  function show(t,panel=null){
    if(!t||t!==active||t.moving)return;
    if(!enabled()||t.key!==S.style){cancel(t);return}
    t.moving=true;clearTimeout(t.limit);
    t.limit=setTimeout(()=>cancel(t),Studio.delay(890)+310);
    if(t.card&&(!panel||panel.hidden||t.id!==S.detailId)){
      t.card.remove();t.card=null;
    }
    depart(t);
    if(t.card)fly(t,panel);
  }
  function live(t){return !!t&&active===t&&!t.moving}
  return {cancel,take,show,live,get running(){return !!active}};
})();
