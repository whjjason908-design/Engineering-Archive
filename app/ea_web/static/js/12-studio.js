/* EA Motion Lab. Presentation preferences follow the archive, never the browser port.
   A style switch touches only the chrome. Inputs, selection, filters and file links remain live. */
'use strict';
const Studio = (() => {
  const root = document.documentElement;
  const system = matchMedia('(prefers-reduced-motion: reduce)');
  const defaults = {ui:true,depth:true,ambient:true,intro:true,reduce:false,stats:false,quality:'auto',speed:'1',idle:'180',recall:'recent'};
  const paths = {
    cube:'M9 1 16 5V13L9 17 2 13V5ZM2 5 9 9 16 5M9 9V17',
    layers:'M1 5 9 1 17 5 9 9ZM1 9 9 13 17 9M1 13 9 17 17 13',
    menu:'M2 4H16 M2 9H16 M2 14H16',
    turn:'M4 5V2H14V5M14 13V16H4V13M12 7Q17 7.5 17 9T9 11T1 9Q1 7.5 7 7M5 5L7 7 5 9',
    position:'M6 2 4 16 M13 2 11 16 M1 6H17 M1 12H17',
    check:'M2 9 7 14 16 4',
    motion:'M1 10H4L7 3 11 15 14 8H17',
    prev:'M11 3L5 9 11 15',next:'M7 3L13 9 7 15',
    flat:'M2 3H8V8H2ZM10 3H16V8H10ZM2 10H8V15H2ZM10 10H16V15H10Z',
    tools:'M2 2H7V7H2ZM11 2H16V7H11ZM2 11H7V16H2ZM13.5 10.5V16.5M10.5 13.5H16.5',
    pair:'M1.5 3h6v12h-6ZM10.5 3h6v12h-6ZM4 6.3h1m8 5.4h1',
    pen:'M2 16l1-4L13 2c1.9-1.9 4.9 1.1 3 3L6 15zM11 4l3 3M3 12l3 3',
    note:'M10 2H3v14h12V7L10 2Zm0 0v5h5M6 10h6M6 13h4',
    change:'M3 7l6 6 6-6',
    corner:'M7 3H3v12h12v-4M8 10l8-8m-6 0h6v6',
    swap:'M2 6h14l-4-4m4 10H2l4 4',
    ribbon:'M4 2h10v14l-5-3.5L4 16Z',
    unmark:'M4 2h10v14l-5-3.5L4 16ZM7 6l4 4m0-4-4 4',
    reopen:'M2 3v5h5M2 8a7 7 0 1 1 1 5M9 5v4l3 2',
    moon:'M10 2a7 7 0 1 0 6 8A6 6 0 0 1 10 2ZM14 1v4m-2-2h4',
    off:'M1 1 17 17 M6 3 9 1 16 5V11M2 6V13L9 17 13 15',
  };
  function mark(name, size=17) {
    if (!paths[name]) return icon(name,size);
    const el = document.createElementNS('http://www.w3.org/2000/svg','svg');
    for(const [key,val] of Object.entries({width:size,height:size,viewBox:'0 0 18 18',fill:'none',stroke:'currentColor','stroke-width':1.45,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))el.setAttribute(key,val);
    const path=document.createElementNS(el.namespaceURI,'path');path.setAttribute('d',paths[name]);el.append(path);return el;
  }
  // Artwork and names are independent of Passage's per-style keyframes.
  const styles = () => [
    ['reload', L('蔚藍深潛','Abyssal Glass'),'reload','dark','#08233f','#51eaff'],
    ['paper', L('紙境','Paperwork'),'paper','light','#f3e3c6','#a64024'],
    ['standard',L('標準','Standard'),'orange','light','#e9eae6','#db5512'],
    ['slash',L('斜鋒','Slash'),'orange','dark','#181c21','#ff7c32'],
    ['phantom',L('腥紅漫畫','Crimson Comic'),'blackred','dark','#170e19','#ff1641'],
    ['revival',L('復古訊號','Retro Broadcast'),'revival','dark','#09212b','#ffda20'],
    ['viridian',L('翠蝕石碑','Viridian'),'viridian','dark','#0c1914','#49f08a'],
    ['neko',L('星浮貓耳','Starlight Neko'),'neko','dark','#2d2039','#ff90ca'],
    ['cyberpunk',L('高壓終端','Voltage Terminal'),'cyberpunk','dark','#2b0715','#f7f433'],
  ];
  const postmark = () => ['dragon',L('GPT 泡泡','GPT Bubble'),'teal','dark','#14234e','#ffc488'];
  const definition = key => key==='dragon'&&S.overview?.archive?postmark():styles().find(x=>x[0]===key) || styles()[2];
  let prefs={...defaults},saving=0,sequence=Promise.resolve(),transition=null;
  let runningTurn=null,activeDialog=null,previousCard=null,idleTimer=0,readTimer=0;
  const quiet = () => system.matches || prefs.reduce;
  const enabled = () => !quiet() && prefs.ui;
  const delay = ms => ms/Number(prefs.speed);
  function restore(o) {
    if(!saving) prefs={...defaults,...o.motion_lab};
  }
  function sync() {
    const moving=enabled();
    if(!moving)Gestures.clean();
    root.style.setProperty('--motion',moving&&S.style!=='standard'?String(2.25/Number(prefs.speed)):'0.001');
    root.dataset.labUi=moving?'on':'off';
    root.dataset.labDepth=!quiet()&&prefs.depth&&prefs.quality!=='flat'?'on':'off';
    root.dataset.labAir=!quiet()&&prefs.ambient?'on':'off';
    root.dataset.labStill=quiet()?'on':'off';
    root.style.setProperty('--lab-beat',delay(1)+'ms');
    if(quiet()||prefs.quality==='flat')Space.finish();
    if(!prefs.ambient||quiet())root.dataset.labAwake='no';
    syncWaterCovers($('grid'));
    updateButtons();WallIdle.sync();
  }
  function updateButtons() {
    const open=$('lab-open'),space=$('lab-space'),light=$('lab-light');
    root.dataset.labScene=Space.active()?'on':'off';
    if(open){
      open.title=L('切換風格與調整動效','Styles and motion')+Toolbox.keyHint('open');
      fill(open,mark('layers'),h('span',{text:definition(S.style)[1]}));
      open.setAttribute('aria-label',L('風格與動效','Styles and motion')+' · '+definition(S.style)[1]);
    }
    if(space){
      const flat=prefs.quality==='flat',scene=Space.active();
      const name=scene?L('卡片牆','Work wall'):flat?L('純 2D','2D only'):L('3D 空間','3D space');
      fill(space,mark(scene?'flat':flat?'off':'cube'),h('span',{text:name}));
      space.disabled=!flat&&!scene&&!S.cards.length&&!Pins.count();
      space.setAttribute('aria-label',name);
      space.setAttribute('aria-pressed',String(scene));
      space.title=flat?L('開啟動效設定','Motion settings'):scene||quiet()?name:
        L('將卡片拖到這裡，或聚焦卡片後按 Alt + B','Drag a card here or focus a card and press Alt + B');
    }
    if(light){
      const text=isDark()?L('淺色','Light'):L('深色','Dark');
      light.title=text;light.setAttribute('aria-label',text);
      fill(light,icon('theme'),h('span',{text}));
    }
    Desk.sync();
    const jump=$('lab-jump');
    if(jump){
      jump.disabled=!S.cards.length;
      jump.title=L('跳至第幾張','Jump to card position');
      jump.setAttribute('aria-label',jump.title);
    }
    Toolbox.sync();
  }
  function button(id,key,text,fn,cls=''){
    return h('button',{id,type:'button',class:'lab-button '+cls,onclick:fn,title:text,'aria-label':text},mark(key),h('span',{text}));
  }
  // Existing EA drags are references to internal cards. Do not accept
  // external files or inspect the desktop drag payload. Keep a batch intact.
  function viewerButton(){
    const button3d=button('lab-space','cube',L('3D 空間','3D space'),()=>prefs.quality==='flat'?open('motion'):Space.toggle(),'lab-action lab-space');
    const valid=()=>S.dragCards&&S.dragOrigin?.isConnected&&!Space.active()&&prefs.quality!=='flat'&&!quiet();
    button3d.addEventListener('dragover',e=>{
      if(!valid())return;
      e.preventDefault();e.dataTransfer.dropEffect='copy';button3d.classList.add('drop-hot');
    });
    button3d.addEventListener('dragleave',()=>button3d.classList.remove('drop-hot'));
    button3d.addEventListener('drop',e=>{
      if(!valid())return;
      e.preventDefault();e.stopPropagation();
      const source=S.dragOrigin;endCardDrag();Space.handle(source);
    });
    return button3d;
  }
  function toolbar(search){
    const jump=button('lab-jump','position',L('跳至','Jump'),()=>Windowed.jump(),'lab-jump');
    const controls=[
      button('lab-open','layers',definition(S.style)[1],()=>open(),'lab-open'),
      viewerButton(),Pins.control(),Desk.launcher('main'),jump];
    return S.overview?.lab_tools?Toolbox.mount(search,controls):h('div',{class:'lab-search-row'},search,controls);
  }
  function rail(){
    return h('div',{class:'lab-rail-wrap'},
      button('lab-menu','menu',L('導覽','Navigation'),()=>drawer(!$('app').classList.contains('lab-drawer'))),
      h('button',{type:'button',class:'lab-rail-studio',title:L('切換風格與動效','Change style and motion'),onclick:()=>open()},mark('layers',15),L('風格與動效','STYLES'),h('b',{text:'2.0.1'})));
  }
  // Keep the native actions and their individual confirmation dialogs in charge.
  // On small walls expose the same actions in a menu beside the selection count.
  function batchMenu(buttons){
    const clear=buttons.at(-1);
    const openMenu=e=>{
      const anchor=e.currentTarget;
      if($('layer').querySelector('.lab-batch-list')){closeLayer();return}
      const options=buttons.slice(0,-1).filter(Boolean).map(b=>
        h('button',{class:b.className,type:'button',disabled:b.disabled,title:b.title,
          onclick:()=>{closeLayer();anchor.focus({preventScroll:true});if(b.isConnected)b.click()}},b.textContent));
      const menu=h('div',{class:'lab-batch-list',onkeydown:event=>{
        if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeLayer();anchor.focus({preventScroll:true});return}
        if(event.key==='Tab'){setTimeout(()=>{if(menu.isConnected&&!menu.contains(document.activeElement))closeLayer()});return}
        if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
        event.preventDefault();event.stopPropagation();
        const i=options.indexOf(event.target),n=options.length;
        options[event.key==='Home'?0:event.key==='End'?n-1:(i+(event.key==='ArrowUp'?-1:1)+n)%n].focus();
      }},options);
      popover(anchor,menu);
      menu.parentNode.setAttribute('aria-label',anchor.textContent);
      options[0].focus({preventScroll:true});
    };
    return h('div',{class:'lab-batch-short'},
      h('button',{class:'btn btn-small',type:'button','aria-haspopup':'dialog','data-pop':'batch',onclick:openMenu},
        L('批次操作','Actions'),icon('down',14)),
      h('button',{class:'btn btn-small',type:'button',title:clear.textContent,'aria-label':clear.textContent,onclick:clearSelection},icon('close',16)));
  }
  function settingsEntry(){
    return h('div',{class:'lab-settings-row'},button('lab-settings','motion',L('風格與動效','Styles and motion'),()=>open('motion')),
      h('span',{class:'hint',text:L('調整 2D 動畫、環境效果與 3D 畫質。','Adjust 2D motion, atmosphere and 3D quality.')}));
  }
  function drawer(show){
    const app=$('app'),b=$('lab-menu');
    app.classList.toggle('lab-drawer',show);b?.setAttribute('aria-expanded',String(show));
    $('lab-shade')?.remove();
    if(show){
      document.body.append(h('button',{type:'button',id:'lab-shade','aria-label':L('收起導覽','Close menu'),onclick:()=>drawer(false)}));
      $('rail').querySelector('.nav')?.focus({preventScroll:true});
    }
    $('main').inert=show;
  }
  function cancelTurn(){
    if(!runningTurn)return;
    runningTurn.cancel();runningTurn=null;
  }
  function turn(shot,reverse,ms){
    // A curved seam in front of the outgoing view casts a shadow onto the next page.
    cancelTurn();
    const area=$('main').getBoundingClientRect();
    const left=area.left,w=innerWidth-left;
    Object.assign(shot.style,{width:'100vw',height:'100vh',zIndex:44});
    const seam=h('div',{class:'lab-turn-edge','aria-hidden':'true'});
    document.body.append(seam);
    let raf=0;
    const stop=()=>{cancelAnimationFrame(raf);seam.remove();shot.remove()};
    runningTurn={cancel:stop};
    const start=performance.now();
    const frame=now=>{
      const t=Math.min(1,(now-start)/ms);
      if(!shot.isConnected||t>=1){cancelTurn();return}
      const progress=t*t*(3-2*t),lift=Math.sin(Math.PI*progress);
      const x=left+w*(reverse?progress:1-progress),slant=lift*49*(reverse?1:-1);
      const top=x+slant,bottom=x-slant,edge=reverse?innerWidth:left;
      shot.style.clipPath='polygon('+edge+'px 0,'+top+'px 0,'+bottom+'px 100%,'+edge+'px 100%)';
      seam.style.transform='translateX('+(x-53)+'px) skewX('+Math.atan(-slant*2/innerHeight)+'rad) scaleX('+((reverse?-1:1)*lift)+')';
      seam.style.opacity=lift;
      raf=requestAnimationFrame(frame);
    };
    frame(start);
  }
  function place() {
    const box=$('wall-scroll');
    if(!box||S.route!=='wall')return null;
    if(box.scrollTop>0&&box.scrollHeight-box.scrollTop-box.clientHeight<=2)return {bottom:true};
    const rect=box.getBoundingClientRect();
    const n=[...$('grid').querySelectorAll(':scope > .card')].find(e=>e.getBoundingClientRect().bottom>rect.top+1);
    return n?{n,y:n.getBoundingClientRect().top-rect.top}:null;
  }
  function align(saved){
    const box=$('wall-scroll');
    if(box&&saved?.bottom){box.scrollTop=box.scrollHeight;return}
    if(box&&saved?.n?.isConnected&&S.route==='wall'){
      box.scrollTop+=saved.n.getBoundingClientRect().top-box.getBoundingClientRect().top-saved.y;
    }
  }
  // Some fonts cause the browser to scroll the caret into view again when
  // line boxes are reconstructed. Preserve the reader's scroll, without
  // replacing any text or disturbing composition and browser undo history.
  function readingPosition(){
    const el=document.activeElement;
    if(!el?.matches('textarea,input[type=text],input[type=search]'))return ()=>{};
    const top=el.scrollTop,left=el.scrollLeft,first=el.selectionStart,last=el.selectionEnd;
    let moved=false;
    const abort=new AbortController();
    const interrupt=()=>{moved=true;abort.abort()};
    for(const type of ['beforeinput','keydown','pointerdown','wheel','compositionstart','blur'])el.addEventListener(type,interrupt,{capture:true,passive:true,signal:abort.signal});
    const restoreScroll=()=>{
      if(moved||el!==document.activeElement||!el.isConnected||first!==el.selectionStart||last!==el.selectionEnd)return;
      if(el.scrollTop!==top)el.scrollTop=top;
      if(el.scrollLeft!==left)el.scrollLeft=left;
    };
    return ()=>{
      restoreScroll();
      requestAnimationFrame(()=>{restoreScroll();abort.abort()});
    };
  }
  const itinerary=()=>S.overview?.archive?[...styles(),postmark()]:styles();
  function neighbour(by,reader=false){
    const list=reader?itinerary():styles(),i=list.findIndex(x=>x[0]===S.style);
    if(i<0)return by<0?list[list.length-1]:list[0];
    return list[(i+by+list.length)%list.length];
  }
  function change(values,present=false,source=null,leaving=null) {
    saving++;
    const work=async()=>{
      const prior=S.overview.archive?.path;
      await api('/api/settings',values);
      if(prior!==S.overview.archive?.path)return;
      // Direct comparison captures the actual outgoing object, not an
      // intermediate wall. Esc or a pending edit can still dismiss the viewer.
      // Keep the outgoing object in place while its aperture closes.
      Bridge.cancel();Folio.settle();cancelTurn();clearTilt();Ink.stop();endWallMotion();
      transition?.skipTransition();transition=null;Passage.clear();
      const prev=S.style;
      const different=(values.style&&values.style!==S.style)||(values.theme&&values.theme!==S.theme)||(values.palette&&values.palette!==S.palette);
      const next={...prefs,...values.motion_lab};
      const draw=(hold=false)=>{
        leaving?.release();
        const stillHere=!source||source.stage.isConnected;
        const ticket=stillHere&&source?.ticket;
        if(stillHere)Space.finish();
        const pos=place(),y=$('page').scrollTop,restoreRead=readingPosition();
        const headerReady=$('wall').dataset.sig===wallSignature();
        for(const key of ['theme','style','palette'])if(values[key])S.overview[key]=S[key]=values[key];
        S.overview.motion_lab=prefs=next;
        applyChrome();
        if(headerReady)$('wall').dataset.sig=wallSignature();
        if(S.route==='settings'){refreshDisplay();$('page').scrollTop=y}
        if(typeof queueFit==='function')queueFit();
        Windowed.remeasure();align(pos);restoreRead();wake();
        if(present&&!leaving?.interrupted&&stillHere&&S.route==='wall'&&!activeDialog&&!$('layer').children.length&&!quiet()&&prefs.quality!=='flat'){
          if(ticket&&!Pins.active(ticket.id)&&!Windowed.keep(ticket.ix,ticket.id))return;
          return Space.start(false,true,hold,source?.anchor,false,ticket||null);
        }
      };
      if(!different||leaving?.interrupted||system.matches||next.reduce||!next.ui||document.hidden)return draw();
      const key=values.style||S.style;
      const vt=transition=Passage.run(prev,key,key===prev,!!source?.ticket,draw,!!leaving);
      const finish=()=>{
        if(transition!==vt)return;
        transition=null;Passage.clear();Space.reveal();
      };
      vt.finished.then(finish,finish);
      await vt.updateCallbackDone;
    };
    sequence=sequence.then(work).catch(e=>toast(e.message,'error')).finally(()=>{leaving?.release();saving--});
    return sequence;
  }
  function thumbnail(key,canvas){
    const ctx=canvas.getContext('2d');if(!ctx)return;
    const [, , , ,bg,accent]=definition(key);
    ctx.scale(2,2);ctx.fillStyle=bg;ctx.fillRect(0,0,240,76);
    const line=(x,y,a,b,width,color)=>{ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()};
    ctx.save();ctx.translate(120,38);
    switch(key){
      case 'dragon':{
        // A compact, independently drawn portrait for the flat reader.
        const oval=(x,y,w,h,tint,a=0)=>{
          ctx.beginPath();ctx.ellipse(x,y,w,h,a,0,Math.PI*2);ctx.fillStyle=tint;ctx.fill();
        };
        const sky=ctx.createLinearGradient(0,-38,0,51);
        sky.addColorStop(0,'#151e46');sky.addColorStop(.67,'#3a5097');sky.addColorStop(1,'#cd9fc7');
        ctx.fillStyle=sky;ctx.fillRect(-120,-38,240,76);
        for(let i=0;i<57;i++)oval(Math.sin(i*84)*118,Math.cos(i*24)*36,.71,.71,'#fffb');
        for(const f of [-1,1]){
          for(let j=0;j<3;j++){
            const x=(49+12*Math.sin(j*2+f))*f,y=(j-1)*22;
            oval(x,y,7,7,'#d7faff47');ctx.strokeStyle='#bafafebd';ctx.lineWidth=1;ctx.stroke();
            oval(x-3,y-2.9,1.6,1,'#fff',-.74);
          }
          oval(f*13,28,6,5,'#ac9dd9');
        }
        const body=ctx.createLinearGradient(0,-20,0,31);
        body.addColorStop(0,'#ffffff');body.addColorStop(.72,'#e8e5ff');body.addColorStop(1,'#c4bcf9');
        oval(0,7,27,23,body);
        for(const f of [-1,1]){
          ctx.fillStyle=body;ctx.beginPath();ctx.moveTo(f*11,-9);
          ctx.bezierCurveTo(f*18,-16,f*21,-27,f*15,-35);
          ctx.bezierCurveTo(f*28,-30,f*29,-4,f*18,-4);ctx.closePath();ctx.fill();
          oval(f*7,4,1.86,1.68,'#372751');
          const x=f*11;
          ctx.beginPath();ctx.moveTo(x-5,9);ctx.quadraticCurveTo(x-5,18,x,18);
          ctx.quadraticCurveTo(x+5,18,x+5,9);ctx.closePath();ctx.fillStyle='#bba8eb';ctx.fill();
          ctx.lineWidth=1.73;ctx.strokeStyle='#342452';ctx.stroke();
          line(x-6,9,x+6,9,2,'#342452');
          line(0,19,f*1.7,20,1.3,'#342452');line(f*1.7,20,f*3.5,19,1.3,'#342452');
        }
        oval(17,-11,4.5,4.5,'#ffc774');oval(17,-11,3,3,'#55518d');
        line(17,-13.5,17,-8.5,1,'#fff');line(14.5,-11,19.5,-11,1,'#fff');break;
      }
      case 'reload':
        {const glow=ctx.createRadialGradient(0,-57,4,0,-48,112);glow.addColorStop(0,'#46dbff');glow.addColorStop(1,'#022134');ctx.fillStyle=glow;ctx.fillRect(-120,-38,240,76);
        for(let i=0;i<21;i++){
          ctx.beginPath();
          for(let x=-124;x<125;x+=2)ctx.lineTo(x,Math.sin(x*.054+i*.107)*15+Math.cos(x*.025-i*.11)*8+i*1.6-13);
          ctx.strokeStyle=i===0?'#c2fbff':'#66e7ff94';ctx.lineWidth=.72;ctx.stroke();
        }}break;
      case 'paper':
        ctx.rotate(-.105);
        for(let i=0;i<4;i++){
          ctx.fillStyle=['#ad4025','#c1905d','#d8bf9e','#fffae9'][i];
          ctx.shadowColor='#49281966';ctx.shadowBlur=10;
          ctx.fillRect(-83+i*5,-30+i*5,131,93);ctx.shadowBlur=0;
        }
        for(let j=0;j<6;j++)line(-55,2+j*7,42,2+j*7,.55,'#775a436b');
        ctx.strokeStyle='#b33d21';ctx.lineWidth=2;ctx.beginPath();ctx.arc(32,6,15,0,Math.PI*2);ctx.stroke();
        ctx.fillStyle=accent;ctx.font='bold 14px Georgia';ctx.fillText('EA',21,11);break;
      case 'standard':
        for(let j=0;j<3;j++){ctx.fillStyle=j===1?accent:'#fff';ctx.fillRect(j*46-65,-21,39,44);ctx.fillStyle='#181a20';ctx.fillRect(j*46-60,-15,28,6);ctx.fillRect(j*46-60,0,20,2);ctx.fillRect(j*46-60,7,25,2)}break;
      case 'slash':
        for(let j=-5;j<=5;j++)line(-25+j*21,49,25+j*21,-49,j%3===0?17:5,j%2?accent:'#f9f4df');break;
      case 'phantom':
        for(let j=0;j<26;j++){
          ctx.rotate(Math.PI/13);ctx.fillStyle=j%3===0?'#fff7e8':accent;
          ctx.beginPath();ctx.moveTo(1,0);ctx.lineTo(170,-26);ctx.lineTo(160,-3);ctx.fill();
        }
        ctx.fillStyle='#11111a';ctx.beginPath();for(let j=0;j<16;j++){ctx.rotate(Math.PI/8);ctx.lineTo(j%2?15:34,0)}ctx.fill();break;
      case 'revival':
        for(let j=0;j<7;j++){ctx.fillStyle=['#f6d718','#09cab5','#5bda85','#ff757f','#ff3765','#246aff','#c9d5da'][j];ctx.fillRect(-120+j*35,-38,35,76)}
        for(let j=-38;j<40;j+=3)line(-120,j,120,j,1,'#041f3050');ctx.fillStyle=bg;ctx.beginPath();ctx.roundRect(-38,-21,76,42,15);ctx.fill();ctx.fillStyle=accent;ctx.font='bold 17px Consolas';ctx.fillText('ON AIR',-28,6);break;
      case 'viridian':
        for(let j=0;j<8;j++){ctx.strokeStyle=accent;ctx.globalAlpha=1-j*.108;ctx.lineWidth=j===0?3:.8;ctx.beginPath();ctx.moveTo(0,-29-j*5);ctx.lineTo(20+j*8,0);ctx.lineTo(0,29+j*5);ctx.lineTo(-20-j*8,0);ctx.closePath();ctx.stroke()}
        ctx.globalAlpha=1;line(-120,25,120,-27,1.8,'#f8415a');break;
      case 'neko':
        for(let j=0;j<3;j++){ctx.strokeStyle=j===1?'#7af3ff':accent;ctx.beginPath();ctx.ellipse(0,0,89,15+j*4,-.23+j*.14,0,Math.PI*2);ctx.stroke()}
        ctx.fillStyle=accent;ctx.beginPath();ctx.arc(0,1,19,0,7);ctx.fill();for(const s of [-1,1]){ctx.beginPath();ctx.moveTo(s*19,-24);ctx.lineTo(s*3,-14);ctx.lineTo(s*18,0);ctx.fill()}
        for(const s of [-1,1])line(s*7,-3,s*7,4,3,bg);break;
      case 'cyberpunk':
        for(let j=-6;j<=6;j++)line(j*17,6,j*17+18,-16,j%3===0?10:2,accent);
        line(-120,13,120,13,1,'#00e4ff');line(-45,20,67,20,4,'#ed2443');break;
    }
    ctx.restore();
  }
  function open(tab='styles'){
    if(activeDialog||$('lab-pin-board')||$('layer').children.length||!S.overview?.archive)return;
    Space.leaveIdle();drawer(false);transition?.skipTransition();
    const savedFocus=document.activeElement;
    const caret=typeof savedFocus?.selectionStart==='number'?{
      start:savedFocus.selectionStart,end:savedFocus.selectionEnd,dir:savedFocus.selectionDirection,
      top:savedFocus.scrollTop,left:savedFocus.scrollLeft
    }:null;
    const selected={style:S.style,palette:S.palette,theme:S.theme},draft={...prefs};
    const dlg=activeDialog=h('dialog',{id:'lab-dialog','aria-labelledby':'lab-title'});
    const close=(apply=false)=>{
      // Keep the visual sheet below the outgoing aperture, even on a slow
      // settings write. Focus, Escape and pointer input return immediately.
      const hold=apply===true&&draft.ui&&!draft.reduce&&!system.matches&&!document.hidden&&
        (selected.style!==S.style||selected.theme!==S.theme||selected.palette!==S.palette);
      const exit=hold?Passage.holdDialog(dlg):null;
      if(!exit){dlg.close();dlg.remove()}
      activeDialog=null;
      if(savedFocus?.isConnected){
        savedFocus.focus({preventScroll:true});
        if(caret){
          savedFocus.setSelectionRange(caret.start,caret.end,caret.dir);
          savedFocus.scrollTop=caret.top;savedFocus.scrollLeft=caret.left;
        }
      }
      return exit;
    };
    const apply=present=>{
      commitSound();
      const exit=close(true);
      change({...selected,motion_lab:draft},present,null,exit);
    };
    const options=h('div',{class:'lab-prefs'}),themes=h('div',{class:'lab-themes'});
    // Help stays opt-in. The stamps are also selectors: choose a gesture
    // and open that mechanism without going back to the theme grid.
    const manual=h('section',{class:'lab-guide'});
    const index=h('div',{class:'lab-handbook'});
    const pages=[
      ['◆',L('3D 快捷卡片','3D shortcuts'),L('從詳情按「固定到 3D」，或按圖釘挑選、調整順序。清除固定只清除快捷，不會刪掉卡片。','Pin from the detail panel or use the pin button to choose and arrange shortcuts. Clearing pins leaves all records intact.')],
      ['Alt + B',L('選一張卡出發','Start with a card'),L('把卡片拖到工具列的 3D 空間，或讓卡片取得焦點後按 Alt + B。','Drag a card to the 3D button or focus it and press Alt + B.')],
      ['B',L('翻找','Browse'),L('也可以先選下方一枚印記，再按「套用並看 3D」。試試輕拉放手，或在放手前加速。','Select a seal below and choose Apply & view 3D. Pull gently to return or flick to lift the record.')],
      ['R',L('收放途中折返','Reverse in flight'),L('卡片正在收放時，按住拖動可控制進度，輕點或按 R 折返。石碑翻找時，R 會循線去看下一張。這一組看完後，再按 R 到卡牆找其他關聯。','Hold and drag to scrub the moving cards. Tap or press R to reverse. In the monolith, R follows unvisited branches. Once all are seen, press R again to look for other matches on the wall.')],
      [Toolbox.key('compare')||'A / B',L('兩張卡一起看','Compare two cards'),L('在卡牆選兩張或直接開啟對照台。手寫可復原，存為筆記會另建一張卡。試試在石碑上拉動紅線，等指示變綠再放開。','Select two cards or open Compare. Undo ink or save it to a new note. In the monolith, pull a thread until the bar turns green and let go.')],
      ['☾',L('跟龍泡泡說晚安','Say goodnight'),L('在龍泡泡的 3D 畫面點「晚安」，睡熟後移動滑鼠或點「叫醒」。在動效設定選它要拿的卡。','Choose Goodnight on the dragon stage. Let it drift off, then move the pointer or choose Wake. Pick the preferred card in Motion.')],
      ['Z',L('翻面','Flip'),L('閱讀時點左上角主題名，帶著卡片去下一站。翻面能看這次的旅印，關閉視窗後清除。','While reading, pick the theme name to travel. Flip the card to see its stamps. Closing this window clears them.')]
    ];
    const tips=h('div',{class:'lab-guide-tips'});
    for(const [key,name,tip] of pages){
      tips.append(h('div',{},h('kbd',{text:key}),h('div',{},h('b',{text:name}),h('small',{text:tip}))));
    }
    const direction=h('p',{class:'lab-guidance'});
    const foot=h('div',{class:'lab-guide-tail'},
      h('span',{},h('kbd',{text:'P'}),L('慢看','Inspect')),
      h('span',{},h('kbd',{text:'G'}),L('慢看時切換灰階','Grayscale during inspection')),
      h('span',{},h('kbd',{text:'R'}),L('沿石碑紅線跳轉','Follow a red thread')),
      h('span',{},h('kbd',{text:'Esc'}),L('返回','Return')));
    manual.append(tips,index,direction,foot);
    const fillGuide=()=>{
      if(index.childElementCount)return;
      const order=['paper','phantom','reload','cyberpunk','revival','slash','standard','viridian','neko','dragon'];
      const available=itinerary().sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0]));
      for(const [k,name,palette,theme] of available){
        const [zh,en]=handScores[k]||handScores.standard;
        const imprint=Verso.stamp(k,0);
        const button=h('button',{type:'button','data-guide':k,
          onclick:()=>{if(selected.style!==k)Object.assign(selected,{style:k,theme,palette});refreshPick()}},
          h('i',{'aria-hidden':'true'},imprint.firstChild),h('span',{},h('b',{text:name}),h('small',{text:L(zh,en)})),mark('check',14));
        button.style.setProperty('--dye',imprint.style.getPropertyValue('--dye'));
        index.append(button);
      }
    };
    const updateGuide=()=>{
      for(const b of index.children)b.setAttribute('aria-pressed',String(b.dataset.guide===selected.style));
      const off=system.matches||draft.reduce||draft.quality==='flat';
      direction.hidden=!off;
      if(off)direction.textContent=system.matches?L('系統目前啟用減少動態效果。','The system requests reduced motion.'):
        L('純 2D 或減少動態效果時，3D 玩法會暫停。','The 3D controls pause in 2D or reduced motion mode.');
    };
    const tabs=h('div',{class:'lab-tabs'});
    const present=h('button',{class:'lab-present',type:'button',
      title:L('套用主題並停在可旋轉的 3D 場景','Apply this theme and open its interactive scene'),
      onclick:()=>apply(true)},
      mark('cube',16),L('套用並看 3D','Apply & view 3D'));
    const showPresent=()=>{
      present.hidden=themes.hidden&&manual.hidden||S.route!=='wall'||(!S.cards.length&&!Pins.count())||!Space.room($('wall-scroll'))||
        draft.quality==='flat'||draft.reduce||system.matches;
    };
    const selectTab=id=>{
      themes.hidden=id!=='styles';options.hidden=id!=='motion';manual.hidden=id!=='guide';
      if(!manual.hidden){fillGuide();updateGuide()}
      if(themes.parentElement)themes.parentElement.scrollTop=0;
      showPresent();
      for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.tab===id));
    };
    for(const [id,title] of [['styles',L('主題','Themes')],['motion',L('動效與效能',innerWidth<394?'Motion':'Motion & performance')],['guide',L('玩法','Guide')]])
      tabs.append(h('button',{type:'button','data-tab':id,onclick:()=>selectTab(id)},title));
    const grid=h('div',{class:'lab-style-grid'}),lights=h('div',{class:'lab-modes'});
    let guest;
    const refreshPick=()=>{
      if(!manual.hidden&&index.childElementCount)updateGuide();
      if(guest)guest.setAttribute('aria-pressed',String(selected.style==='dragon'));
      for(const b of grid.children)b.setAttribute('aria-pressed',String(b.dataset.look===selected.style));
      for(const b of lights.children)b.setAttribute('aria-pressed',String(b.dataset.tone===selected.theme));
    };
    for(const [id,name,palette,tone] of styles()){
      const pic=h('canvas',{width:480,height:152,'aria-hidden':'true'});
      thumbnail(id,pic);
      grid.append(h('button',{type:'button','data-look':id,onclick:()=>{if(selected.style!==id)Object.assign(selected,{style:id,palette,theme:tone});refreshPick()}},
        pic,h('span',{},name,mark('check',15))));
    }
    for(const [id,name] of [['light',L('淺色','Light')],['warm',L('暖白','Warm')],['dark',L('深色','Dark')],['warmdark',L('暖黑','Warm dark')]]){
      lights.append(h('button',{type:'button','data-tone':id,text:name,onclick:()=>{selected.theme=id;refreshPick()}}));
    }
    themes.append(grid);
    if(S.overview.archive){
      const [style,name,palette,theme]=postmark(),pic=h('canvas',{width:480,height:152,'aria-hidden':'true'});
      thumbnail(style,pic);
      guest=h('button',{type:'button',class:'lab-postmark','data-guest':style,
        onclick:()=>{if(selected.style!==style)Object.assign(selected,{style,palette,theme});refreshPick()}},
        pic,h('span',{class:'lab-letter-word'},h('b',{text:name}),h('small',{text:L('彩蛋  /  GPT BUBBLE','BONUS  /  GPT BUBBLE')})),mark('check',15));
      themes.append(guest);
    }
    themes.append(lights);refreshPick();
    const acoustic=h('input',{type:'checkbox',name:'contact-sound',checked:ArchiveSound.enabled});
    const localSound=h('label',{class:'lab-switch'},h('span',{},
      h('b',{text:L('3D 觸碰音效','3D touch sounds')}),
      h('small',{text:L('只在這次開啟時有效。翻紙、轉動旋鈕、收下卡片時輕響，待機保持安靜。','This window only. Soft paper, dials and card landings. Silent at rest.')})),acoustic);
    const commitSound=()=>ArchiveSound.set(acoustic.checked&&!acoustic.disabled,selected.style);
    const controls={};
    const reflect=()=>{
      const stop=system.matches||draft.reduce;
      acoustic.disabled=stop||draft.quality==='flat'||typeof AudioContext==='undefined';
      localSound.classList.toggle('lab-muted',acoustic.disabled);
      showPresent();
      for(const [id,el] of Object.entries(controls)){
        el.disabled=id!=='reduce'&&id!=='quality'&&(stop||(draft.quality==='flat'&&['depth','stats','intro','idle','recall'].includes(id)));
        el.closest('label').classList.toggle('lab-muted',el.disabled);
      }
    };
    const toggle=(id,label,sub)=>{
      const box=controls[id]=h('input',{type:'checkbox',name:id,checked:draft[id],onchange:()=>{draft[id]=box.checked;reflect()}});
      options.append(h('label',{class:'lab-switch'},h('span',{},h('b',{text:label}),h('small',{text:sub})),box));
    };
    const choose=(id,label,arr)=>{
      const el=controls[id]=h('select',{name:id,onchange:()=>{draft[id]=el.value;reflect()}},arr.map(([value,name])=>h('option',{value,text:name})));
      el.value=draft[id];return h('label',{class:'lab-dropdown'},label,el);
    };
    options.append(h('div',{class:'lab-options'},
      choose('quality',L('3D 畫質','3D quality'),[['auto',L('自動','Adaptive')],['high',L('精緻','High')],['mid',L('均衡','Balanced')],['low',L('節能','Eco')],['flat',L('純 2D','2D only')]]),
      choose('speed',L('動畫速度','Motion speed'),['0.75','1','1.5','2'].map(v=>[v,v+'×']))));
    const idle=choose('idle',L('閒置自動收回','Return to 3D after inactivity'),[
      ['off',L('關閉','Off')],['30',L('30 秒','30 seconds')],['60',L('1 分鐘','1 minute')],
      ...[3,5,10,15].map(n=>[String(n*60),L(n+' 分鐘',n+' minutes')])
    ]);
    idle.classList.add('lab-stow');
    idle.append(h('small',{text:L('只在卡片牆閒置時收回。移動滑鼠展開，點按立即返回。','Only on an idle wall. Move to unfold, or tap to return immediately.')}));
    const recall=choose('recall',L('翻找與喚醒時優先拿','First card on browse or wake'),[
      ['recent',L('此視窗最近讀過的卡','Last read in this window')],['pins',L('第一張固定卡','First pin')],
      ['desk',L('對照書籤的 A 卡','Bookmarked A')],['first',L('照目前順序','Use display order')]
    ]);
    recall.classList.add('lab-stow');
    recall.append(h('small',{text:L('從台上最多六張中選。優先卡不在時就從第一張開始，不會捲動卡牆。','Chooses among the displayed cards. Falls back to the first card without scrolling the wall.')}));
    options.append(idle,recall);
    toggle('ui',L('介面動畫','Interface motion'),L('換頁、篩選與卡片重排','Page changes, filters and card movement'));
    toggle('depth',L('卡片景深','Card depth'),L('游標移動時，封面輕微傾斜','Gently tilt the cover with the pointer'));
    toggle('ambient',L('環境動效','Atmosphere'),L('閱讀或閒置時會自動暫停','Pauses while reading or idle'));
    toggle('intro',L('啟動時展開','Intro on launch'),L('可按 Esc 略過，落位後停止 3D 繪製','Skip with Esc. Rendering stops when cards land.'));
    toggle('stats',L('顯示效能','Performance display'),L('顯示 3D 幀率與畫質。互動時加快更新，靜止後節能。','Show 3D frame rate and quality. Scenes update more often during interaction and less at rest.'));
    options.append(localSound);
    toggle('reduce',L('減少動態效果','Reduce motion'),system.matches?L('已依作業系統偏好停用動效','Disabled by the system setting'):L('保留配色與功能，關閉自動動畫','Keep colours and controls without automatic movement'));
    reflect();
    const reset=h('button',{type:'button',class:'lab-reset',text:L('還原動效預設值','Reset motion'),onclick:()=>{
      Object.assign(draft,defaults);acoustic.checked=false;
      for(const [id,el] of Object.entries(controls))if(el.type==='checkbox')el.checked=draft[id];else el.value=draft[id];
      reflect();
    }});
    options.append(reset);
    const ok=h('button',{type:'button',class:'lab-apply',text:L('套用','Apply'),onclick:()=>{
      apply(false);
    }});
    dlg.append(h('div',{class:'lab-dialog-head'},h('div',{},h('small',{text:'ENGINEERING ARCHIVE   /   2.0.1'}),h('h2',{id:'lab-title',text:L('風格與動效','Styles and motion')})),
      h('button',{type:'button',onclick:close,'aria-label':L('關閉','Close')},mark('close'))),
      tabs,h('div',{class:'lab-dialog-scroll'},themes,options,manual),
      h('div',{class:'lab-foot'},h('span',{text:L('僅套用到此資料庫','Saved to this archive')}),h('button',{type:'button',onclick:close},L('取消','Cancel')),present,ok));
    dlg.oncancel=e=>{e.preventDefault();close()};
    dlg.onkeydown=e=>e.stopPropagation();
    dlg.onclick=e=>{
      if(e.target!==dlg)return;
      const r=dlg.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();
    };
    document.body.append(dlg);selectTab(tab);dlg.showModal();
    tabs.querySelector('[data-tab="'+tab+'"]').focus({preventScroll:true});
    if(enabled())dlg.animate([{opacity:0,transform:'translateY(9px)'},{opacity:1,transform:'none'}],{duration:delay(180),easing:EASE_OUT});
  }
  function wake(){
    if(quiet()||!prefs.ambient||document.hidden||S.route!=='wall'||S.detailId||Space.active()||activeDialog)return;
    if(root.dataset.labAwake!=='yes')root.dataset.labAwake='yes';
    clearTimeout(idleTimer);idleTimer=setTimeout(()=>root.dataset.labAwake='no',14000);
  }
  // Coalesce high-polling mouse input. Don't force layout on the input
  // path, and never replay a hover after a click, scroll or style change.
  let tiltFrame=0,tiltTarget=null,tiltX=0,tiltY=0;
  function clearTilt(){
    if(tiltFrame)cancelAnimationFrame(tiltFrame);
    tiltFrame=0;tiltTarget=null;
    if(!previousCard)return;
    previousCard.classList.remove('lab-tilt');
    previousCard.style.removeProperty('--lab-x');previousCard.style.removeProperty('--lab-y');
    previousCard=null;
  }
  function paintTilt(){
    const card=tiltTarget;
    tiltFrame=0;tiltTarget=null;
    if(!card?.isConnected||document.hidden||Space.active()||root.dataset.labDepth==='off'||
       !card.matches(':hover')){clearTilt();return}
    const r=card.getBoundingClientRect();
    if(!r.width||!r.height){clearTilt();return}
    if(card!==previousCard){
      clearTilt();card.classList.add('lab-tilt');previousCard=card;
    }
    card.style.setProperty('--lab-x',((tiltX-r.left)/r.width-.5).toFixed(3));
    card.style.setProperty('--lab-y',((tiltY-r.top)/r.height-.5).toFixed(3));
  }
  function ready(){
    const air=h('div',{class:'lab-air','aria-hidden':'true'});
    for(let i=0;i<16;i++){
      const mote=h('i');
      mote.style.setProperty('--i',i);mote.style.left=(i*43%97+1)+'%';mote.style.top=(i*31%85+2)+'%';
      air.append(mote);
    }
    $('main').prepend(air);wake();
    system.addEventListener('change',()=>{sync();clearTilt();if(quiet()){transition?.skipTransition();cancelTurn()}});
    window.addEventListener('resize',()=>{if(innerWidth>900)drawer(false);clearTilt()});
    document.addEventListener('visibilitychange',()=>{clearTilt();root.dataset.labAwake='no';if(!document.hidden)wake()});
    document.addEventListener('keydown',e=>{
      if(e.target.closest?.('#lab-pin-board,#lab-desk,#lab-tool-settings,#lab-tool-list'))return;
      if(Toolbox.shortcut(e))return;
      if(!S.overview?.lab_tools&&!e.isComposing&&e.altKey&&!e.metaKey&&!e.ctrlKey&&e.key.toLowerCase()==='c'&&S.route==='wall'&&!$('layer').childElementCount){
        e.preventDefault();if(!e.repeat)Desk.open();return;
      }
      if(e.key==='Escape'&&$('app').classList.contains('lab-drawer')){
        e.preventDefault();e.stopImmediatePropagation();drawer(false);$('lab-menu')?.focus();return;
      }
      if(!e.isComposing&&e.keyCode!==229&&e.altKey&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&e.key.toLowerCase()==='b'&&
        e.target.matches?.('#grid > .card')&&prefs.quality!=='flat'&&!quiet()){
        e.preventDefault();if(!e.repeat)Space.handle(e.target);return;
      }
      if(!S.overview?.lab_tools&&!e.isComposing&&e.altKey&&e.key.toLowerCase()==='t'){
        e.preventDefault();open();
      }
      wake();
    },true);
    document.addEventListener('click',e=>{
      if($('app').classList.contains('lab-drawer')&&e.target.closest('#rail button:not(#lab-menu)'))drawer(false);
    },true);
    document.addEventListener('pointerdown',e=>{
      clearTilt();wake();
      if(transition&&!e.target.closest('dialog'))transition.skipTransition();
    },true);
    document.addEventListener('pointermove',e=>{
      if(root.dataset.labAwake!=='yes')wake();
      if(e.pointerType!=='mouse'||e.buttons||Space.active()||root.dataset.labDepth==='off')return;
      const card=e.target.closest('#grid > .card:not(.row-card)');
      if(!card){clearTilt();return}
      tiltTarget=card;tiltX=e.clientX;tiltY=e.clientY;
      if(!tiltFrame)tiltFrame=requestAnimationFrame(paintTilt);
    },{passive:true});
    document.addEventListener('scroll',()=>{clearTilt();clearTimeout(readTimer);readTimer=setTimeout(wake,160)},{capture:true,passive:true});
    document.documentElement.addEventListener('pointerleave',clearTilt);
    Gestures.ready();WallIdle.init();
    if(S.route==='wall'&&prefs.intro&&!quiet()&&prefs.quality!=='flat'&&S.cards.length)return Space.start(true);
  }
  return {get prefs(){return prefs},get changing(){return !!(saving||transition||activeDialog)},mark,definition,neighbour,itinerary,quiet,delay,enabled,change,toolbar,updateButtons,rail,restore,sync,batchMenu,settingsEntry,open,turn,cancelTurn,ready,clearTilt};
})();
