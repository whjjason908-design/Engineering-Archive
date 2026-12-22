/* Lab 08 · The viewer owns the pointer. Picking, projection and grip physics
   all use CSS pixels. No dependence on the resolution of the render target. */
'use strict';
const handScores=Object.freeze({
    standard:['向上抽出分頁籤','Pull a tab up',20,.84,.54,.67],
    slash:['沿斜軌向右上切','Slice along a rail',28,.87,.38,.79],
    phantom:['拉出周圍的分鏡','Tear out a panel',23,.72,.42,.83],
    reload:['撥動發光的水面','Sweep the glass',12,.75,.38,.93],
    revival:['轉動電視旋鈕','Turn a dial',24,.94,.48,.69],
    viridian:['拉開兩側紅扣翻找','Pull a red clasp to browse',15,.81,.54,.86],
    neko:['點面罩擊掌，拉星星接卡','Tap the visor for a high five or pull a star',17,.67,.35,.78],
    cyberpunk:['轉動鏡頭外圈','Turn the lens ring',30,.98,.5,.82],
    paper:['從右下角向左翻','Turn the bottom corner',14.4,.81,.57,1.16],
    dragon:['把星泡送到小手上','Bring a bubble to the paws',15,.81,.55,1]
  });
function makeTouch(s,b,{wake,label,run}){
  const {style,width:w,height,landings}=s,n=landings.length;
  const min=Math.min(w,height),range=Math.max(78,Math.min(241,min*.306));
  const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
  const smooth=v=>v*v*(3-2*v);
  const mod=i=>(i+n)%n;
  const [zh,en,rigidity,loss,threshold,reach]=handScores[style];
  const hint=L(zh,en),cue=h('div',{class:'lab-grip','aria-hidden':'true'});
  const rangeMark=h('i',{class:'lab-grip-tick'}),rim=h('span',{class:'lab-grip-rim'},rangeMark);
  const glint=h('i',{class:'lab-grip-center'});
  cue.append(rim,glint);cue.hidden=true;
  s.stage.append(cue);
  const enabled=()=>!s.idle&&!s.paused&&!s.waiting&&!s.direction&&s.entry===1&&!s.changing&&!s.port&&!Studio.quiet();
  const turnable=style==='revival'||style==='cyberpunk';
  let hover=null,offered=-1,seen=false;
  function nearest(x,y){
    const p=s.scene?.places;
    if(!p)return null;
    const i=p.hit(x,y);
    if(i===-2)return null;
    if(s.reading&&!s.grasp){
      const tab=p.grips.find(d=>d.kind==='index'&&d.active&&Math.hypot(x-d.points[0],y-d.points[1])<=d.r);
      if(tab)return tab;
      if(i<0)return null;
      const face=p.areas[i],a=face.points;
      return {i,kind:'leaf',points:[(a[0]+a[4])*.5,(a[1]+a[5])*.5],r:Math.max(16,Math.hypot(a[0]-a[4],a[1]-a[5])*.5)};
    }
    let at=null,dist=Infinity;
    for(const d of p.grips){
      if(!d.active)continue;
      const r=Math.hypot(d.points[0]-x,d.points[1]-y)/d.r;
      if((r<=1||p.covers(d,x,y))&&r<dist){at=d;dist=r}
    }
    if(at)return at;
    if(i>=0)return p.areas[i];
    for(const d of p.areas){
      if(!d.active||!d.r)continue;
      const r=Math.hypot(d.points[0]-x,d.points[1]-y)/Math.max(21,d.r*1.22);
      if(r<=1&&r<dist){at=d;dist=r}
    }
    return at;
  }
  function down(e,drag){
    if(!enabled())return;
    const x=e.clientX-b.left,y=e.clientY-b.top,a=nearest(x,y);
    if(s.grasp){
      // Re-grab a moving sheet without snapping it to either end.
      const g=s.grasp;
      if(g.hold)return;
      g.hold=true;g.origin=g.value;g.startX=x;g.startY=y;g.velocity=0;
      g.old=e.timeStamp;g.regrip=true;g.winding=0;g.startForce=g.force;
      drag.owner=g;drag.moved=true;return;
    }
    if(!a)return;
    const i=a.kind==='corner'||a.pile?.includes(s.marked)?s.preferred??a.i:a.i;
    const center=style==='cyberpunk'?s.scene.places.grips.filter(d=>d.active):[];
    const cx=center.length?center.reduce((x,d)=>x+d.points[0],0)/center.length:a.points[0];
    const cy=center.length?center.reduce((y,d)=>y+d.points[1],0)/center.length:a.points[1];
    drag.hit=i;
    drag.owner={i,kind:a.kind||style,startX:x,startY:y,pinX:x,pinY:y,x,y,
      dx:a.points[0]-x,dy:a.points[1]-y,
      cx,cy,rad:Math.max(a.r,Math.hypot(x-cx,y-cy)),angle:Math.atan2(y-cy,x-cx),winding:0,
      old:e.timeStamp,hold:true,origin:0,value:0,force:0,velocity:0,speedX:0,speedY:0,
      turn:0,step:i,home:i,phase:0,time:s.clock,leaf:s.reading,from:s.choice,seed:s.turn,
      side:x>w*.5?1:-1,amount:0,dragX:0,dragY:0,impact:0};
  }
  function take(g){
    s.grasp=g;s.auto=false;s.gather=false;
    const turns=2*Math.PI*Math.round(s.yaw/(2*Math.PI));
    s.yaw-=turns;s.aimYaw-=turns;
    seen=true;hover=null;
    if(!g.leaf){
      s.reading=true;
      s.reader.bind(g.i);s.turn=s.turnGoal;
      s.stage.dataset.reading='opening';
    }
    s.stage.dataset.grasp=g.kind;
    ArchiveSound.hit(s,'lift',g.i,g.leaf?.58:.95);
    label(s);
  }
  function wind(g,x,y,dx,dy,len){
    const a=Math.atan2(y-g.cy,x-g.cx),r=Math.hypot(x-g.cx,y-g.cy);
    const delta=a-g.angle;
    const travel=Math.atan2(Math.sin(delta),Math.cos(delta));
    if(Math.min(r,Math.hypot(g.x-g.cx,g.y-g.cy))>7&&Math.abs(travel)<2.57)g.winding+=travel;
    g.angle=a;
    const lever=style==='revival'?1.89:1.62;
    const linear=(dx-dy*.77)/len;
    g.turn=Math.abs(g.winding)>.27||Math.abs(g.winding)>Math.abs(linear)*lever?g.winding:linear*lever;
    const v=Math.max(Math.abs(g.turn)/lever,Math.hypot(dx,dy)/len*.88);
    if(style==='revival'){
      const delta=Math.trunc(g.turn/.606);
      const i=mod(g.home+delta%n);
      if(g.i!==i){g.i=i;g.impact=s.clock;s.reader.bind(i);ArchiveSound.hit(s,'tooth',i,.81)}
    }
    // A detent is traversable at any rate. The raised edge is the work
    // needed to move across the last tooth, not a timer that advances it.
    const stops=style==='revival'?3:6;
    return v-Math.sin(v*stops*2*Math.PI)*.74/(stops*2*Math.PI);
  }
  function map(g,x,y){
    const dx=x-g.startX,dy=y-g.startY,len=range*reach;
    const travel=Math.hypot(dx,dy);
    if(g.leaf){
      if(!g.dir)g.dir=dx<0?1:-1;
      const span=Math.max(84,Math.min(w*.34,range*.95));
      if(Math.abs(dx)>9&&Math.sign(dx)===g.dir&&g.value<.05)g.dir*=-1;
      return -dx*g.dir/span;
    }
    if(turnable)return wind(g,x,y,dx,dy,len);
    switch(style){
      case 'standard':return (-dy+.18*Math.abs(dx))/len;
      case 'slash':return (.396*dx-.918*dy)/len;
      case 'paper':return (-dx+.24*Math.max(0,-dy))/len;
      case 'neko':return (-dy+.33*Math.abs(dx))/len;
      case 'dragon':{
        const u=w*.5-g.startX,v=height*.671-g.startY,D=Math.hypot(u,v);
        return (u*dx+v*dy)/Math.max(1,D*D);
      }
      default:return travel/len;
    }
  }
  function position(g){
    const q=clamp(g.value);
    if(g.leaf){
      const v=smooth(q),i=g.from,j=mod(i+g.dir);
      s.hand.fill(0);s.hand[i]=1-v;s.hand[j]+=v;
      s.turn=g.seed+g.dir*v;s.lift=1;
      g.amount=Math.sin(Math.PI*q);
      return;
    }
    s.t=q*s.fold;
    const start=style==='reload'?.24:style==='dragon'?.43:style==='paper'?.813:.56;
    const lift=smooth(clamp((q-start)/(1-start)));
    s.lift=lift;s.hand.fill(0);s.hand[g.i]=lift;
    s.turn=s.turnGoal;
  }
  function move(e,drag){
    const g=drag.owner;
    if(!g||!enabled())return false;
    if(!drag.moved)return true;
    if(!s.grasp){
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      // Moving clearly across a constrained handle still rotates the solid.
      // Wait until the intention is unambiguous before giving the axis away.
      if(!g.leaf&&(style==='slash'&&.396*dx-.918*dy<.19*Math.hypot(dx,dy)||
        style==='standard'&&dy>.16*Math.abs(dx)||style==='paper'&&dx>.23*Math.abs(dy)||
        style==='neko'&&dy>.43*Math.abs(dx))){
        drag.owner=null;return false;
      }
      take(g);
    }
    if(s.grasp!==g)return true;
    const x=e.clientX-b.left,y=e.clientY-b.top;
    const dt=clamp((e.timeStamp-g.old)/1000,.008,.124);
    const k=1-Math.exp(-dt*27);
    const distance=map(g,x,y);
    const v=clamp(g.origin+distance);
    g.velocity+=k*(clamp((v-g.value)/dt,-6,6)-g.velocity);
    g.speedX+=k*(clamp((x-g.x)/dt,-2000,2000)-g.speedX);
    g.speedY+=k*(clamp((y-g.y)/dt,-2000,2000)-g.speedY);
    if(!g.leaf&&ArchiveSound.enabled&&['cyberpunk','paper','viridian','reload'].includes(style)){
      const count=style==='cyberpunk'?6:style==='paper'?2:3;
      const slot=Math.floor(v*count+.16);
      if((g.tooth||0)!==slot){
        g.tooth=slot;ArchiveSound.hit(s,'tooth',slot,.5+Math.min(.39,Math.abs(g.velocity)*.1));
      }
    }
    g.x=x;g.y=y;g.old=e.timeStamp;g.value=v;
    g.dragX=clamp((x-g.pinX)/range,-1.6,1.6);g.dragY=clamp((y-g.pinY)/range,-1.6,1.6);
    g.force=clamp((g.startForce||0)+Math.abs(distance)*(style==='dragon'?7:4.7));
    position(g);return true;
  }
  function up(e,drag,cancel=false){
    const g=drag.owner;
    if(!g||s.grasp!==g){
      if(s.grasp||s.port||s.changing)return true;
      if(!drag.moved&&!cancel&&s.reading&&g?.kind==='index'&&enabled()){
        s.reader.select(g.i);return true;
      }
      if(!drag.moved&&!cancel&&!s.reading&&g&&enabled()){
        // Hit the visible part of the handle even if it lies outside the
        // smaller navigation hot spot used by the original browse action.
        s.reader.enter(g.i);return true;
      }
      return false;
    }
    if(!g.hold)return true;
    const lag=Math.max(0,e.timeStamp-g.old-.036*1000)*.001;
    g.velocity*=Math.exp(-lag*20);
    const projected=g.value+clamp(g.velocity*.158,-.51,.51);
    g.goal=Number(!cancel&&g.value>.045&&projected>(g.leaf?.405:threshold));
    g.release=s.clock;
    g.hold=false;g.duration=0;g.power=g.force;
    if(cancel){g.velocity=0;g.cancelled=true}
    if(g.leaf&&g.goal)s.reader.bind(mod(g.from+g.dir));
    s.stage.dataset.grasp='settle';
    run(s);return true;
  }
  function complete(g){
    g.value=g.goal;position(g);
    if(!g.cancelled)ArchiveSound.hit(s,g.goal?'land':'return',s.choice,g.goal?.88:.48);
    if(!g.leaf&&!g.goal){
      s.reader.reset();s.settling=false;s.turn=s.turnGoal;
    }else{
      s.turn=s.turnGoal;s.settling=false;s.reading=true;
      s.reader.card.focus({preventScroll:true});
      s.reader.remember();if(g.goal)s.pet?.take(s.choice,true);
    }
    s.grasp=null;
    delete s.stage.dataset.grasp;
    label(s);s.awake=performance.now()+16000;
  }
  function advance(dt){
    const g=s.grasp;
    if(!g)return false;
    if(g.hold){
      g.phase+=dt;
      position(g);return true;
    }
    // Integrate in small steps even on the low FPS tier. The physical
    // coordinate can overshoot, the motion score is hard limited at its stops.
    g.duration+=dt;
    const rate=g.leaf?Math.max(18,rigidity):rigidity;
    let remain=dt;
    while(remain>0){
      const part=Math.min(1/180,remain);
      g.velocity+=(rate*rate*(g.goal-g.value)-2*rate*loss*g.velocity)*part;
      g.value+=g.velocity*part;remain-=part;
    }
    g.force=g.power*(1-smooth(clamp(g.duration*rate*.217)));
    position(g);
    if(g.duration>.86||g.force<.002&&Math.abs(g.value-g.goal)<.003&&Math.abs(g.velocity)<.096)complete(g);
    return true;
  }
  function hideCue(){if(!cue.hidden)cue.hidden=true}
  function paint(){
    const g=s.grasp;
    if(!enabled()||s.reading&&!g||!s.scene){hideCue();return}
    const p=s.scene.places;
    if(offered===-1)offered=s.clock;
    const age=s.clock-offered;
    const sample=!seen&&age<5&&!s.drag;
    const at=g||hover||(sample&&(p.grips.find(d=>d.active)||p.areas.find(d=>d.active)));
    if(!at||g&&(!g.hold||g.leaf)){hideCue();return}
    const x=g?g.x:at.points[0],y=g?g.y:at.points[1];
    if(!Number.isFinite(x)||!Number.isFinite(y)){hideCue();return}
    if(cue.hidden)cue.hidden=false;
    cue.style.transform='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0)';
    cue.style.opacity=String(g||hover?1:.85*smooth(clamp(age*3))*smooth(clamp(5-age)));
    cue.style.setProperty('--press',g?clamp(g.value)*360+'deg':'0deg');
    const mode=g?'drag':hover?'over':'hint';
    if(cue.dataset.mode!==mode)cue.dataset.mode=mode;
  }
  return {hint,down,up,move,advance,paint,
    hover(e){
      if(!enabled()||s.grasp)return;
      hover=e?nearest(e.clientX-b.left,e.clientY-b.top):null;
      if(hover?.kind==='leaf')hover=null;
      const next=hover?.title||'';
      if(s.canvas.title!==next){
        if(next)s.canvas.title=next;else s.canvas.removeAttribute('title');
      }
      const grip=hover?(hover.kind||style):undefined;
      if(s.stage.dataset.grip!==grip){
        if(grip)s.stage.dataset.grip=grip;else delete s.stage.dataset.grip;
      }
    },
    reset(){s.grasp=null;delete s.stage.dataset.grasp;s.drag=null;hover=null;cue.hidden=true},
    get busy(){return !!s.grasp}
  };
}
