/* Living Archive · a single edition travels with its reader. The main
   scene never publishes another card, and no transition stores file data. */
'use strict';
function makeRelay(s,b,{run,label,compare}){
  const stage=s.stage,pick=s.heading.querySelector('.lab-scene-pick');
  const names=Studio.itinerary();
  const title=pick.querySelector('strong');
  const note=L('帶著這張卡片切換主題','Take this card to another theme');
  const flight=h('button',{type:'button',class:'lab-itinerary',title:note,'aria-label':note,
    'aria-expanded':'false',onclick:()=>menu.hidden?show():hide()},
    h('strong',{text:Studio.definition(s.style)[1]}),Studio.mark('next',13));
  const menu=h('div',{class:'lab-destinations',role:'group','aria-label':note});
  flight.hidden=menu.hidden=true;
  pick.insertBefore(flight,s.nextStyle);
  const buttons=names.map(([key,caption,,,bg,tint])=>{
    const sample=h('i',{'aria-hidden':'true'});
    sample.style.setProperty('--ground',bg);sample.style.setProperty('--spot',tint);
    const button=h('button',{type:'button','data-place':key,'aria-pressed':String(s.style===key),
      onclick:()=>{hide();if(key!==s.style)compare(s,key)}},sample,h('span',{text:caption}));
    menu.append(button);return button;
  });
  const marker=h('div',{class:'lab-voyage','aria-hidden':'true'});
  marker.hidden=true;
  stage.append(menu,marker);
  function show(){
    if(!s.reading||s.direction||s.grasp||s.port)return;
    menu.hidden=false;flight.setAttribute('aria-expanded','true');
    buttons.find(v=>v.dataset.place===s.style)?.focus({preventScroll:true});
  }
  function hide(focus=true){
    if(menu.hidden)return;
    menu.hidden=true;flight.setAttribute('aria-expanded','false');
    if(focus)flight.focus({preventScroll:true});
  }
  stage.addEventListener('pointerdown',e=>{
    if(!menu.hidden&&!menu.contains(e.target)&&!flight.contains(e.target)){
      hide(false);
      if(e.target===s.canvas){e.preventDefault();e.stopImmediatePropagation()}
    }
  },{capture:true,signal:s.abort.signal});
  stage.addEventListener('focusout',e=>{
    if(e.relatedTarget&&!menu.contains(e.relatedTarget)&&e.relatedTarget!==flight)hide(false);
  },{signal:s.abort.signal});
  function key(e){
    if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.target.closest('#lab-stage')){
      if(s.port?.proof&&e.key==='Escape'){close();return true}
      if(menu.hidden&&e.key.toLowerCase()==='z'&&s.reading){
        if(!e.repeat)flip();return true;
      }
    }
    if(menu.hidden)return false;
    if(e.key==='Escape'){hide();return true}
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))return false;
    const i=buttons.indexOf(document.activeElement),n=buttons.length;
    const by=({ArrowLeft:-1,ArrowRight:1,ArrowUp:-2,ArrowDown:2})[e.key];
    buttons[e.key==='Home'?0:e.key==='End'?n-1:(i+by+n)%n].focus({preventScroll:true});return true;
  }
  let was=null;
  function update(){
    const ready=s.reading&&!s.direction&&!s.port&&!s.grasp;
    if(was===ready)return;
    if(!ready)hide(false);
    was=ready;
    flight.hidden=!ready;title.hidden=ready;
    for(const [by,el] of [[-1,s.prevStyle],[1,s.nextStyle]]){
      const name=Studio.neighbour(by,ready)[1];
      const action=ready?L('帶著這張卡片前往','Carry card to'):
        by<0?L('上一個主題','Previous theme'):L('下一個主題','Next theme');
      const prompt=action+' · '+name;
      el.setAttribute('aria-label',prompt);el.title=prompt+'  ·  '+(by<0?'Page Up':'Page Down');
    }
  }
  function make(arriving){
    const d=s.landings[s.choice],image=s.images[s.choice];
    const ratio=image.width/image.height;
    const width=Math.min(407,b.width*.588,b.height*.523*ratio);
    const height=width/ratio;
    const print=h('canvas',{class:'lab-edition',width:image.width,height:image.height});
    print.getContext('2d').drawImage(image,0,0);
    const plate=h('div',{class:'lab-edition-frame'},print);
    Object.assign(plate.style,{width:width+'px',height:height+'px'});
    while(marker.firstChild)marker.firstChild.remove();
    marker.append(plate);
    marker.hidden=false;
    stage.dataset.voyage=arriving?'arrive':'leave';
    const duration=({paper:.537,standard:.383,slash:.248,phantom:.328,revival:.316,viridian:.505,
      neko:.427,cyberpunk:.351,reload:.53,dragon:.561})[s.style];
    const ticket={id:d.id,ix:d.ix,from:s.style};
    return s.port={arriving,ticket,width,height,elapsed:0,duration,wait:false,
      raw:arriving?1:0,amount:arriving?1:0};
  }
  function depart(){
    if(!s.reading||s.port||s.grasp||s.direction)return Promise.resolve(null);
    hide(false);
    return new Promise(resolve=>{
      ArchiveSound.hit(s,'return',s.choice,.548);
      const port=make(false);
      const cancel=()=>resolve(null);
      s.abort.signal.addEventListener('abort',cancel,{once:true});
      port.take=()=>{
        s.abort.signal.removeEventListener('abort',cancel);
        resolve(port.ticket);
      };
      label(s);run(s);
    });
  }
  function arrive(){
    const i=s.landings.findIndex(d=>d.id===s.ticket?.id);
    if(i<0)return false;
    s.reader.bind(i);s.entry=1;s.t=s.fold;s.direction=0;s.gather=false;
    s.reading=true;s.hand[i]=1;s.turn=s.turnGoal;s.lift=1;s.settling=false;
    make(true);label(s);return true;
  }
  function close(){
    const p=s.port;
    if(!p?.proof||p.back)return;
    p.back=true;p.wait=false;
    // When the stamp is already down, never lift the ink on the way back.
    p.elapsed=Math.min(p.elapsed,p.duration+p.turn);
    p.proof.sheet.inert=true;
    stage.focus({preventScroll:true});run(s);
  }
  marker.addEventListener('click',e=>{if(e.target===marker)close()});
  function flip(){
    if(s.port?.proof){close();return}
    if(!s.reading||s.grasp||s.port||s.direction||s.paused||s.drag||s.changing||s.waiting||Studio.quiet())return;
    hide(false);
    ArchiveSound.hit(s,'flip');
    const p=make(false);
    p.duration=Math.min(.366,p.duration*.874);p.turn=.339;
    p.face=marker.firstChild;
    p.face.setAttribute('aria-hidden','true');
    p.proof=Verso.print(s,close,()=>s.reader.open());
    p.proof.sheet.inert=true;
    marker.removeAttribute('aria-hidden');
    marker.append(p.proof.sheet);
    stage.dataset.proof='yes';
    const paper=p.proof.sheet.getBoundingClientRect();
    p.ratio=[paper.width/p.width,paper.height/p.height];
    stage.focus({preventScroll:true});label(s);run(s);
  }
  function unfold(p,dt){
    const end=p.duration+p.turn+.263;
    p.elapsed=Math.min(end,Math.max(0,p.elapsed+(p.back?-dt:dt)));
    const sat=v=>Math.min(1,Math.max(0,v));
    const curve=v=>v*v*(3-2*v);
    p.raw=sat(p.elapsed/p.duration);
    p.amount=curve(p.raw);
    const turn=curve(sat((p.elapsed-p.duration)/p.turn));
    // Portrait covers, tiles and shallow rows have radically different
    // proportions. Both faces meet on exactly the same edge at 90 degrees.
    const z=1+Math.sin(turn*Math.PI)*.044;
    const angle=180*turn;
    const [x,y]=p.ratio;
    const ax=z*(1+(x-1)*turn),ay=z*(1+(y-1)*turn);
    const pose=(t,w,h)=>'perspective(1110px) rotateY('+t+'deg) scale('+w+','+h+')';
    p.face.style.transform=pose(angle,ax,ay);
    p.proof.sheet.style.transform=turn===1?'none':pose(angle-180,ax/x,ay/y);
    p.face.style.visibility=turn>=.5?'hidden':'visible';
    p.proof.sheet.style.visibility=turn<.5?'hidden':'visible';
    if(!p.back){
      p.proof.paint(p.elapsed-p.duration-p.turn+.096);
      if(turn===1&&p.proof.sheet.inert){
        if(p.proof.trip.pressed<p.proof.trip.list.length)ArchiveSound.hit(s,'stamp');
        p.proof.sheet.inert=false;p.proof.back.focus({preventScroll:true});
      }
      if(p.elapsed>=end){p.wait=true;s.awake=0}
    }else if(!p.elapsed){
      marker.hidden=true;marker.setAttribute('aria-hidden','true');
      p.face.remove();p.proof.sheet.remove();
      s.port=null;delete stage.dataset.voyage;delete stage.dataset.proof;
      s.pet?.take(s.choice,true);s.awake=performance.now()+16000;
      label(s);s.reader.card.focus({preventScroll:true});
    }
  }
  function advance(dt){
    const p=s.port;if(!p||p.wait)return;
    if(p.proof){unfold(p,dt);return}
    p.elapsed+=dt;
    const t=Math.min(1,p.elapsed/p.duration);
    p.raw=p.arriving?1-t:t;
    p.amount=p.raw*p.raw*(3-2*p.raw);
    if(t===1){
      if(!p.arriving){p.wait=true;return}
      ArchiveSound.hit(s,'land',s.choice,.845);
      Verso.visit(p.ticket.id,s.ticket?.from,s.style);
      s.port=null;s.ticket=null;
      marker.hidden=true;marker.firstChild?.remove();
      delete stage.dataset.voyage;
      label(s);s.reader.remember();s.pet?.take(s.choice,true);s.reader.card.focus({preventScroll:true});
      s.awake=performance.now()+16000;
    }
  }
  function paint(){
    const p=s.port;if(!p)return;
    const flat=Math.min(1,Math.max(0,(p.amount-.937)/.063));
    marker.style.opacity=flat;
    stage.style.setProperty('--trip',p.amount.toFixed(4));
    if(p.wait&&p.take){p.take();p.take=null}
  }
  return {key,update,depart,arrive,advance,paint,flip,
    back(){if(s.port){s.port.arriving=true;s.port.wait=false;s.port.elapsed=0;run(s)}}};
}
