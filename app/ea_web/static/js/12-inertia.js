/* Manual transport on the actual 3D score. A turn travels back along the
   same trajectory. The other score only starts at a shared endpoint. */
'use strict';
function makeTransport(s,b,{draw,run,label}){
  const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(n,b));
  // response (1/s), throw horizon, travel per viewport, snap point
  const [rate,coast,span,snap]=({
    paper:[15,.158,.52,.547],standard:[21,.114,.49,.511],slash:[32,.159,.43,.398],
    phantom:[25,.131,.434,.407],reload:[10.6,.234,.593,.477],revival:[28,.089,.417,.495],
    viridian:[11.1,.117,.612,.544],neko:[15.2,.175,.541,.443],cyberpunk:[30,.074,.515,.527],
    dragon:[13.9,.193,.522,.468]
  })[s.style];
  const gate=()=>!s.paused&&!s.idle&&!s.desk&&!s.grasp&&!s.reading&&!s.settling&&!s.boarding&&s.direction&&
    !s.port&&!s.changing&&!s.waiting&&s.entry===1&&!Studio.quiet();
  const msg=L('反向 · R','Reverse · R');
  const turn=h('button',{class:'lab-mini lab-reverse',title:msg,'aria-label':msg,type:'button',hidden:true,
    'aria-keyshortcuts':'R',onclick:reverse},Studio.mark('reopen',15),h('span',{text:L('反向','Reverse')}));
  s.bottom.insertBefore(turn,s.inspect);
  const dot=h('i'),value=h('b');
  const hint=h('output',{class:'lab-transport',hidden:true,'aria-live':'off'},
    Studio.mark('cube',17),h('span',{},dot),value,Studio.mark('flat',17));
  s.stage.append(hint);
  let grab=null,v=null,raf=0;
  const memory=s.landings.map(()=>({x:0,y:0,tx:0,ty:0,t:null}));
  function sync(){
    turn.hidden=!gate();
    if(!turn.hidden&&!grab)s.note.textContent=L('按住停格 · 拖動進度 · R 反向','Hold to pause · Drag to scrub · R reverses');
    if(!s.direction||s.reading)v=null;
  }
  function sample(){
    if(grab||!s.scene||!s.direction)return;
    // Keep a tangent for each visible carrier. No second scene render.
    const centers=s.scene.centers;
    for(let i=0;i<centers.length;i++){
      const p=centers[i],m=memory[i];if(!m||!Number.isFinite(p.x+p.y))continue;
      const dt=m.t===null?0:s.t-m.t;
      if(Math.abs(dt)>.0005&&Math.abs(dt)<.061){m.tx=(p.x-m.x)/dt;m.ty=-(p.y-m.y)/dt}
      else if(Math.abs(dt)>=.061)m.tx=m.ty=0;
      m.x=p.x;m.y=p.y;m.t=s.t;
    }
  }
  function axis(e){
    const x=e.clientX-b.left-s.width/2,y=e.clientY-b.top-s.height/2;
    let distance=Infinity,nearest=null;
    for(const m of memory){
      if(m.t===null)continue;
      const d=Math.hypot(m.x-x,-m.y-y);
      if(d<distance){nearest=m;distance=d}
    }
    const l=nearest?Math.hypot(nearest.tx,nearest.ty):0;
    if(l>70&&distance<Math.min(94,s.width*.095)&&s.t>.23&&s.t<.922)return [nearest.tx/l,nearest.ty/l];
    return [1,0];
  }
  function show(){
    hint.hidden=false;
    const top=grab.y>b.top+s.height*.48;
    hint.dataset.anchor=top?'top':'bottom';
    hint.style.setProperty('--where',(s.t*100).toFixed(2)+'%');
    value.textContent=Math.round(s.t*100)+'%';
  }
  function down(e){
    if(!gate()||grab)return false;
    const [a,c]=axis(e);
    cancelAnimationFrame(s.frame);s.frame=0;
    grab={x:e.clientX,y:e.clientY,id:e.pointerId,a,c,start:s.t,chosen:false,
      travel:Math.max(115,Math.min(487,Math.min(s.width,s.height*1.67)*span)),
      changed:e.timeStamp,at:e.timeStamp,velocity:0};
    s.stage.dataset.held='yes';s.auto=false;s.drag={id:e.pointerId,transport:true};
    s.stage.setPointerCapture(e.pointerId);show();
    return true;
  }
  function flush(){
    cancelAnimationFrame(raf);raf=0;
    if(!grab||!s.stage.isConnected)return;
    draw(s);show();
  }
  function move(e){
    if(!grab||grab.id!==e.pointerId)return false;
    const g=grab;
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    const stroke=Math.hypot(dx,dy);
    if(!g.chosen){
      if(stroke<5)return true;
      // Horizontal input always follows the labelled rail. Else a drag
      // along a card's own motion follows its projected tangent.
      if(Math.abs(dx)>1.41*Math.abs(dy)){g.a=1;g.c=0}
      else if(Math.abs(dx*g.a+dy*g.c)<.512*stroke){g.a=0;g.c=-1}
      g.chosen=true;
    }
    const t=clamp(g.start+(dx*g.a+dy*g.c)/g.travel);
    if(t!==s.t){
      const dt=clamp((e.timeStamp-g.changed)*.001,.006,.156);
      const u=clamp((t-s.t)/dt,-3.8,3.8);
      g.velocity+=(u-g.velocity)*(1-Math.exp(-dt*28));
      g.changed=e.timeStamp;s.t=t;
      if(!raf)raf=requestAnimationFrame(flush);
    }
    return true;
  }
  function end(e,cancel=false){
    if(!grab||grab.id!==e.pointerId)return false;
    if(!cancel)move(e);
    if(raf)flush();
    const g=grab,dt=Math.max(0,(e.timeStamp-g.changed)*.001);
    grab=null;s.drag=null;hint.hidden=true;delete s.stage.dataset.held;
    const velocity=g.velocity*Math.exp(-dt*14)/Number(Studio.prefs.speed);
    if(!cancel){
      if(g.chosen){
        const threshold=snap-.042*s.direction;
        s.direction=Math.abs(velocity)>.66&&s.t>.036&&s.t<.964?Math.sign(velocity):s.t+velocity*coast>threshold?1:-1;
      }else if(e.timeStamp-g.at<265)s.direction*=-1;
    }
    v=cancel||!g.chosen?0:clamp(velocity,-1.33,1.33);
    s.awake=performance.now()+16000;
    label(s);run(s);return true;
  }
  function reverse(){
    if(!gate()||grab)return;
    if(v===null)v=s.direction/s.lengths[s.gather?2:1];
    s.auto=false;s.direction*=-1;
    label(s);if(!s.frame)run(s);
  }
  function advance(dt,target){
    if(v===null)return dt*target;
    // Analytic integration of velocity relaxing to the live playback
    // speed. Same braking distance on a slow laptop and a 144 Hz panel.
    const decay=Math.exp(-rate*dt);
    const delta=target*dt+(v-target)*(1-decay)/rate;
    v=target+(v-target)*decay;
    if(Math.abs(v-target)<.001)v=null;
    return delta;
  }
  s.abort.signal.addEventListener('abort',()=>{cancelAnimationFrame(raf);grab=null;v=null},{once:true});
  return {sync,sample,down,move,end,advance,reverse,get held(){return !!grab},get ready(){return !!gate()}};
}
