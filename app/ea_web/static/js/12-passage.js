/* A transition has two independent authors. The old view folds away, both
   expose a single registration mark, the new view builds from that mark.
   A moving cutout covers the renderer exchange. The live editor never leaves the DOM. */
'use strict';
const Passage=(()=>{
  const root=document.documentElement;
  const soft='cubic-bezier(.36,.15,.39,.99)',fast='cubic-bezier(.28,.44,.21,1)';
  const release='cubic-bezier(.6,.01,.82,.52)';
  // A sheet with a moving cutout. The archive remains the only live DOM.
  // In particular no WebGL buffer, editor or system control is captured by
  // a document snapshot while the next renderer is being constructed.
  const polygon=pts=>pts.map(([x,y])=>x.toFixed(3)+'% '+y.toFixed(3)+'%').join(',');
  function aperture(key,amount,opening,aspect){
    const sin=Math.sin,cos=Math.cos,t=Math.min(1,Math.max(0,amount)),k=sin(Math.PI*t);
    const sample=(n,fn)=>Array.from({length:n},(_,i)=>fn(i/n));
    const ellipse=(x,y,rx,ry,phase=0,bob=0)=>sample(72,u=>{
      const a=u*Math.PI*2,b=1+bob*sin(3*a+phase);
      return [x+rx*cos(a)*b,y+ry*sin(a)*b];
    });
    const rect=(l,y,r,b)=>[[l,y],[r,y],[r,b],[l,b]];
    switch(key){
    case 'standard':{
      const u=102*t;
      return opening?[[0,0],[u,0],[u,8],[u-5*k,15],[u-5*k,100],[0,100]]:
        [[0,100-u],[19,100-u],[24,100-u-5*k],[100,100-u-5*k],[100,100],[0,100]];
    }
    case 'slash':{
      const x=opening?134-168*t:132*(1-t),s=(opening?32:-32);
      return [[x,0],[156,0],[156,100],[x+s,100]];
    }
    case 'phantom':{
      const ox=opening?42:59,oy=opening?56:38;
      return sample(32,u=>{
        const j=Math.round(u*32),a=u*2*Math.PI+.13*(opening?-1:1)*k;
        const spike=j%2?.47:j%4?.75:1;
        const r=128*t*(1-(1-spike)*(.37+.63*k));
        return [ox+r*cos(a),oy+r*sin(a)];
      });
    }
    case 'reload':return ellipse(50+(opening?-5:6)*k,50+(opening?11:-12)*k,95*t,112*t,4*t,.078*k);
    case 'revival':{
      const x=50*Math.min(1,t*3.6),y=50*(.017*t+.983*t*t*t);
      return ellipse(50,50,x*(1+.64*t),y*(1+.64*t));
    }
    case 'viridian':{
      const r=t*103;
      return [[50-k*7,50-r],[50+r,50+7*k],[50+k*7,50+r],[50-r,50-7*k]];
    }
    case 'neko':return opening?sample(36,u=>{
      const a=2*Math.PI*u-k*.16,r=111*t*(1+k*.29*cos(6*a));
      return [50+r*cos(a),50+14*k+r*sin(a)];
    }):ellipse(50+21*(1-t),50-28*(1-t),115*t,108*t,0,.14*k);
    case 'cyberpunk':{
      const w=51*t,h=51*Math.min(1,2.6*t),j=5*k;
      return [[50-w,50-h+j],[50-w+j,50-h],[50+w-j,50-h],[50+w,50-h+j],
        [50+w,50+h-j],[50+w-j,50+h],[50-w+j,50+h],[50-w,50+h-j]];
    }
    case 'dragon':{
      const b=87*Math.hypot(1,aspect);
      return opening?ellipse(50+13*(1-t),50+42*(1-t),103*t,117*t,2*t,.085*k):
        ellipse(50-18*(1-t),50+5*(1-t),b*t/aspect,b*t,2.5*t,.052*k);
    }
    case 'paper':{
      const right=u=>[101*t+(opening?1:-1)*k*(12*(u-.5)+4*sin(Math.PI*u)),u*100];
      return [[0,0],...Array.from({length:15},(_,i)=>right(i/14)),[0,100]];
    }
    case 'tone':return ellipse(82,6,145*t,156*t);
    default:return rect(0,0,100*t,100);
    }
  }
  const scores={
    standard:[.92,soft],slash:[.84,fast],phantom:[.94,'cubic-bezier(.32,.69,.31,1)'],
    reload:[1.15,soft],revival:[1,'steps(25,end)','steps(22,end)'],
    viridian:[1.08,'cubic-bezier(.42,.05,.2,1)'],neko:[1.03,soft],
    cyberpunk:[.94,'steps(25,end)','cubic-bezier(.49,.08,.32,1)'],
    dragon:[1.08,soft],paper:[1.17,'cubic-bezier(.34,.03,.22,1)','cubic-bezier(.48,.04,.62,1)']
  };
  function gateFrames(key,opening){
    const ratio=innerWidth/Math.max(1,innerHeight);
    return Array.from({length:21},(_,i)=>{
      const phase=i/20,t=opening?phase:1-phase;
      const pts=aperture(key,t,opening,ratio);
      const hole=polygon([...pts,pts[0]]);
      return {offset:phase,clipPath:'polygon(evenodd,-1% -1%,101% -1%,101% 101%,-1% 101%,-1% -1%,'+hole+',-1% -1%)'};
    });
  }
  // A single drafting dial joins any pair. Its two coloured notches are
  // keyed by the endpoints' positions, so adding a score needs no pair table.
  // This texture contains only geometry, never text from the work wall.
  function dial(prev,next,from,to){
    const size=Math.ceil(Math.min(290,Math.max(132,Math.min(innerWidth,innerHeight)*.31)));
    const image=h('canvas',{width:576,height:576}),g=image.getContext('2d');
    if(!g)return size;
    const tau=2*Math.PI,keys=Object.keys(scores),white='#f4f3e8';
    g.scale(2,2);g.translate(144,144);
    const line=(x,y,x2,y2,col,w=1)=>{
      g.beginPath();g.strokeStyle=col;g.lineWidth=w;g.moveTo(x,y);g.lineTo(x2,y2);g.stroke();
    };
    const arc=(radius,col,w=1,a=0,b=tau)=>{
      g.beginPath();g.arc(0,0,radius,a,b);g.strokeStyle=col;g.lineWidth=w;g.stroke();
    };
    const wash=g.createRadialGradient(0,0,22,0,0,142);
    wash.addColorStop(0,'#111920cd');wash.addColorStop(.54,'#11192042');wash.addColorStop(1,'#11192000');
    g.fillStyle=wash;g.fillRect(-144,-144,288,288);
    arc(64,white+'55',1.1);arc(94,white+'61');arc(103,white+'21');
    for(let i=0;i<90;i++){
      g.save();g.rotate(i*tau/90);
      line(0,-108,0,i%5?-112:-121,i%5?white+'56':white+'80',i%5?.96:1.6);
      g.restore();
    }
    for(const [i,key] of keys.entries()){
      const c=key===prev?from:key===next?to:white+'92',r=key===prev||key===next?5:1.9;
      g.save();g.rotate(i*tau/keys.length);
      g.fillStyle=c;g.beginPath();g.arc(0,-94,r,0,tau);g.fill();
      if(r>2){
        arc(84,c,3.2,-Math.PI*.5-.19,-Math.PI*.5+.19);
        line(0,-104,0,-132,c,2.3);
      }
      g.restore();
    }
    // Two separated half-circles and the small EA archive monogram.
    arc(49,from,3,.59*Math.PI,1.41*Math.PI);arc(49,to,3,-.41*Math.PI,.41*Math.PI);
    for(const sign of [-1,1]){
      line(-5,sign*49,5,sign*49,white+'bd');
      line(sign*54,0,sign*78,0,white+'85');
    }
    g.lineCap='square';
    for(const y of [-12,0,12])line(-23,y,y===0?-10:-7,y,white,4);
    line(-23,-12,-23,12,white,4);
    line(2,12,12,-12,white,4);line(12,-12,22,12,white,4);line(7,5,17,5,white,4);
    root.style.setProperty('--ea-disc','url("'+image.toDataURL()+'")');
    return size;
  }
  function edition(){
    const el=document.querySelector('#lab-stage .lab-voyage:not([hidden]) .lab-edition-frame');
    const src=el?.querySelector('canvas');
    if(!src)return null;
    const copy=h('canvas',{width:src.width,height:src.height,'aria-hidden':'true'});
    copy.getContext('2d').drawImage(src,0,0);
    return {copy,box:el.getBoundingClientRect()};
  }
  // Each side uses its own clock. The opaque dial remains present for the
  // whole async update, even on a slow first WebGL shader compilation.
  function holdDialog(dlg){
    const scroller=dlg.querySelector('.lab-dialog-scroll'),top=scroller.scrollTop;
    const rect=dlg.getBoundingClientRect(),shade=getComputedStyle(dlg,'::backdrop').backgroundColor;
    const view=h('div',{class:'ea-dialog-hold','aria-hidden':'true'});
    const abort=new AbortController();
    const opts={capture:true,passive:true,signal:abort.signal};
    view.inert=true;view.style.backgroundColor=shade;
    dlg.close();dlg.remove();dlg.removeAttribute('id');dlg.removeAttribute('aria-labelledby');
    dlg.classList.add('ea-closed');
    for(const el of dlg.querySelectorAll('[id],[name],[autofocus]'))
      for(const attr of ['id','name','autofocus'])el.removeAttribute(attr);
    Object.assign(dlg.style,{display:'flex',flexDirection:'column',position:'absolute',margin:'0',
      left:rect.x+'px',top:rect.y+'px',width:rect.width+'px',height:rect.height+'px'});
    view.append(dlg);document.body.append(view);scroller.scrollTop=top;
    const release=()=>{
      if(abort.signal.aborted)return;
      clearTimeout(stop);abort.abort();view.remove();
    };
    const handle={release,interrupted:false};
    const interrupt=()=>{handle.interrupted=true;release()};
    const stop=setTimeout(interrupt,Studio.delay(510)+740);
    for(const event of ['pointerdown','wheel','keydown','beforeinput','visibilitychange'])
      document.addEventListener(event,interrupt,opts);
    window.addEventListener('resize',interrupt,opts);
    return handle;
  }
  // The first composite can block on a newly compiled 3D material *after*
  // the first two RAFs. A document clock keeps ticking during that wait.
  // Advance this short reveal by delivered frames, keeping the photograph,
  // tint and aperture together even if only one of them is GPU accelerated.
  function pace(group,duration,signal){
    if(!group.length||group.some(a=>a.playState!=='running'))return;
    const tracks=group.map(a=>[a,a.effect.getComputedTiming().endTime]);
    for(const [a] of tracks){a.pause();a.currentTime=0}
    const step=Math.min(32,Math.max(17,duration/15));
    let last=document.timeline.currentTime,clock=0,frame;
    const clear=()=>{clearTimeout(timer);cancelAnimationFrame(frame);signal.removeEventListener('abort',clear)};
    const complete=()=>{
      clear();
      for(const [a] of tracks)if(a.playState!=='idle'&&a.playState!=='finished')a.finish();
    };
    const run=now=>{
      if(signal.aborted)return;
      clock+=Math.min(step,Math.max(0,now-last));last=now;
      if(clock>=duration){complete();return}
      for(const [a,ms] of tracks){
        if(a.playState==='idle'||a.playState==='finished')continue;
        if(clock>=ms)a.finish();else a.currentTime=clock;
      }
      frame=requestAnimationFrame(run);
    };
    const timer=setTimeout(complete,duration+720);
    signal.addEventListener('abort',clear,{once:true});
    frame=requestAnimationFrame(run);
  }
  function run(prev,next,tone,carry,draw,fromDialog=false){
    const gate=h('div',{class:'ea-aperture','aria-hidden':'true'});
    const a=Studio.definition(prev),b=Studio.definition(next),abort=new AbortController();
    const out=scores[prev]||scores.standard,inside=scores[next]||scores.standard;
    const old=carry&&edition();
    const mark=old?h('div',{class:'ea-passage-print','aria-hidden':'true'},old.copy):null;
    const period=Studio.delay(tone?395:670);
    const exit=period*.426*out[0],entrance=period*.574*inside[0];
    const surface=h('div',{class:'ea-dial-plate'});
    gate.append(surface);gate.inert=true;
    if(mark){
      const r=old.box;
      mark.inert=true;root.dataset.labTicket='yes';
      Object.assign(mark.style,{left:r.x+'px',top:r.y+'px',width:r.width+'px',height:r.height+'px'});
    }
    const size=old?228:dial(prev,next,a[5],b[5]);
    root.style.setProperty('--ea-old',a[5]);root.style.setProperty('--ea-new',b[5]);
    root.dataset.labPassage='yes';
    // Use the real before and after paper tones, including custom palettes.
    // The instrument is opaque and cannot bleed text from either surface.
    const paper=()=>getComputedStyle(document.body).backgroundColor;
    const from=fromDialog?'color-mix(in srgb,'+paper()+' 66%,#090d15)':paper(),mid='color-mix(in srgb,'+a[4]+' 50%,'+b[4]+')';
    const dimensions=q=>{const d=Math.round(size*q)+'px';return d+' '+d+',100% 1px,40px 40px,40px 40px,100% 100%'};
    gate.style.backgroundColor=from;
    document.body.append(gate);
    if(mark)document.body.append(mark);
    let skipped=false;
    const parts=[];
    const play=(el,name,frames,duration,easing)=>{
      const anim=el.animate(frames,{duration,easing,fill:'both',id:'ea-'+name});
      anim.id='ea-'+name;parts.push(anim);
      return anim;
    };
    const remove=()=>{abort.abort();gate.remove();mark?.remove()};
    const skipTransition=()=>{
      if(skipped)return;
      skipped=true;remove();
      for(const part of parts)part.cancel();
    };
    const opts={capture:true,passive:true,signal:abort.signal};
    // A command is always delivered to EA. The decoration alone may be skipped.
    for(const kind of ['pointerdown','keydown','wheel','beforeinput','visibilitychange'])
      document.addEventListener(kind,skipTransition,opts);
    window.addEventListener('resize',skipTransition,opts);
    const print=mark&&Transfer.print(mark,old,prev,next,play,aperture,polygon);
    const updateCallbackDone=(async()=>{
      try{
        const oldCut=play(gate,'old',gateFrames(tone?'tone':prev,false),exit,tone?soft:out[2]||release);
        play(surface,'image-pair',[
          {backgroundColor:from,backgroundSize:dimensions(.68)},
          {backgroundColor:mid,backgroundSize:dimensions(1)}],exit,'linear');
        if(print)print.release(exit);
        await oldCut.finished;
      }catch{skipTransition()}
      await draw(!skipped);
      // Building a scene can outlast the current animation frame. WAAPI
      // otherwise takes that stale document time as the new track's start
      // and its first composite may already be halfway across the display.
      if(!skipped)await new Promise(resolve=>{
        const done=()=>{abort.signal.removeEventListener('abort',done);resolve()};
        abort.signal.addEventListener('abort',done,{once:true});
        requestAnimationFrame(()=>requestAnimationFrame(done));
      });
      if(skipped)return;
      try{
        const end=paper();
        // Reuse the same physical sheet, with no gap at the ownership change.
        surface.style.backgroundColor=mid;surface.style.backgroundSize=dimensions(1);
        gate.style.backgroundColor=end;
        const now=mark&&edition(),first=parts.length;
        if(now)print.catch(now,entrance);
        else if(mark)mark.remove();
        play(gate,'new',gateFrames(tone?'tone':next,true),entrance,tone?soft:inside[1]);
        // Fade only the paper tint. The base is still completely opaque.
        const tint=surface.animate([{opacity:1},{opacity:0}],{duration:entrance*.93,easing:'cubic-bezier(.41,.08,.51,.97)',fill:'forwards',id:'ea-paper-tint'});
        pace([...parts.slice(first),tint],entrance,abort.signal);
      }catch{skipTransition()}
    })();
    const finished=updateCallbackDone.then(async()=>{
      if(skipped)return;
      try{await parts.at(-1).finished}catch{}
    }).finally(()=>{remove();for(const a of parts)a.cancel()});
    return {finished,updateCallbackDone,skipTransition,parts};
  }
  function clear(){
    delete root.dataset.labPassage;delete root.dataset.labTicket;
    root.style.removeProperty('--ea-trip-ms');
    root.style.removeProperty('--ea-disc');root.style.removeProperty('--ea-old');root.style.removeProperty('--ea-new');
  }
  return {holdDialog,run,clear};
})();
