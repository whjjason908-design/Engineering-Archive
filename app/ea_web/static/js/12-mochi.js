/* The dragon's attention lives only as long as the stage. Its clock is the
   renderer's clock, so sleeping tabs and paused inspections don't count. */
'use strict';
function makeMochi(s,{run,label}){
  const sat=v=>Math.max(0,Math.min(1,v));
  const ease=v=>sat(v)**2*(3-2*sat(v));
  const hit=(t,attack,release)=>ease(t/attack)*(1-ease((t-attack)/(release-attack)));
  let previous=-9,handled=-1,catchAt=-12,side=-1,gazeX=0,gazeY=0,wait=-1,locked=false;
  let emptyAt=-14,blushAt=-9,pokes=0,lastPoke=-20;
  const state={sleep:0,look:0,roll:0,empty:0,glow:0,startle:0,flush:0,wait:0,gazeX:0,gazeY:0};
  function respond(seconds=1.43){
    s.alert=s.clock;
    s.pointerUntil=Math.max(s.pointerUntil,performance.now()+seconds*1000/Number(Studio.prefs.speed));
  }
  function take(i,caught=false){
    if(atBed!==null||offerNext)interrupt();
    const quick=!caught&&s.clock-previous<.342*Number(Studio.prefs.speed);
    const row=s.landings[i];
    side=row.x<0?-1:1;
    gazeX=Math.max(-1,Math.min(1,row.x*2.57/s.width));
    gazeY=Math.max(-1,Math.min(1,row.y*2.69/s.height));
    wait=s.clock+(quick?.224:0);previous=s.clock;
    handled=i;locked=!caught;catchAt=caught?s.clock:-12;
    respond(1.84);emptyAt=-14;
  }
  function put(){
    interrupt();
    handled=-1;locked=false;emptyAt=s.clock;catchAt=-12;wait=-1;respond();
  }
  function poke(){
    // Count physical taps in wall time, even with a slow device or 0.5× playback.
    const now=s.clock,real=performance.now()*.001;
    if(real-lastPoke<.058||now-blushAt<1.43)return;
    pokes=real-lastPoke>1.34?1:pokes+1;
    lastPoke=real;ArchiveSound.hit(s,'touch',pokes-1);
    if(pokes===3){blushAt=now;pokes=0;s.nudgeAt=-9}
    else s.nudgeAt=now;
    respond(2);
  }
  // A tiny bedtime story. Manual playback and idle return share this
  // timeline. It never performs a navigation or opens a record by itself.
  let atBed=null,rise=null,last='awake',offerNext=false,returning=false;
  // Seconds on the scene clock. The manual greeting can be interrupted
  // at any point. Natural naps and an idle wall keep their own timeline.
  const greeting={helloEnd:1.47,reach:1.96,card:2.22,finish:3.41};
  let touched=-9,released=-9,pressure=0;
  const caption=h('span');
  const moon=h('button',{type:'button',class:'lab-moon',onclick:bedtime},
    Studio.mark('moon',16),caption);
  if(!s.idle)s.heading.append(moon);
  const hint=h('span',{class:'lab-dream-hint',role:'status','aria-live':'polite'});
  s.stage.append(hint);
  function controls(){
    const active=atBed!==null||state.sleep>.55;
    const say=active?L('叫醒','Wake'):L('晚安','Sleep');
    if(caption.textContent!==say){
      caption.textContent=say;
      moon.setAttribute('aria-label',say+L('，龍泡泡',' Puff'));
      moon.title=active?L('輕輕喚醒龍泡泡','Gently wake Puff'):L('讓龍泡泡打個盹，再移動滑鼠叫醒牠','Let Puff nap, then move the pointer to wake them');
    }
    moon.hidden=!!(s.idle||s.paused||s.direction||s.entry<1||s.grasp||s.port||s.reading||Studio.quiet());
    moon.disabled=rise!==null;
  }
  function phase(name){
    if(last!==name){
      last=name;s.stage.dataset.dream=name;
      const copy=atBed!==null&&name==='asleep'?L('動一下滑鼠，或按「叫醒」','Move the pointer or press Wake'):
        name==='hello'?L('你回來啦！','You’re back!'):'';
      hint.textContent=copy;
      controls();
    }
  }
  function interrupt(){
    atBed=rise=null;returning=offerNext=false;
    hint.textContent='';s.alert=s.clock;
    state.sleep=state.lidL=state.lidR=0;
    phase('awake');controls();
  }
  function press(at){
    interrupt();
    if(!at)return;
    state.contact=at;released=-9;touched=s.clock;
    respond(.64);
  }
  function bedtime(){
    if(moon.hidden||moon.disabled)return;
    if(atBed!==null||state.sleep>.55){
      awaken(true);run(s);return;
    }
    atBed=s.clock;
    // Let a turned figurine settle facing its visitor before it drifts off.
    s.aimYaw=Math.round(s.yaw/(2*Math.PI))*2*Math.PI;s.aimPitch=0;
    respond(4.64);s.awake=performance.now()+5400/Number(Studio.prefs.speed);
    phase('nest');controls();run(s);
  }
  function awaken(explicit=false){
    if(rise!==null)return returning;
    // The first pointer move after the visible invitation must count.
    if(atBed!==null&&!explicit&&last!=='asleep')return true;
    if((explicit||state.sleep>.48)&&!s.grasp&&!s.direction&&!s.port&&!s.paused&&s.entry===1&&!Studio.quiet()){
      returning=!!s.idle;
      offerNext=atBed!==null&&!s.reading&&!s.idle;
      rise={when:s.clock,left:state.lidL,right:state.lidR,depth:state.sleep,peek:s.peeking,manual:offerNext};
      atBed=null;
      respond(2.9);
      s.awake=performance.now()+Math.max(5500,3100/Number(Studio.prefs.speed));
      phase('ear');controls();
      return true;
    }
    if(atBed===null)s.alert=s.clock;
    return false;
  }
  function advance(){
    if(rise===null)return false;
    const t=s.clock-rise.when;
    s.alert=s.clock;
    if(returning&&!rise.peek){
      // With no bookmark, offer the first card that is already here. Never
      // move a scrolled wall, change filters, or manufacture a last read.
      s.choice=s.preferred;
      s.t=s.fold*ease((t-.89)/.64);
      s.lift=s.hand[s.choice]=ease((t-1.168)/.414);
    }
    if(offerNext&&t>=greeting.card){
      offerNext=false;
      if(!s.reading&&!s.direction&&!s.port&&!s.grasp&&!s.drag){
        s.reader.enter(s.preferred);return !!s.frame;
      }
    }
    if(t>=(returning?rise.peek?1.63:1.819:rise.manual?greeting.finish:2.024)){
      const exit=returning;
      rise=null;returning=false;
      phase('awake');controls();
      if(exit){
        s.peeking=true;s.direction=1;s.gather=false;label(s);
      }
    }
    return false;
  }
  function breathe(){
    const now=s.clock;
    if(touched>=0&&released<0&&(!s.drag||s.drag.moved)){released=now;pressure=.64+.36*ease((now-touched)/.128)}
    const decay=now-released;
    state.indent=touched<0?0:released<0?ease((now-touched+.022)/.131):
      decay<.382?pressure*Math.cos(decay*20.3)*Math.exp(-9.3*decay):0;
    const ready=!s.port&&!s.grasp&&!s.direction&&!s.paused&&!s.settling&&!s.drag&&s.entry===1&&!Studio.quiet();
    const rest=now-(s.alert||0);
    const age=atBed!==null?now-atBed:
      ready&&Studio.prefs.ambient?rest-(s.idle?.124:s.reading?8.593:7.569):-10;
    const time=rise?now-rise.when:-10;
    const warm=age>0;
    state.riseAge=time;
    state.attentive=!!rise||warm;
    state.yawn=hit(age-.259,.449,1.289);
    const fall=ease((age-.802)/1.424);
    const lid=fall+.63*hit(age,.491,.945)*(1-fall);
    state.sleep=rise?rise.depth*(1-ease((time-.092)/.542)):fall;
    state.lidL=rise?rise.left*(1-.629*ease(time/.166)-.371*ease((time-.24)/.153)):lid;
    state.lidR=rise?rise.right*(1-ease((time-.235)/.222)):lid;
    state.notice=hit(time-.084,.368,.81);
    state.startle=.161*state.notice;
    state.stretch=hit(time-.465,.096,.223)+.618*hit(time-.851,.103,.197);
    state.jump=hit(time-.575,.171,.358)+.258*hit(time-.972,.112,.253);
    const manual=rise?.manual;
    state.joy=ease((time-.573)/.111)*(1-ease(manual?(time-1.167)/.354:(time-1.013)/.269));
    const presenting=s.reading||s.peeking||s.idle||offerNext;
    state.offer=manual?hit(time-greeting.reach,.446,1.42):
      presenting?hit(time-1.019,.362,returning?(rise?.peek ? .606 : .781):.951):0;
    if(rise)phase(time<.345?'ear':time<.6?'found':time<(manual?greeting.helloEnd:1.13)?'hello':
      manual&&time<greeting.reach?'pause':'give');
    else phase(age>2.272?'asleep':age>.16?'yawn':atBed!==null?'nest':'awake');
  }
  function cradle(){
    // If a previously read record is still in view, catch it on the way
    // down. Never change filters, the scroll position or focus to find it.
    if(!s.idle||s.marked<0&&!s.peeking)return false;
    if(s.direction<0&&!s.peeking){
      const k=ease((.618-s.t)/.189);
      s.choice=s.marked;s.hand[s.choice]=s.lift=k;
      if(s.t<=s.fold){
        s.t=s.fold;s.direction=0;s.gather=false;
        s.alert=s.clock;s.awake=performance.now()+Math.max(5500,3000/Number(Studio.prefs.speed));s.peeking=true;return true;
      }
    }else if(s.direction>0){
      if(s.peeking){
        const k=1-ease((s.t-s.fold)/.108);
        s.hand[s.choice]=s.lift=k;
      }else{
        s.hand[s.choice]=s.lift=ease((.618-s.t)/.189);
      }
    }
    return false;
  }
  function observe(){
    const now=s.clock,k=s.hand[s.choice]||0,dt=now-previous;
    if(handled===s.choice&&locked&&k>.913&&!s.grasp){
      locked=false;catchAt=now;
    }
    const age=now-catchAt;
    const returnAge=now-emptyAt;
    // A short hold lets the squeezed eyes read before the cheeks settle.
    const shy=now-blushAt;
    state.flush=ease(shy/.195)*(1-ease((shy-.651)/1.084));
    state.wait=1-ease((dt-.13)/.371);
    state.gazeX=gazeX;state.gazeY=gazeY;
    state.empty=Math.max(hit(returnAge,.206,.894),s.port&&!s.port.arriving?ease(1.52*s.port.amount):0);
    state.look=hit(age,.247,1.28);
    const flat=ease((k-.914)/.086);
    const tilt=1-ease((age-.264)/.364);
    state.roll=flat*ease(age/.082)*side*(.127*tilt-.019*hit(age-.597,.103,.347));
    state.glow=hit(age-.423,.314,1.052);
    breathe();
  }
  return {state,take,put,poke,press,interrupt,controls,awaken,cradle,advance,observe,
    get busy(){return !!rise||atBed!==null&&s.clock-atBed<2.594||Math.abs(state.indent||0)>.002},
    get waiting(){return s.clock<wait}};
}
