/* 翻找 · Browse the pinned and visible records. Reading any one of them
   uses the ordinary EA detail pane, without changing the active query. */
'use strict';
// Session-only. Keep the last ID scoped to its own archive.
const ReadingPlace={
  scope:null,value:'',
  get id(){return this.scope===S.overview?.archive?.path?this.value:''},
  get requested(){
    switch(Studio.prefs.recall){
      case 'desk':return S.overview?.lab_desk?.ids?.[0]||'';
      case 'first':case 'pins':return '';
      default:return this.id;
    }
  },
  find(rows){
    if(Studio.prefs.recall==='pins')return rows.findIndex(d=>d.pinned);
    const id=this.requested;
    return id?rows.findIndex(d=>d.id===id):-1;
  },
  note(id){if(id){this.scope=S.overview?.archive?.path;this.value=id}}
};
function makeReader(s,b,tools){
  // Each mechanism has a real stop between unlock and departure. The clock
  // can keep running there (a paw can still reach, a CRT can still scan).
  const {finish,play,wake,label,run}=tools;
  const [stop,name,verb]=({
    dragon:[.429,L('翻找','Browse'),L('星泡','Bubbles')],
    paper:[.46,L('翻找','Browse'),L('索引頁','Index')],
    standard:[.328,L('翻找','Browse'),L('分頁籤','File')],
    slash:[.294,L('翻找','Browse'),L('斜軌','Rail')],
    phantom:[.318,L('翻找','Browse'),L('分鏡','Panel')],
    revival:[.302,L('翻找','Browse'),L('頻道','Channel')],
    viridian:[.392,L('翻找','Browse'),L('銘文','Rune')],
    neko:[.37,L('翻找','Browse'),L('星軌','Orbit')],
    cyberpunk:[.318,L('翻找','Browse'),L('模組','Module')],
    reload:[.267,L('翻找','Browse'),L('晶面','Facet')]
  })[s.style];
  const items=s.landings,n=items.length;
  const remembered=ReadingPlace.find(items);
  s.preferred=remembered<0?0:remembered;s.marked=remembered;
  const remember=()=>{
    if(s.reading){
      ReadingPlace.note(items[s.choice].id);
      s.preferred=s.marked=s.choice;
      if(!s.idle)s.returnFocus=items[s.choice].node||Toolbox.visible('quick');
    }
  };
  const hide=el=>{el.hidden=true;return el};
  const btn=(css,tip,act,...children)=>h('button',{class:css,type:'button','aria-label':tip,title:tip,onclick:act},...children);
  const index=h('span',{class:'lab-leaf-index'});
  const title=h('strong',{dir:'auto'}),info=h('span',{class:'lab-leaf-meta',dir:'auto'});
  const card=btn('lab-leaf-card',L('打開這張卡片','Open this card'),open,
    h('span',{class:'lab-leaf-copy','aria-live':'polite','aria-atomic':'true'},title,info),Studio.mark('next',16));
  const prev=btn('lab-leaf-prev',L('上一張','Previous card')+'  ←',()=>step(-1),Studio.mark('prev',17));
  const next=btn('lab-leaf-next',L('下一張','Next card')+'  →',()=>step(1),Studio.mark('next',17));
  const back=btn('lab-leaf-back',L('合上','Close')+'  ·  B',fold,icon('close',16));
  const all=btn('lab-leaf-all',L('展開卡片','Open cards'),play,L('展開卡片','Open cards'));
  const button=hide(btn('lab-mini lab-browse',name+'  ·  B',()=>enter(s.preferred),name));
  button.setAttribute('aria-keyshortcuts','B');
  prev.hidden=next.hidden=n<2;
  const bar=hide(h('nav',{class:'lab-leaves','aria-label':L('翻找展示中的卡片','Browse cards on display')},
    back,prev,index,next,card,Desk.launcher('reader',()=>[items[s.choice].id]),Verso.trigger(()=>s.relay.flip()),all));
  s.turn=s.turnGoal=0;s.hand=Array(n).fill(0);s.fold=stop;s.choice=0;s.reading=false;s.lift=0;s.settling=false;
  // A cat has to clear the visor before it can take a print. A bounded
  // travel speed lets the orbit stay visible even on a 30 Hz display.
  if(s.style==='neko')s.returnArc=Array(n).fill(0);
  const setSlot=(i)=>{
    const next=(i+n)%n,delta=next-s.choice;
    s.turnGoal+=Math.abs(delta)>n*.5?delta-Math.sign(delta)*n:delta;
    s.choice=next;
    const d=items[s.choice];
    const text=d.title;
    const place=String(s.choice+1).padStart(2,'0')+' / '+String(n).padStart(2,'0');
    index.textContent=s.width<384?place:verb+' '+place;
    index.setAttribute('aria-label',verb+' '+place);
    title.textContent=text;
    info.textContent=(d.pinned?(d.remote?L('固定 · 畫面外　','Pinned · Off screen  '):L('已固定　','Pinned  ')):'')+
      (d.topic||d.summary||L('開啟詳情','Open details'));
    card.title=text;
    card.setAttribute('aria-label',L('開啟詳情','Open details')+' · '+text);
    bar.dataset.index=String(s.choice);
  };
  function select(i){
    if(!s.reading||i<0||i>=n||s.choice===i)return;
    setSlot(i);remember();s.pet?.take(s.choice);ArchiveSound.hit(s,'land',i,.58);
    s.settling=true;wake(s);
  }
  function step(offset){select((s.choice+offset+n)%n)}
  function enter(i){
    if(s.idle||s.entry!==1||s.direction||s.paused||s.reading||Studio.quiet())return;
    const turns=2*Math.PI*Math.round(s.yaw/(2*Math.PI));
    s.yaw-=turns;s.aimYaw-=turns;
    s.gather=false;s.auto=false;s.reading=true;s.direction=1;
    setSlot(Math.min(i,n-1));remember();s.pet?.take(s.choice);ArchiveSound.hit(s,'lift');
    s.stage.dataset.reading='opening';
    label(s);card.focus({preventScroll:true});run(s);
  }
  function reset(){
    if(s.reading)s.pet?.put();
    s.reading=false;s.settling=true;delete s.stage.dataset.reading;
    delete s.stage.dataset.pick;
    s.control.focus({preventScroll:true});
  }
  function fold(){
    if(!s.reading)return;
    ArchiveSound.hit(s,'return',s.choice,.617);
    reset();
    // Only reverse the little opening movement. The full return from the
    // wall uses its own score and is never spliced into a half-open cover.
    s.direction=-1;s.gather=false;label(s);run(s);
  }
  function open(){
    if(!s.reading)return;
    const d=items[s.choice];
    if(d.remote?!Pins.active(d.id):!d.node?.isConnected||d.id!==d.node.dataset.id){finish();return}
    s.returnFocus=d.node||Toolbox.visible('quick');
    showCard(d.id);
  }
  const hit=(x,y)=>s.scene?.places?.hit(x-b.left,y-b.top)??-1;
  const point=(x,y)=>{
    if(s.direction||s.entry<1||s.idle||s.paused||Studio.quiet())return -1;
    return hit(x,y);
  };
  return {button,bar,card,open,enter,reset,select,fold,bind:setSlot,remember,
    update(moving){
      button.hidden=moving||s.reading||s.idle||s.paused||Studio.quiet();
      bar.hidden=!s.reading||!!s.boarding||!!s.grasp&&!s.grasp.leaf;
      bar.inert=!!s.grasp||!!s.port;
      if(s.reading&&!s.direction&&!s.grasp)s.stage.dataset.reading='ready';
    },
    advance(dt){
      const gate=s.reading&&!s.boarding?Math.min(1,Math.max(0,(s.t/stop-.61)/.385)):0;
      const opening=gate*gate*(3-2*gate);
      const move=(value,goal,speed)=>Math.abs(value-goal)<.002?goal:value+(goal-value)*(1-Math.exp(-dt*speed));
      const near=move(s.lift,opening,s.reading?14:24);
      s.turn=move(s.turn,s.turnGoal,10.5);
      const pending=s.pet?.waiting;
      s.lift=near;s.settling=!!pending||near!==opening||s.turn!==s.turnGoal;
      for(let i=0;i<n;i++){
        const goal=s.choice===i&&!pending?opening:0;
        let value;
        if(s.returnArc){
          const giving=goal<s.hand[i],flight=Math.min(1,dt/(giving?(s.reading?.355:.263):.414));
          const offset=goal-s.hand[i];
          value=Math.abs(offset)<=flight?goal:s.hand[i]+Math.sign(offset)*flight;
          s.returnArc[i]=value>0&&value<1?move(s.returnArc[i],giving?1:0,13):0;
        }else value=move(s.hand[i],goal,s.reading?13:25);
        s.hand[i]=value;
        if(value!==goal)s.settling=true;
      }
    },
    key(e){
      if(e.altKey||e.ctrlKey||e.metaKey||!e.target.closest('#lab-stage,#lab-space'))return false;
      if(s.grasp||s.port||s.boarding)return true;
      const key=e.key.toLowerCase();
      if(key==='b'&&!s.paused&&!Studio.quiet()){
        if(!e.repeat)s.reading?fold():enter(s.preferred);
        return true;
      }
      if(!s.reading)return false;
      if(key==='arrowleft'||key==='arrowup')step(-1);
      else if(key==='arrowright'||key==='arrowdown')step(1);
      else if(key==='home')select(0);
      else if(key==='end')select(n-1);
      else if(key==='r'&&s.links){if(!e.repeat)s.links.jump()}
      else if(key==='p')return true;
      else if(/^[1-6]$/.test(key))select(Number(key)-1);
      else return false;
      return true;
    },
    move(e){
      const i=point(e.clientX,e.clientY);
      const pick=i>=0||i===-2?String(i):undefined;
      if(s.stage.dataset.pick===pick)return;
      if(pick!==undefined)s.stage.dataset.pick=pick;else delete s.stage.dataset.pick;
    },
    tap(e,drag){
      if(drag.moved){
        if(s.reading&&Math.abs(e.clientX-drag.x)>Math.max(24,b.width*.053))step(e.clientX<drag.x?1:-1);
        return;
      }
      const i=point(e.clientX,e.clientY);
      if(i===-2&&s.pet){s.pet.poke();wake(s);return}
      if(s.reading){
        if(i>=0)i===s.choice?open():select(i);
        return;
      }
      if(i===-2){
        if(s.style==='neko'){
          s.pawSide=e.clientX-b.left<s.scene.places.action.points[0]?-1:1;
          ArchiveSound.hit(s,'touch',s.pawSide===1?1:0,.56);
        }
        s.nudgeAt=s.clock;wake(s);s.pointerUntil=performance.now()+1860/Number(Studio.prefs.speed);return}
      // An empty hit is the start of a rotation, including a short one.
      // The startup presentation keeps its click-through shortcut.
      if(i>=0)enter(i);else if(s.auto)play();
    }
  };
}
