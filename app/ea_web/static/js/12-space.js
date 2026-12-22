/* Motion Lab 08 · The foreground scene only exists for the duration of the effect.
   It borrows visible records from the work wall. It never owns selection or data. */
'use strict';
const Space=(()=>{
  const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
  const mix=(a,b,u)=>a+(b-a)*u;
  const ramp=(a,b,x)=>{const u=clamp((x-a)/(b-a));return u*u*(3-2*u)};
  const loaded=new Map();
  let current=null,warningAt=-Infinity,learnedQuality=null;
  function library(file){
    if(!loaded.has(file))loaded.set(file,new Promise((resolve,reject)=>{
      const script=h('script',{src:'/space/'+file,async:true});
      script.addEventListener('load',resolve,{once:true});
      script.addEventListener('error',()=>{loaded.delete(file);script.remove();reject(Error('Missing '+file))},{once:true});
      document.head.append(script);
    }));
    return loaded.get(file);
  }
  // Use the browser's actual line fragments, including CJK breaks, nested
  // metadata, highlights and letter spacing. The six previews have their
  // own type resolution, independent of ambient effects and shadow quality.
  function transferText(g,el,bounds,printed){
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),range=document.createRange();
    let node,left=220;
    while(left>0&&(node=walker.nextNode())){
      if(printed.has(node)||!node.length||node.parentElement.closest('math,.katex-mathml,script,style'))continue;
      printed.add(node);
      const cs=getComputedStyle(node.parentElement);
      if(cs.visibility==='hidden'||cs.display==='none'||Number(cs.opacity)===0)continue;
      const size=Math.min(node.length,left);left-=size;
      g.fillStyle=cs.color;
      g.font=cs.fontStyle+' '+cs.fontWeight+' '+cs.fontSize+' '+cs.fontFamily;
      if('letterSpacing' in g)g.letterSpacing=cs.letterSpacing==='normal'?'0px':cs.letterSpacing;
      g.textAlign='left';g.textBaseline='alphabetic';
      let start=0;
      while(start<size){
        range.setStart(node,start);range.setEnd(node,size);
        const fragments=range.getClientRects();
        if(!fragments.length)break;
        let end=size;
        if(fragments.length>1){
          // Binary search each line end instead of measuring every glyph.
          let lo=start+1,hi=size;
          while(lo<hi){
            const mid=Math.ceil((lo+hi)/2);
            range.setEnd(node,mid);
            if(range.getClientRects().length>1)hi=mid-1;else lo=mid;
          }
          end=lo;
          if(end<size&&/[\uD800-\uDBFF]/.test(node.data[end-1]))end++;
          range.setEnd(node,end);
        }
        const rect=range.getBoundingClientRect();
        if(rect.width>0&&rect.height>0){
          const label=node.data.slice(start,end).replace(/\s+/g,' ');
          const metrics=g.measureText(label);
          const rise=(metrics.fontBoundingBoxAscent-metrics.fontBoundingBoxDescent)||parseFloat(cs.fontSize)*.75;
          g.fillText(label,rect.left-bounds.left,rect.top-bounds.top+(rect.height+rise)*.5,rect.width+.5);
        }
        start=end;
      }
    }
  }
  function snapshot(d,quality){
    const {node,w,h:height}=d,bounds=node.getBoundingClientRect();
    const image=h('canvas'),printed=new Set(),density=Math.min(2,1900/Math.max(w,height));
    image.width=Math.ceil(w*density);image.height=Math.ceil(height*density);
    const g=image.getContext('2d');
    g.scale(density,density);
    const css=getComputedStyle(node),col=key=>css.getPropertyValue(key).trim();
    g.fillStyle=col('--card');g.fillRect(0,0,w,height);
    g.fillStyle=css.backgroundColor;g.fillRect(0,0,w,height);
    // Sample native cover coordinates. Full files and remote content are never requested.
    for(const el of node.querySelectorAll('.cover,.cover-img,.dense-thumb,.tag-type,.card-title,.card-summary,.glyph,.glyph-note,.card-no,.tag,.cat,.row-type,.row-date,.card-foot,.facts-text,.mini,.state-badge,.card-match,.cover-text,.date-text,.cover-note,.cover-data,.mini-size')){
      const b=el.getBoundingClientRect(),s=getComputedStyle(el);
      if(b.width<1||b.height<1||s.visibility==='hidden')continue;
      const x=b.left-bounds.left,y=b.top-bounds.top;
      g.save();g.beginPath();g.rect(x,y,b.width,b.height);g.clip();
      if(s.backgroundColor!=='rgba(0, 0, 0, 0)'){g.fillStyle=s.backgroundColor;g.fillRect(x,y,b.width,b.height)}
      if(el.tagName==='IMG'){
        if(el.naturalWidth){
          // A film rail, viewfinder and other narrow mounts first expose
          // only the photographed area of this exact record.
          const caption=node.querySelector('.tag-type')?.getBoundingClientRect();
          const start=caption&&caption.bottom<b.bottom-8?Math.max(y,caption.bottom-bounds.top):y;
          d.aperture=[clamp(x/w),clamp(1-(y+b.height)/height),clamp((x+b.width)/w),clamp(1-start/height)];
          const factor=(s.objectFit==='contain'?Math.min:Math.max)(b.width/el.naturalWidth,b.height/el.naturalHeight);
          const iw=el.naturalWidth*factor,ih=el.naturalHeight*factor;
          g.drawImage(el,x+(b.width-iw)/2,y+(b.height-ih)/2,iw,ih);
        }
      }else if(!el.matches('.cover,.card-foot')){
        transferText(g,el,bounds,printed);
      }
      g.restore();
    }
    g.strokeStyle=col('--line');g.lineWidth=2;g.strokeRect(0,0,w,height);
    g.fillStyle=css.borderLeftColor;g.fillRect(0,0,parseFloat(css.borderLeftWidth),height);
    return image;
  }
  function room(wall){
    return wall?.clientWidth>190&&wall.clientHeight>=56&&innerHeight>=256;
  }
  function measure(s,keep=false){
    const windowBox=s.wall.getBoundingClientRect();
    // Use a taller stage on a short screen. Neither filters, virtual rows
    // nor the scroll anchor reflow. Track the actual wall clip separately.
    s.overhang=windowBox.height<248||innerHeight<488&&windowBox.height<310?Math.max(0,windowBox.top):0;
    const b=s.overhang?new DOMRect(windowBox.left,0,windowBox.width,windowBox.bottom):windowBox;
    s.width=b.width;s.height=b.height;
    s.visible=[...$('grid').querySelectorAll(':scope > .card')].map(node=>{
      const r=node.getBoundingClientRect();
      return {node,x:r.left+r.width/2-b.left-b.width/2,y:b.height/2+b.top-r.top-r.height/2,w:r.width,h:r.height,
        fraction:Math.max(0,Math.min(windowBox.bottom,r.bottom)-Math.max(windowBox.top,r.top))/r.height};
    }).filter(d=>d.fraction>.012&&d.w>0);
    const full=s.visible.filter(d=>d.fraction>.7);
    const pool=full.length>=6?full:s.visible;
    if(!keep)s.landings=Pins.arrange(s,b,pool);
    else{
      // Keep each tab in its current slot, even if it just moved to a new
      // row or off screen. The reader also holds this array and its choice.
      for(const d of s.landings){
        const i=s.visible.findIndex(v=>v.node.dataset.id===d.id);
        if(i<0){
          const anchor=Toolbox.visible('quick')?.getBoundingClientRect();
          Object.assign(d,{node:null,remote:true,x:anchor?anchor.left+anchor.width/2-b.left-b.width/2:b.width*.34,
            y:b.height/2+72,w:86,h:81});
          continue;
        }
        Object.assign(d,s.visible[i],{remote:false,alpha:null,pose:null});
        s.visible[i]=d;
      }
    }
    s.total=S.cards.length;
    for(const d of s.landings){
      if(d.node){
        d.id=d.node.dataset.id;d.ix=d.node.archiveIndex;
        const row=S.cards[d.ix];
        if(row?.id===d.id&&!d.data)d.data=WallPages.view(row);
      }
      d.title=d.data?.title||d.node?.getAttribute('aria-label')||'EA';
      d.topic=d.data?.categories?.[0]||d.node?.querySelector('.tag')?.textContent||'';
      d.summary=d.data?.summary||d.node?.querySelector('.card-summary')?.textContent||'';
    }
    s.visible.forEach((d,i)=>{
      d.lead=s.landings.indexOf(d);
      d.rank=i/Math.max(1,s.visible.length-1);
      d.side=Math.abs(d.x)>2?Math.sign(d.x):(i%2?1:-1);
      [d.pre,d.gap,d.end]=({
        dragon:[.685,.084,.884],standard:[.605,.115,.846],slash:[.52,.14,.81],phantom:[.62,.115,.805],
        reload:[.588,.12,.821],revival:[.495,.19,.76],viridian:[.594,.138,.799],
        neko:[.58,.137,.804],cyberpunk:[.563,.169,.775],paper:[.684,.082,.876]
      })[s.style]||[.62,.10,.84];
    });
    return b;
  }
  // Keep the live 3D object until the view is genuinely idle. After that
  // retain just one local still in system memory, and release programs,
  // targets, textures and the WebGL context even while the tab is visible.
  function release(s){
    try{s.scene?.dispose()}catch(err){console.warn('Scene cleanup',err)}
    if(s.gl&&!s.gl.isContextLost())s.gl.getExtension('WEBGL_lose_context')?.loseContext();
    s.scene=null;
  }
  // A sleeping dragon needs the same WebGL pose, but not the wall's full
  // animation loop. One timer queues one paint. Its time is independent of
  // the normal interaction delta cap and the adaptive quality estimator.
  function stopBreathing(s){
    if(!s.breathing)return;
    clearTimeout(s.breathTimer);cancelAnimationFrame(s.breathFrame);
    s.breathing=false;s.prev=0;s.check=performance.now();
    if(s.stage)delete s.stage.dataset.cadence;
  }
  function canBreathe(s){
    return s===current&&s.pet&&s.shown&&s.scene&&!s.parked&&!s.waiting&&!s.auto&&
      s.stage.dataset.dream==='asleep'&&!s.pet.busy&&!s.direction&&!s.drag&&!s.settling&&
      !s.paused&&!s.desk&&!s.port&&!s.grasp&&!s.transport.held&&!s.touch.busy&&
      !document.hidden&&document.hasFocus()&&Studio.prefs.ambient&&!Studio.quiet()&&Studio.prefs.quality!=='flat';
  }
  function breathe(s,now){
    clearTimeout(s.restTimer);
    const fps=s.quality==='low'||s.idle?3:6;
    s.breathing=true;s.stage.dataset.cadence=String(fps);
    s.last=now;s.samples=0;
    let last=now,deadline=now;
    function queue(){
      deadline+=1000/fps;
      s.breathTimer=setTimeout(()=>{
        if(!s.breathing||s!==current)return;
        s.breathFrame=requestAnimationFrame(tick);
      },Math.max(0,deadline-performance.now()-5));
    }
    function tick(stamp){
      if(!s.breathing||s!==current)return;
      if(!canBreathe(s)){
        stopBreathing(s);
        if(!document.hidden&&!s.parked&&!s.frame)planRest(s);
        return;
      }
      if(!s.wall.isConnected||s.wall.clientHeight!==s.h0||s.wall.clientWidth!==s.w0){finish();return}
      // No catch-up bursts or long jumps on a suspended or overloaded device.
      const seconds=Math.max(0,Math.min(.55,(stamp-last)*.001));
      last=stamp;if(stamp-deadline>80)deadline=stamp;
      s.clock+=seconds*Number(Studio.prefs.speed);
      try{s.pet.observe();s.scene.render(s)}catch(err){failure(s,err);return}
      if(s.stats&&++s.samples>=fps){
        s.stats.textContent=Math.round(s.samples*1000/(stamp-s.last))+' FPS   ·   '+qualityLabel(s.quality);
        s.samples=0;s.last=stamp;
      }
      if(s.breathing&&s===current)queue();
    }
    queue();
  }
  function planRest(s){
    stopBreathing(s);
    clearTimeout(s.restTimer);
    s.restTimer=setTimeout(()=>{
      if(s!==current||s.frame||!s.shown||s.parked||s.waiting||document.hidden||s.drag)return;
      const still=h('canvas',{'aria-hidden':'true',width:s.canvas.width,height:s.canvas.height});
      const page=still.getContext('2d',{willReadFrequently:true});
      if(!page||!s.scene||s.gl.isContextLost())return;
      // Redraw synchronously before reading a non-preserved drawing buffer.
      try{s.scene.render(s);page.drawImage(s.canvas,0,0)}catch{return}
      const old=s.canvas;
      still.style.opacity=old.style.opacity;
      old.replaceWith(still);s.canvas=still;s.parked=true;
      s.stage.dataset.rest='yes';
      release(s);s.gl=null;
      old.width=old.height=1;
      if(s.stats)s.stats.textContent=L('休眠','Idle')+'   ·   '+qualityLabel(s.quality);
    },s.idle?9500:35000);
  }
  function context(s){
    const abyss=s.style==='reload';
    const canvas=h('canvas',{'aria-hidden':'true'});
    // Let the browser choose the adapter for the full-resolution ocean.
    // Eco mode and the lighter models keep their original power preference.
    const powerPreference=abyss&&s.quality==='high'?'default':'low-power';
    s.gl=canvas.getContext('webgl2',{alpha:!abyss,antialias:!abyss&&(s.quality!=='low'||s.width*s.height<260000),powerPreference});
    if(!s.gl||s.gl.isContextLost())throw Error('WebGL 2 unavailable');
    return canvas;
  }
  const buildScene=s=>s.style==='reload'?window.createAbyss(s):window.createBindery(s);
  function rearm(s){
    if(!s.parked)return true;
    const still=s.canvas;
    try{
      s.canvas=context(s);
      s.scene=buildScene(s);
      s.canvas.style.opacity=still.style.opacity;
      s.scene.render(s);
      still.replaceWith(s.canvas);still.width=still.height=1;
      s.parked=false;delete s.stage.dataset.rest;
      if(s.stats)s.stats.textContent='– FPS   ·   '+qualityLabel(s.quality);
      s.check=performance.now();return true;
    }catch(err){failure(s,err);return false}
  }
  function leave(kind,id){
    const s=current;
    if(!s)return null;
    let ticket;
    try{
      if(kind==='record'&&s.parked&&s.reading)rearm(s);
      if(s===current)ticket=Bridge.take(s,kind,id);
    }catch(e){console.warn('Motion Lab · handoff',e)}
    if(s===current){s.changing=true;finish()}
    return ticket;
  }
  function beforeResults(){
    if(!current)return;
    const move=leave('results');
    if(move)queueMicrotask(()=>Bridge.show(move));
  }
  function clearCards(s){
    for(const d of s.visible){
      d.node.style.removeProperty('opacity');d.node.style.removeProperty('transform');
    }
  }
  function position(s,b){
    Object.assign(s.stage.style,{top:b.top+'px',left:b.left+'px',width:b.width+'px',height:b.height+'px'});
  }
  function detailClosed(){
    const s=current;
    if(!s||s.auto||s.idle)return;
    // No implicit exit: a docked inspector changes the wall and sometimes
    // its column count. A floating inspector merely gives focus back.
    Windowed.remeasure();
    s.originY=s.wall.scrollTop;s.originX=s.wall.scrollLeft;
    if(!s.shown){s.refit=true;return}
    if(s.wall.clientWidth!==s.w0||s.wall.clientHeight!==s.h0){
      clearCards(s);
      const b=measure(s,true);
      s.w0=s.wall.clientWidth;s.h0=s.wall.clientHeight;
      // Each gesture handler shares this DOMRect with the reader.
      Object.assign(s.bounds,{x:b.x,y:b.y,width:b.width,height:b.height});
      position(s,b);
      s.refreshCount();
      try{
        // Projection and route geometry depend on the original viewport.
        // Reuse the stage, textures' source images, rotation and playhead.
        if(!s.parked){s.scene.dispose(true);s.scene=buildScene(s)}
        draw(s);
        s.prev=0;s.check=performance.now();
      }catch(error){failure(s,error);return}
    }
    if(current===s&&(document.activeElement===document.body||$('detail').contains(document.activeElement)))
      (s.paused?s.slider:s.reading?s.stage:s.control).focus({preventScroll:true});
  }
  function finish(){
    const s=current;if(!s)return;
    current=null;
    stopBreathing(s);cancelAnimationFrame(s.frame);clearTimeout(s.hideTimer);clearTimeout(s.restTimer);s.abort.abort();
    $('lab-space')?.removeAttribute('aria-busy');
    s.stage?.remove();
    if(s.shown){
      clearCards(s);
      s.wall.inert=false;
      s.wall.classList.remove('lab-borrowed');delete s.wall.dataset.labMono;
      if(s.returnFocus?.isConnected&&(!document.activeElement||document.activeElement===document.body||s.stage.contains(document.activeElement)))s.returnFocus.focus({preventScroll:true});
    }
    release(s);
    if(s.canvas)s.canvas.width=s.canvas.height=1;
    Studio.updateButtons();WallIdle.activity();
    if(s.shown&&!s.idle&&!s.changing&&!s.port&&s.marked>=0)Ink.back(s.landings[s.marked]?.id);
    // Coalesce indexer notifications and let any pending user action take
    // precedence. Use the normal pulse path to recheck dialogs and selection.
    if(S.stale&&S.route==='wall'&&!S.selected.size)setTimeout(()=>{
      if(S.stale&&!current&&S.route==='wall'&&!S.selected.size)pulse();
    },0);
  }
  function failure(s,error){
    if(current!==s)return;
    WallIdle.block();finish();
    console.warn('Motion Lab · WebGL',error);
    if(s.idle)return;
    if(performance.now()-warningAt>4000){
      warningAt=performance.now();
      toast(L('無法啟用 3D，仍可使用原本的工作牆。','3D is unavailable. The work wall is ready.'),'',
        {label:L('動效設定','Motion settings'),run:()=>Studio.open('motion')});
    }
  }
  // Duration in seconds. The time coordinate always runs from object (0) to wall (1).
  // Each direction is a different performance, not a reversed animation clip.
  const durations={
    dragon:[.945,2.904,2.737],standard:[.52,2.12,1.93], slash:[.434,1.72,1.54], phantom:[.62,2.17,1.96],
    reload:[.86,2.39,2.12], revival:[.69,2.18,1.95], viridian:[.852,2.49,2.21],
    neko:[.749,2.43,2.14], cyberpunk:[.621,2.155,1.97], paper:[.72,2.74,2.45]
  };
  function label(s){
    if(!s.control)return;
    const moving=!!s.direction||s.entry<1||!!s.grasp||!!s.port;
    s.control.textContent=moving&&!s.paused?L('略過','Skip'):L('展開卡片','Open cards');
    s.note.textContent=moving?'Esc':Studio.quiet()?L('拖曳旋轉','Drag to rotate'):s.touch.hint+L('　·　空白處旋轉','  ·  Drag outside to rotate');
    if(s.idle){
      s.control.textContent=L('回到卡片牆','Return to wall');
      s.note.textContent=s.direction>0?'':L('閒置收回 · 移動滑鼠展開','At rest · Move to unfold');
    }
    s.stage.dataset.playing=moving?'yes':'no';
    s.stage.dataset.phase=s.entry<1?'entry':s.direction<0?'gather':s.direction>0?'release':'rest';
    s.stage.dataset.paused=s.paused?'yes':'no';
    s.prevStyle.hidden=s.nextStyle.hidden=s.idle||Studio.quiet()||moving&&!s.paused;
    s.inspect.hidden=s.idle||Studio.quiet()||s.entry<1||s.paused;
    s.inspect.textContent=moving?L('暫停','Pause'):L('慢看','Inspect');
    s.reader.update(moving);s.relay.update();s.pet?.controls();s.transport?.sync();
    s.bottom.hidden=s.paused||s.reading;
    s.review.hidden=!s.paused;
    s.path.textContent=s.gather?L('收回','Gather'):L('展開','Unfold');
    s.path.setAttribute('aria-label',s.gather?L('收回路徑，切至展開','Gather path. Switch to unfold'):L('展開路徑，切至收回','Unfold path. Switch to gather'));
  }
  function toggle(){
    if(!current){start(false);return}
    const s=current;
    if(s.grasp||s.port){finish();return}
    s.pet?.interrupt();
    if(s.reading){s.reader.reset();s.direction=0}
    if(s.idle||(!s.scene&&!s.parked)||s.direction||s.entry<1||s.paused||Studio.quiet()){finish();return}
    // A user can spin the object several full turns. Only return by the
    // shortest angle when the mechanism opens.
    const turns=2*Math.PI*Math.round(s.yaw/(2*Math.PI));
    s.yaw-=turns;s.aimYaw-=turns;
    s.gather=false;s.direction=1;s.auto=false;s.awake=performance.now()+16000;
    label(s);run(s);
  }
  // The first intentional movement wakes the wall. If a user interrupts
  // gathering mid-flight, retrace only the distance already travelled to
  // avoid teleporting from one choreography to the other.
  function unfoldIdle(s){
    if(s!==current||!s.idle||s.direction>0)return;
    if(!s.shown||s.t>=.982){finish();return}
    if(s.pet?.awaken()){if(!s.frame)run(s);return}
    s.direction=1;
    label(s);run(s);
  }
  function inspect(s){
    if((!s.scene&&!s.parked)||s.entry<1||s.paused||s.transport?.held||Studio.quiet())return;
    s.pet?.interrupt();
    cancelAnimationFrame(s.frame);s.frame=0;s.paused=true;s.auto=false;
    if(!s.direction){s.gather=false;s.direction=1}
    label(s);draw(s);
    s.slider.focus({preventScroll:true});
  }
  function resume(s){
    if(!s.paused)return;
    s.paused=false;if(!s.direction)s.direction=s.gather?-1:1;
    label(s);s.control.focus({preventScroll:true});run(s);
  }
  // A rest at either end stays useful. In particular a user can drag back across
  // the hand-off without taking a second snapshot or reloading the result set.
  function seek(s,value){
    if(s!==current||!s.paused)return;
    s.t=clamp(s.gather?1-value:value);
    draw(s);
  }
  function followers(s,d,t){
    // These are the original DOM cards, already at the correct layout size.
    // Limit their travel to one local step so they never swim across other columns.
    const f=d.rank,sign=d.side,closing=s.gather;
    const phase=closing?1-f:f;
    const u=ramp(d.pre+d.gap*phase,d.end+d.gap*phase,t);
    if(u>=1||!u)return [u,'none'];
    const v=1-u,b=Math.sin(Math.PI*u),to=(x,y,tail='')=>'translate3d('+x+'px,'+y+'px,0) '+tail;
    const step=Math.min(72,d.h*.27,d.w*.26);
    switch(s.style){
      case 'dragon':return [u,to(sign*step*(b*.38-v*.41),step*(v*.73-b*.31),'rotate('+(-sign*4*b)+'deg)')];
      case 'standard':return [u,to((closing?-sign*step:0)*v,(closing?12:-step)*v+4*b)];
      case 'slash':return [u,to(-sign*v*step*.88,sign*v*step*1.77,'skewX('+(-17*v)+'deg)')];
      case 'phantom':return [ramp(0,.36,u),to(-sign*step*v,-step*.61*v,'rotate('+sign*7*v+'deg) scale('+(1+.14*v-.054*b)+')')];
      case 'revival':return [ramp(.03,.21,u),to(Math.sin(f*31+u*12)*v*8,0,'scaleY('+(.01+.99*u)+')')];
      case 'viridian':return [u,to(sign*step*.45*v,step*v,'rotate('+(-sign*5*b)+'deg) scaleX('+(.61+.39*u)+')')];
      case 'neko':return [u,to(sign*step*b*.58,step*(v-.36*b),'rotate('+sign*6*v+'deg) scale('+(.7+.30*u+.12*b)+')')];
      case 'cyberpunk':return [u,to(sign*step*(1-ramp(0,.64,u)),(1-ramp(.50,1,u))*-16,'scaleY('+(.48+.52*u)+')')];
      case 'reload':return [u,to(Math.sin(Math.PI*u*1.52)*v*step*sign,step*(v-.24*b)*(closing?-1:1),'rotate('+(-sign*4*v)+'deg)')];
      case 'paper':return [u,'perspective(660px) '+to(step*v*sign*.35,-step*v,'rotateX('+v*23+'deg) rotate('+v*sign*4+'deg)')];
      default:return [u,'none'];
    }
  }
  function draw(s){
    if(!rearm(s))return;
    if(s.paused)planRest(s);
    const {t,scene}=s;
    s.links?.update();s.pet?.observe();scene.render(s);s.links?.layout();s.touch.paint();s.relay.paint();s.transport?.sample();
    const wet=s.style==='reload';
    const paint=wet?1-ramp(.765,.949,t):1-ramp(.928,.99,t);
    const wash=1-ramp(s.gather?.53:.555,.811,t);
    s.canvas.style.opacity=String(paint);
    s.back.style.opacity=String(wash);
    if(s.overhang){
      // Reveal the untouched native controls from the top on the way
      // out. At the dock the scissor coincides with the scrolling area.
      const mask=s.overhang*ramp(.586,.886,t);
      s.stage.style.clipPath=mask<.01?'none':'inset('+mask.toFixed(2)+'px 0 0)';
    }
    s.heading.style.opacity=String(s.paused?1:1-ramp(.23,.49,t));
    s.bottom.style.setProperty('--lab-label',String(1-ramp(.43,.82,t)));
    // The frame inspector always measures progress in the playback direction.
    if(s.paused){
      const progress=Math.round((s.gather?1-t:t)*1000);
      s.slider.value=String(progress);
      s.readout.textContent=(progress/10).toFixed(1)+'%';
      s.slider.setAttribute('aria-valuetext',s.readout.textContent);
    }
    for(const d of s.visible){
      let a,transform;
      if(d.lead>=0){
        // Hide the native card until its own carrier has come to rest.
        // The carrier is opaque against the wall up to this instant.
        const at=d.dock??(wet?.808:.86);
        a=ramp(at-.014,at+.046,t);transform='none';
      }else [a,transform]=followers(s,d,t);
      if(d.alpha!==a){d.alpha=a;d.node.style.opacity=String(a)}
      if(d.pose!==transform){d.pose=transform;d.node.style.transform=transform}
    }
  }
  function qualityLabel(q){
    return {high:L('精緻','High'),mid:L('均衡','Balanced'),low:L('節能','Eco')}[q];
  }
  // Sample the browser's callbacks, including the ones we do not paint. The
  // Windows display setting can differ from this window's actual cadence.
  // At high refresh use whole display intervals and stay near or below 120.
  // For example, 144 Hz -> 72 evenly spaced paints, 240 Hz -> 120.
  function makePaintClock(){
    const periods=[];
    let last=null,scan=0,active=false,interval=0,due=0;
    return function shouldPaint(now,prev,moving,eco){
      const gap=now-last;
      if(last!==null&&gap>1&&gap<42){
        periods.push(gap);
        if(periods.length===12){
          // Average the samples near the lower quartile. Ignore missed
          // pulses but keep both sides of timestamp rounding (4.1/4.2 ms
          // at 240 Hz). A one-sided estimate can pick the wrong divisor.
          periods.sort((a,b)=>a-b);
          const anchor=periods[3];
          let sum=0,n=0;
          for(const value of periods)if(Math.abs(value-anchor)<anchor*.23){sum+=value;n++}
          const period=sum/n;
          if(!scan||Math.abs(period-scan)>scan*.045)scan=period;
          periods.length=0;
        }
      }else periods.length=0;
      last=now;
      const direct=moving&&!eco;
      // Do not carry a 24 Hz deadline into the first frame of a gesture.
      if(direct){
        const stride=scan?Math.max(1,Math.ceil(1000/(120*scan)-.04)):1;
        const minGap=scan?(stride-.38)*scan:1000/120-.45;
        if(prev&&active&&now-prev<minGap)return false;
        active=true;
        return true;
      }
      // Keep a fractional deadline for motion on low power and for ambient
      // movement. Rest, sleeping, hidden and paused each keep their own gate.
      const next=1000/(eco?(moving?30:12):24);
      if(!prev||active||interval!==next){
        due=prev?prev+next:now;
        active=false;interval=next;
      }
      if(prev&&now+1.05<due)return false;
      due=(now-due<next?due:now)+next;
      return true;
    };
  }
  const rotating=s=>Math.abs(s.yaw-s.aimYaw)+Math.abs(s.pitch-s.aimPitch)>.0005;
  function frame(s,now){
    s.frame=0;
    if(s!==current||s.paused||s.desk||s.transport.held||document.hidden||s.waiting)return;
    // Pointer parallax, the spring after releasing a drag and keyboard
    // rotation are visible interactions even without a pressed button.
    const moving=!!(s.direction||s.entry<1||s.drag||s.settling||s.touch.busy||s.port||s.pet?.busy||
      rotating(s)||now<s.pointerUntil);
    if(!s.shouldPaint(now,s.prev,moving,s.quality==='low')){
      s.frame=requestAnimationFrame(s.next);return;
    }
    // Skipped display pulses do not need a synchronous layout read.
    if(!s.wall.isConnected||s.wall.clientHeight!==s.h0||s.wall.clientWidth!==s.w0){finish();return}
    const elapsed=s.prev?now-s.prev:16;
    s.prev=now;
    if(s.stats){
      s.samples++;
      if(now-s.last>350){
        s.stats.textContent=Math.round(s.samples*1000/(now-s.last))+' FPS   ·   '+qualityLabel(s.quality);
        s.last=now;s.samples=0;
      }
    }
    if(s.autoQuality&&now-s.check>325&&s.prev&&elapsed>0){
      if(elapsed>({high:36,mid:52,low:114})[s.quality]&&(s.direction||elapsed>108))s.slow++;
      else s.slow=Math.max(0,s.slow-1);
      if(s.slow>5){
        if(s.quality==='low'){
          WallIdle.block();finish();if(s.idle)return;
          toast(L('幀率偏低，已回到 2D 工作牆。','Slow rendering. Returned to the work wall.'),'',
            {label:L('動效設定','Motion settings'),run:()=>Studio.open('motion')});return;
        }
        s.quality=s.quality==='high'?'mid':'low';s.slow=0;s.check=now;
        // Reopening an object in this window should not incur the same stalls.
        // This ceiling affects auto mode only and never writes an archive setting.
        learnedQuality=s.quality;
        s.scene.resize(s);
      }
    }
    const dt=Math.min(elapsed/1000,.088),scaled=dt*Number(Studio.prefs.speed);
    const quiet=Studio.quiet();
    if(!quiet&&!(s.grasp?.hold&&s.style==='paper'))s.clock+=scaled;
    if(!quiet&&s.pet?.advance())return;
    if(s.entry<1){
      s.entry=clamp(s.entry+scaled/s.lengths[0]);
      if(s.entry===1)label(s);
    }else if(s.direction){
      const target=s.direction/(s.lengths[s.gather?2:1]*(s.idle&&s.direction>0?.52:s.auto?.93:1));
      s.t=clamp(s.t+s.transport.advance(scaled,target));
      if(s.pet?.cradle())label(s);
      if(s.boarding&&s.direction<0&&s.t<=s.fold){
        s.t=s.fold;s.gather=false;s.direction=0;s.boarding=false;
        s.reader.remember();s.pet?.take(s.choice);s.awake=now+16000;
        label(s);s.reader.card.focus({preventScroll:true});
      }
      if(s.reading&&s.direction>0&&s.t>=s.fold){
        s.t=s.fold;s.direction=0;s.awake=now+16000;label(s);
      }
      if(s.direction>0&&s.t===1){finish();return}
      if(s.direction<0&&s.t===0){s.alert=s.clock;s.direction=0;s.gather=false;s.awake=now+(s.idle?5500:16000);label(s)}
    }
    const blend=quiet?1:1-Math.exp(-dt*17);
    s.yaw=mix(s.yaw,s.aimYaw,blend);s.pitch=mix(s.pitch,s.aimPitch,blend);
    s.lookX=mix(s.lookX,(s.pointerX-.5)*2,blend*.68);
    s.lookY=mix(s.lookY,(s.pointerY-.5)*2,blend*.68);
    s.relay.advance(scaled);
    if(!s.touch.advance(scaled)&&(s.reading||s.settling))s.reader.advance(scaled);
    draw(s);
    // A held sheet is a static pose. The next pointer event will wake it.
    if(s.grasp?.hold&&s.style==='paper')return;
    const settling=(s.port&&!s.port.wait)||s.touch.busy||s.pet?.busy||s.settling||rotating(s);
    // At rest the object stays interactive, without an endless drawing loop.
    if(!settling&&canBreathe(s)){breathe(s,now);return}
    if(!settling&&s.pet&&s.stage.dataset.dream==='asleep'&&!document.hasFocus()){planRest(s);return}
    if(!s.paused&&(s.drag||s.direction||s.entry<1||settling||(!quiet&&now<s.awake&&(Studio.prefs.ambient||now<s.pointerUntil)))){
      s.frame=requestAnimationFrame(s.next);
    }else planRest(s);
  }
  function run(s){
    stopBreathing(s);
    if(s.transport?.held)return;
    if(s.paused||s.desk){if(!s.parked)planRest(s);return}
    if(s===current&&s.parked&&!s.paused&&!document.hidden&&!rearm(s))return;
    clearTimeout(s.restTimer);
    if(s.frame)cancelAnimationFrame(s.frame);
    s.prev=0;s.last=performance.now();s.samples=0;
    if(s===current&&s.scene&&!s.paused&&!document.hidden&&!s.waiting)s.frame=requestAnimationFrame(s.next);
  }
  function wake(s){
    if(document.hidden||s.paused||s.desk||Studio.quiet())return;
    s.pet?.awaken();s.alert=s.clock;s.pointerUntil=Math.max(s.pointerUntil,performance.now()+520);s.awake=performance.now()+16000;
    if(!s.frame)run(s);
  }
  function listen(s,obj,what,fn,capture=false){obj.addEventListener(what,fn,{capture,signal:s.abort.signal})}
  async function compare(s,by){
    if(s!==current||s.changing||s.grasp||s.links?.dragging||s.port||s.entry<1||Studio.quiet()||(s.direction&&!s.paused))return;
    s.changing=true;
    try{
      const [style,,palette,theme]=typeof by==='string'?Studio.definition(by):Studio.neighbour(by,s.reading);
      const anchor=s.paused?{t:s.t,gather:s.gather,clock:s.clock,mono:s.mono}:null;
      const ticket=s.reading?await s.relay.depart():null;
      if(s!==current||s.reading&&!ticket)return;
      await Studio.change({style,palette,theme},true,{anchor,stage:s.stage,ticket});
      if(s===current&&ticket)s.relay.back();
    }finally{s.changing=false}
  }
  function monochrome(s,enabled){
    s.mono=!!enabled;
    s.monoButton.setAttribute('aria-pressed',String(s.mono));
    s.stage.dataset.labMono=s.wall.dataset.labMono=s.mono?'yes':'no';
  }
  function controls(s,b){
    const returning=()=>s.direction||s.entry<1||s.paused?finish():toggle();
    const fixed=s.landings.filter(d=>d.pinned).length;
    const count=h('span',{class:'lab-counter'});
    s.refreshCount=()=>count.textContent=fixed?
      L('展示 '+s.landings.length+' 張 · 已固定 '+fixed+' 張',s.landings.length+' on display · '+fixed+' pinned'):
      L('可見 '+s.visible.length+' 張，共 '+S.cards.length+' 張',s.visible.length+' visible of '+S.cards.length);
    s.refreshCount();
    s.control=h('button',{type:'button',class:'lab-button lab-action',onclick:returning});
    s.inspect=h('button',{type:'button',class:'lab-mini lab-inspect',title:L('檢視動畫進度 · P','Inspect the motion · P'),onclick:()=>inspect(s)});
    s.note=h('span',{class:'lab-note'});
    s.path=h('button',{type:'button',class:'lab-path',onclick:()=>{
      s.gather=!s.gather;s.direction=s.gather?-1:1;label(s);draw(s);
    }});
    s.slider=h('input',{type:'range',min:'0',max:'1000',step:'1','aria-label':L('動畫進度','Animation progress'),
      oninput:e=>seek(s,e.target.valueAsNumber/1000)});
    s.readout=h('output',{'aria-hidden':'true'});
    const monoTitle=L('灰階比較','Compare in grayscale')+' · G';
    s.monoButton=h('button',{type:'button',class:'lab-mono',title:monoTitle,'aria-label':monoTitle,
      onclick:()=>monochrome(s,!s.mono)},h('span',{'aria-hidden':'true'}));
    s.review=h('div',{class:'lab-review',hidden:true},s.path,s.monoButton,s.slider,s.readout,
      h('button',{type:'button',class:'lab-play',onclick:()=>resume(s)},L('播放','Play')),
      h('button',{type:'button',class:'lab-stop',title:L('回到工作牆 · Esc','Return to wall · Esc'),
        'aria-label':L('回到工作牆','Return to wall'),onclick:finish},icon('close',14)));
    if(Studio.prefs.stats)s.stats=h('output',{class:'lab-stats',text:'– FPS   ·   '+qualityLabel(s.quality)});
    s.back=h('div',{class:'lab-stage-bg'});
    const changeButton=by=>{
      const prev=by<0;
      const name=Studio.neighbour(by)[1],action=prev?L('上一個主題','Previous theme'):L('下一個主題','Next theme');
      const label=action+' · '+name;
      return h('button',{class:prev?'lab-prev-style':'lab-next-style',type:'button',
        'aria-label':label,title:label+'  ·  '+(prev?'Page Up':'Page Down'),onclick:()=>compare(s,by)},Studio.mark(prev?'prev':'next',15));
    };
    s.prevStyle=changeButton(-1);s.nextStyle=changeButton(1);
    const pick=h('div',{class:'lab-scene-pick'},s.prevStyle,h('strong',{text:Studio.definition(S.style)[1]}),s.nextStyle);
    s.heading=h('div',{class:'lab-stage-top'},pick,s.overhang&&!s.idle?Pins.control(true):null,count,s.stats);
    s.reader=makeReader(s,b,{finish,play:toggle,wake,label,run});
    s.bottom=h('div',{class:'lab-stage-bottom'},s.note,s.reader.button,s.inspect,s.control);
    s.stage=h('section',{id:'lab-stage',tabindex:'-1','aria-label':Studio.definition(S.style)[1]+' 3D'},
      s.back,s.canvas,s.heading,s.bottom,s.review,s.reader.bar);
    s.bounds=b;position(s,b);
    if(s.overhang){
      s.stage.dataset.short='yes';
      if(!s.idle){
        const exit=L('回到工作牆','Return to wall');
        s.stage.append(h('button',{type:'button',class:'lab-compact-exit','aria-label':exit,
          title:exit+' · Esc',onclick:finish},icon('close',15)));
      }
      listen(s,document,'focusin',e=>{
        if(current===s&&s.shown&&e.target.closest('#wall')&&!s.changing&&!e.target.closest('#lab-open,#lab-quick,.wall-head button,.tt-strip'))Bridge.show(leave('tools'));
      });
    }
    if(s.idle)s.stage.dataset.idle='yes';
    if(s.style==='dragon')s.pet=makeMochi(s,{run,label});
    if(s.style==='viridian'){
      s.links=makeThreads(s,s.reader.select,()=>wake(s));
      s.stage.append(s.links.region);
    }
    s.touch=makeTouch(s,b,{wake,label,run});s.relay=makeRelay(s,b,{run,label,compare});
    s.transport=makeTransport(s,b,{draw,run,label});
    monochrome(s,s.mono);label(s);
    // Keep the stage through touchstart. A tap can otherwise be retargeted
    // as a compatibility click on an unrelated card after the canvas goes
    // away. Cancel only this tap, never the next genuine wall interaction.
    listen(s,s.stage,'touchstart',e=>{
      if(!s.idle&&e.target!==s.canvas)return;
      if(e.cancelable)e.preventDefault();
      if(s.idle)finish();
    });
    // The stage retains pointer capture across a still-to-WebGL swap.
    listen(s,s.stage,'pointerdown',e=>{
      if(s.idle||e.target!==s.canvas||!e.isPrimary||e.button!==0||s.paused)return;
      if(s.changing||s.port||!rearm(s))return;
      if(s.transport.down(e))return;
      s.drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw:s.aimYaw,pitch:s.aimPitch,moved:false};
      s.touch.down(e,s.drag);
      if(s.pet&&!Studio.quiet())s.pet.press(!s.drag.owner&&!s.direction?s.scene.contact(e.clientX-b.left,e.clientY-b.top):null);
      s.stage.setPointerCapture(e.pointerId);run(s);
    });
    listen(s,s.stage,'pointermove',e=>{
      if(s.idle||s.paused||(!s.drag&&e.target!==s.canvas))return;
      if(s.transport.move(e))return;
      s.pointerX=clamp((e.clientX-b.left)/b.width);s.pointerY=1-clamp((e.clientY-b.top)/b.height);
      wake(s);
      if(!s.drag){s.reader.move(e);s.touch.hover(e);return}
      if(!e.isPrimary)return;
      const dx=e.clientX-s.drag.x,dy=e.clientY-s.drag.y;
      if(Math.hypot(dx,dy)>5)s.drag.moved=true;
      if(s.touch.move(e,s.drag))return;
      if(!s.reading&&!s.direction&&s.entry===1){
        s.aimYaw=s.drag.yaw+dx*4.4/Math.min(b.width,660);
        s.aimPitch=clamp(s.drag.pitch+dy*3.2/b.height,-1.38,.86);
      }
    });
    listen(s,s.stage,'pointerup',e=>{
      if(!s.drag||!e.isPrimary||s.transport.end(e))return;
      const drag=s.drag;s.drag=null;
      if(!s.touch.up(e,drag))s.reader.tap(e,drag);
    });
    const cancel=e=>{
      if(!s.drag||s.drag.id!==e.pointerId||s.transport.end(e,true))return;
      const drag=s.drag;s.drag=null;s.touch.up(e,drag,true);
    };
    listen(s,s.stage,'lostpointercapture',cancel);
    listen(s,s.stage,'pointercancel',cancel);
    listen(s,window,'blur',()=>{if(s.drag)cancel({pointerId:s.drag.id,timeStamp:performance.now()})});
    listen(s,s.stage,'pointerleave',()=>{if(!s.idle&&!s.drag&&!s.paused){s.pointerX=s.pointerY=.5;s.touch.hover(null);delete s.stage.dataset.pick;if(!s.pet)wake(s)}});
    listen(s,s.stage,'webglcontextlost',e=>{if(e.target===s.canvas&&!s.parked){e.preventDefault();failure(s,'context lost')}},true);
    document.body.append(s.stage);
  }
  async function start(auto=false,present=false,waiting=false,anchor=null,idle=false,ticket=null,rebuild=null){
    if(current||S.route!=='wall'||(!S.cards.length&&!Pins.count())||Studio.prefs.quality==='flat'||((auto||idle)&&Studio.quiet())||document.hidden)return;
    const wall=$('wall-scroll');
    if(!room(wall)){
      if(!idle&&!auto)toast(L('視窗太小，請稍微拉高或加寬再開啟 3D。','Enlarge the window a little to open 3D.'));
      return;
    }
    if(!rebuild)Bridge.cancel();
    Studio.clearTilt();Ink.stop();
    // A quick search or a route animation can leave temporarily invisible cells.
    // Finish only result animations. Other forms and focus retain their state.
    if(typeof endWallMotion==='function')endWallMotion();
    const adaptive=Studio.prefs.quality==='auto';
    const constrained=(navigator.hardwareConcurrency||8)<6||(navigator.deviceMemory||8)<4;
    const initial=adaptive?(learnedQuality||(constrained?'mid':'high')):Studio.prefs.quality;
    const s=current={wall,auto,idle,ticket,abort:new AbortController(),shown:false,frame:0,quality:initial,autoQuality:adaptive,day:!isDark(),
      style:S.style,direction:present||Studio.quiet()?0:auto?1:-1,t:auto||present||Studio.quiet()?0:1,clock:0,yaw:0,pitch:0,aimYaw:0,aimPitch:0,
      slow:0,samples:0,shouldPaint:makePaintClock(),pointerX:.5,pointerY:.5,lookX:0,lookY:0,prev:0,drag:null,
      entry:(auto||present)&&!Studio.quiet()?0:1,gather:!auto&&!present&&!Studio.quiet(),waiting,
      lengths:durations[S.style]||durations.standard,paused:false,awake:performance.now()+16000,pointerUntil:0};
    if(rebuild)s.entry=1;
    if(anchor){
      s.paused=true;s.entry=1;s.t=clamp(anchor.t);s.clock=anchor.clock;
      s.gather=!!anchor.gather;s.direction=s.gather?-1:1;s.mono=!!anchor.mono;
    }
    Studio.updateButtons();
    $('lab-space')?.setAttribute('aria-busy','true');
    listen(s,window,'resize',finish);
    // Re-anchoring the last row after a theme change can dispatch its scroll
    // after the new stage is already mounted. Only an actual displacement
    // from this scene's wall coordinates invalidates the measured landings.
    s.originY=wall.scrollTop;s.originX=wall.scrollLeft;
    listen(s,wall,'scroll',()=>{
      if(wall.scrollTop!==s.originY||wall.scrollLeft!==s.originX)finish();
    });
    listen(s,window,'pagehide',finish);
    if(s.style==='dragon'){
      listen(s,window,'blur',()=>{if(s.breathing)planRest(s)});
      listen(s,window,'focus',()=>{
        if(s.stage?.dataset.dream==='asleep'&&!s.frame&&!s.breathing&&!s.desk&&!document.hidden)run(s);
      });
    }
    listen(s,document,'visibilitychange',()=>{
      clearTimeout(s.hideTimer);
      if(!document.hidden){run(s);return}
      stopBreathing(s);cancelAnimationFrame(s.frame);s.frame=0;
      if(s.auto||s.idle)finish();else s.hideTimer=setTimeout(()=>{
        if(s!==current||!document.hidden)return;
        if(s.pet&&s.stage?.dataset.dream==='asleep'){
          // Release GPU resources while hidden. No offscreen render or copy.
          // Rebuild the same pose when visible, with no elapsed wall time.
          if(!s.parked){s.parked=true;s.stage.dataset.rest='yes';release(s);s.gl=null}
        }else finish();
      },30000);
    });
    if(idle)listen(s,document,'pointermove',e=>{
      if(!e.isPrimary||e.pointerType==='touch'||e.buttons||(!e.movementX&&!e.movementY))return;
      // Filter small back-and-forth sensor noise without adding a wake timer.
      s.idleX=(s.idleX||0)+e.movementX;s.idleY=(s.idleY||0)+e.movementY;
      if(Math.hypot(s.idleX,s.idleY)>=4){
        if(s.pet){
          const box=s.stage.getBoundingClientRect();
          s.pointerX=clamp((e.clientX-box.left)/s.width);s.pointerY=1-clamp((e.clientY-box.top)/s.height);
        }
        unfoldIdle(s);
      }
    },true);
    listen(s,document,'pointerdown',e=>{
      // Preserve native clicks outside the stage. The wall button handles its
      // own click at pointerup, so releasing it cannot start a second gather.
      if(s.idle&&e.pointerType==='touch'&&e.target.closest('#lab-stage'))return;
      if(s.desk||e.target.closest('#lab-pin-board,#lab-dialog,#lab-desk,#lab-compare,#lab-tool-list,#lab-tool-settings,.tt-strip'))return;
      if(!s.idle&&e.target.closest('#detail .detail-close,#rail button,#lab-menu,#lab-open,#lab-shade,.wall-head button'))return;
      if(!e.target.closest(s.idle?'#lab-space':'#lab-stage,#lab-space,#lab-quick'))Bridge.show(leave('tools'));
    },true);
    document.addEventListener('wheel',e=>{
      if(s.desk||e.target.closest('#lab-desk'))return;
      const over=e.target.closest('#lab-stage');
      if(!over&&!s.idle)return;
      if(over&&e.target.closest('.lab-destinations,.lab-clues,.lab-proof'))return;
      if(over&&!s.auto&&!s.idle){
        // Keep intentional browser zoom available. Plain wheels and horizontal
        // trackpad gestures must not scroll or expose the wall behind the stage.
        if(e.cancelable&&!e.ctrlKey&&!e.metaKey)e.preventDefault();
        return;
      }
      finish();
      if(over&&!e.ctrlKey&&!e.metaKey)wall.scrollBy(0,e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?wall.clientHeight:1));
    },{capture:true,passive:false,signal:s.abort.signal});
    listen(s,document,'keydown',e=>{
      if(s.desk||e.target.closest('#lab-pin-board,#lab-dialog,#lab-desk,#lab-tool-list,#lab-tool-settings'))return;
      // Let the normal wall shortcut focus search. Cancel the queued greeting
      // first so an automatic card cannot take the caret back after a pause.
      if((e.ctrlKey||e.metaKey)&&!e.isComposing&&e.keyCode!==229&&/^[kf]$/i.test(e.key)&&
         !S.offline&&!$('layer').querySelector('.scrim')&&!s.port?.proof){finish();return}
      if(e.target.closest('.tt-strip')&&e.key!=='Escape')return;
      if(!s.idle&&e.target.closest('#detail .detail-close,#rail button,#lab-open,.wall-head button')&&['Enter',' '].includes(e.key))return;
      if(s.relay?.key(e)){e.preventDefault();e.stopImmediatePropagation();return}
      if(s.port?.proof)return;
      if(e.key==='Escape'){
        // Nested readers and the open inspector dismiss before the model.
        if(!s.idle&&!s.auto&&(S.detailId||S.detailPending||$('layer').children.length))return;
        if(!e.repeat)finish();
        e.preventDefault();e.stopImmediatePropagation();return;
      }
      if(s.idle){
        // A focused toolbar button maps Enter and Space to a native click.
        // Consume that one activation before restoring its 3D action.
        if((e.key==='Enter'||e.key===' ')&&e.target.closest('#lab-space'))e.preventDefault();
        finish();return;
      }
      if(s.transport?.held){e.preventDefault();e.stopImmediatePropagation();return}
      if(s.transport?.ready&&e.key.toLowerCase()==='r'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&e.target.closest('#lab-stage,#lab-space')){
        e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)s.transport.reverse();return;
      }
      if(s.reader?.key(e)){e.preventDefault();e.stopImmediatePropagation();return}
      if(e.target.closest('#lab-stage,#lab-space')&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&e.key.toLowerCase()==='p'){
        e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)s.paused?resume(s):inspect(s);return;
      }
      if(e.target.closest('#lab-stage')&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&(e.key==='PageDown'||e.key==='PageUp')){
        e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)compare(s,e.key==='PageDown'?1:-1);return;
      }
      if(s.paused&&e.target.closest('#lab-stage')&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&e.key.toLowerCase()==='g'){
        e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)monochrome(s,!s.mono);return;
      }
      if(s.paused&&e.target===s.slider&&['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Home','End'].includes(e.key)){
        e.stopImmediatePropagation();return;
      }
      if(e.target.closest('#lab-stage')&&e.key.startsWith('Arrow')&&!s.direction&&s.entry===1){
        e.stopImmediatePropagation();e.preventDefault();
        s.aimYaw+=e.key==='ArrowLeft'?-.25:e.key==='ArrowRight'?.25:0;
        s.aimPitch=clamp(s.aimPitch+(e.key==='ArrowUp'?-.2:e.key==='ArrowDown'?.2:0),-1.38,.86);
        run(s);return;
      }
      if(!e.target.closest('#lab-stage,#lab-space,#lab-quick')&&e.key!=='Tab'&&!(e.altKey&&e.key.toLowerCase()==='t'&&!S.overview?.lab_tools))Bridge.show(leave('tools'));
    },true);
    try{
      const abyss=S.style==='reload';
      await Promise.all([library('three.min.js'),library('places.js'),library('living.js')]);
      if(current!==s)return;
      if(abyss)await library('abyss.js');
      else await Promise.all([library('bindery.js'),library('choreography.js'),library('carriers.js'),library(s.style==='paper'?'ledger.js':s.style==='dragon'?'dragon.js':'objects.js')]);
      if(current!==s)return;
      if($('grid')?.querySelector('.card[aria-busy=true]')){
        const hydrated=await WallPages.ready();
        if(current!==s)return;
        if(!hydrated){finish();return}
      }
      // At launch, wait briefly for this wall's thumbnails, never for whole files.
      if(auto){
        const loading=[...$('grid').querySelectorAll('.card .cover-img')].slice(0,12).filter(img=>!img.complete);
        if(loading.length)await Promise.race([Promise.allSettled(loading.map(img=>img.decode())),new Promise(r=>setTimeout(r,110))]);
      }
      // A preview is built under the closed aperture. Publish the first
      // draw before Passage opens it. No document screenshot is needed.
      if(!present)await new Promise(requestAnimationFrame);
      if(current!==s)return;
      // A prompt, focus change or selection may have arrived while a lazy
      // script was loading. It takes precedence over unattended presentation.
      if(!wall.isConnected||!room(wall)||(idle&&!WallIdle.canShow())){finish();return}
      s.pins=rebuild?.pins||await Pins.records(null,s.abort.signal);
      if(current!==s)return;
      let b=measure(s);
      if(!s.landings.length){finish();return}
      s.h0=wall.clientHeight;s.w0=wall.clientWidth;
      await Prints.ready(s);
      if(current!==s)return;
      if(s.refit&&wall.isConnected){
        b=measure(s);s.h0=wall.clientHeight;s.w0=wall.clientWidth;
        if(!s.landings.length){finish();return}
      }
      if(!wall.isConnected||s.h0!==wall.clientHeight||s.w0!==wall.clientWidth||
         s.visible.some(d=>!d.node.isConnected)||idle&&!WallIdle.canShow()){finish();return}
      s.canvas=context(s);
      s.images=s.landings.map((d,i)=>Prints.plate(s,d,i,d.node?snapshot(d,initial):null));
      controls(s,b);
      if(rebuild?.id&&!Studio.quiet()){
        const pick=Math.max(0,s.landings.findIndex(d=>d.id===rebuild.id));
        s.reading=true;s.reader.bind(pick);s.t=s.fold;s.turn=s.turnGoal;
        s.hand[pick]=1;s.lift=1;s.reader.remember();label(s);
      }else if(ticket?.wall){
        const index=s.landings.findIndex(d=>d.id===ticket.id);
        if(index===-1){finish();return}
        s.boarding=true;s.reading=true;s.reader.bind(index);s.turn=s.turnGoal;
        s.stage.dataset.reading='opening';label(s);
      }else if(ticket&&!s.relay.arrive()){finish();return}
      s.scene=buildScene(s);
      $('lab-space')?.removeAttribute('aria-busy');
      WallIdle.started();s.shown=true;
      if(idle&&wall.contains(document.activeElement))s.returnFocus=document.activeElement;
      wall.classList.add('lab-borrowed');wall.inert=true;
      if(!auto&&!idle){
        s.returnFocus=(ticket&&s.landings[s.choice].node)||Toolbox.visible('space');(s.paused?s.slider:s.reading?s.stage:s.control).focus({preventScroll:true});
      }
      s.next=now=>{try{frame(s,now)}catch(e){failure(s,e)}};
      draw(s);
      s.check=s.last=performance.now();run(s);
    }catch(e){failure(s,e)}
  }
  function reveal(){
    const s=current;
    if(s?.waiting){s.waiting=false;s.check=performance.now();label(s);run(s)}
  }
  function handle(node){
    if(current||!node?.isConnected||S.route!=='wall'||S.detailId||S.draft||Studio.quiet()||Studio.prefs.quality==='flat')return;
    const id=node.dataset.id,ix=node.archiveIndex;
    if(!id||S.cards[ix]?.id!==id)return;
    if(!Windowed.keep(ix,id))return;
    return start(false,false,false,null,false,{wall:true,id,ix});
  }
  // A comparison has its own modal focus. The same 3D pose is available
  // again on dismissal, even after its WebGL allocation has been parked.
  function holdDesk(){
    const s=current;if(!s)return null;
    if(s.idle||s.auto){finish();return null}
    if(!s.shown||s.grasp||s.port||s.changing||s.links?.dragging||s.drag)return {blocked:true};
    s.desk=true;cancelAnimationFrame(s.frame);s.frame=0;
    if(!s.parked)planRest(s);
    return {stage:s,release(){
      s.desk=false;
      if(s!==current||s.paused||document.hidden)return;
      s.alert=s.clock;s.awake=performance.now()+9000;run(s);
    }};
  }
  function shortcuts(){
    const s=current;
    if(s&&(s.grasp||s.port||s.changing||s.links?.dragging))return;
    if(s?.idle||s&&!s.shown)finish();
    return Pins.manage(current);
  }
  async function reseat(s,pins){
    if(current!==s||!s.shown||s.changing)return;
    const id=s.reading?s.landings[s.choice].id:null;
    // Keep the modal open until the newly composed scene has a first frame.
    const move=leave('pins');
    try{await start(false,true,false,null,false,null,{id,pins})}
    finally{Bridge.show(move)}
    const next=current;
    if(next?.shown)requestAnimationFrame(()=>{
      if(current===next&&!$('lab-pin-board'))(next.reading?next.reader.card:next.control).focus({preventScroll:true});
    });
  }
  return {active:()=>!!current,holdDesk,shortcuts,reseat,finish,detailClosed,beforeResults,leave,start,toggle,reveal,handle,room,
    stow:()=>start(false,false,false,null,true),leaveIdle:()=>{if(current?.idle)finish()}};
})();
