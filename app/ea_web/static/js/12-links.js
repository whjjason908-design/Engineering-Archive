/* A small, explainable neighbourhood. Only the records mounted on this
   stone participate. No filesystem calls, fuzzy guesses or archive scan. */
'use strict';
function traceRecords(records){
  const key=v=>String(v||'').normalize('NFKC').trim().toLowerCase();
  const tokens=records.map(({data:card})=>{
    const map=new Map();
    const add=(type,key,label,weight)=>{if(key)map.set(type+'/'+key,{type,label,weight})};
    for(const tag of card?.tags||[]){
      const name=typeof tag==='string'?tag:tag.name;
      add('tag',key(name),'#'+name,5);
    }
    for(const name of card?.categories||[])add('category',key(name),name,4);
    for(const a of (card?.attachments||[]).slice(0,24)){
      add('copy',a.sha256,L('相同檔案','Identical file'),8);
      const folder=(a.path||'').replaceAll('\\','/').split('/').slice(0,-1);
      if(key(folder.at(-1))!=='synthetic_sources')add('folder',key(folder.join('/')),folder.at(-1),1);
    }
    return map;
  });
  const frequency=new Map();
  for(const set of tokens)for(const name of set.keys())frequency.set(name,(frequency.get(name)||0)+1);
  const links=tokens.map(()=>[]);
  for(let i=0;i<tokens.length;i++)for(let j=i+1;j<tokens.length;j++){
    let score=0;
    const matches=[];
    for(const [name,match] of tokens[i]){
      if(!tokens[j].has(name))continue;
      // A common import root says almost nothing about related content.
      // One plain note among five files must not create a web of ten
      // misleading folder links. A rare pair is still useful evidence.
      if(match.type==='folder'&&frequency.get(name)>=Math.max(3,Math.ceil(records.length*2/3)))continue;
      matches.push(match);score+=match.weight;
    }
    if(!score)continue;
    matches.sort((a,b)=>b.weight-a.weight);
    const intensity=Math.min(1,.35+score*.121);
    links[i].push({i:j,matches,score,intensity});
    links[j].push({i,matches,score,intensity});
  }
  return links.map(l=>l.sort((a,b)=>b.score-a.score||a.i-b.i));
}
function evidenceName(m){
  return m.type==='category'?L('分類 · ','Category · ')+m.label:m.type==='folder'?L('同資料夾 · ','Folder · ')+m.label:
    m.type==='tag'?L('標籤 · ','Tag · ')+m.label:m.label;
}
// Follow a real edge toward the nearest unvisited record, breaking ties
// by evidence strength. Walking back is useful only for reaching another
// branch. In a two-record component, the next R goes beyond the stage.
function threadRoute(graph,seen,start){
  const firstHop=new Map([[start,-1]]),queue=[start];
  let next=-1;
  for(const i of queue){
    for(const {i:to} of graph[i]){
      if(firstHop.has(to))continue;
      firstHop.set(to,i===start?to:firstHop.get(i));queue.push(to);
      if(next<0&&!seen.has(to))next=firstHop.get(to);
    }
  }
  return {next,size:firstHop.size};
}
function makeThreads(s,select,wake){

  const rows=s.landings,graph=traceRecords(rows);
  const weights=new Float32Array(rows.length);
  const diagram=linkDiagram(s,graph,follow,wake);
  const title=h('span'),n=h('span',{class:'lab-link-total'});
  const head=h('button',{type:'button','aria-expanded':'false',onclick:()=>expand(!opened)},title,n,Studio.mark('next',13));
  const list=h('div',{class:'lab-clues'});
  const region=h('aside',{class:'lab-links','aria-label':L('記憶遺跡','Shared records')},head,list);
  let opened=false,focus=-1,expected=-1,next=-1;
  const seen=new Set();
  function follow(i){
    if(s.links?.dragging||i===s.choice)return;
    expected=i;select(i);s.reader.card.focus({preventScroll:true});
  }
  function further(){
    const current=rows[s.choice];
    if(!current)return;
    Desk.open([current.id],{trail:true,lens:'viridian',exclude:rows.map(d=>d.id)});
  }
  region.hidden=true;
  function expand(on){
    opened=on;
    list.hidden=!on;
    head.setAttribute('aria-expanded',String(on));
  }
  function show(i){
    if(i===focus)return;
    const links=graph[i];focus=i;
    if(expected!==i)seen.clear();
    expected=-1;seen.add(i);
    const route=threadRoute(graph,seen,i),size=route.size,done=route.next<0;
    next=route.next;
    const count=seen.size+'/'+size;
    title.textContent=links.length?L('拉線對照','Pull to compare'):L('本頁無關聯','No links here');
    n.textContent=links.length?L('已看 ','Seen ')+count:'';
    region.dataset.seen=String(seen.size);region.dataset.total=String(size);
    region.dataset.follow=done?'wall':String(next);
    head.disabled=false;
    head.title=L('紅線連接共用標籤、分類、檔案或資料夾的卡片。短按跳轉，拉開對照。','Shared tag, category, file or folder. Tap to follow, pull to compare.');
    const items=links.map(({i,matches})=>{
      const names=matches.map(evidenceName);
      const title=rows[i].title;
      const compare=L('與這張卡對照','Compare this pair');
      const status=i===next?L('按 R 前往','R to follow'):seen.has(i)?L('看過','Visited'):'';
      return h('div',{class:'lab-link-pair','data-trail':i===next?'next':seen.has(i)?'seen':'rest'},h('button',{type:'button','data-link':i,title:[title,names.join(' · '),status].filter(Boolean).join(' ／ '),
        onmouseenter:()=>diagram.mark(i),onmouseleave:()=>diagram.mark(-1),onfocus:()=>diagram.mark(i),onblur:()=>diagram.mark(-1),
        onclick:()=>follow(i)},
        h('i',{text:String(i+1).padStart(2,'0')}),h('span',{},h('strong',{dir:'auto',text:title}),
        h('small',{dir:'auto',text:names.join(' · ')}))),
        h('button',{type:'button','data-twin':i,title:compare,'aria-label':compare+' · '+title,
          onclick:()=>Desk.open([rows[s.choice].id,rows[i].id])},Studio.mark('pair',15)));
    });
    const more=h('button',{type:'button',class:'lab-link-more',onclick:further,
      title:L('保留目前這張，從其他卡片尋找同標籤或同分類的資料','Keep this card and find others with the same tag or category')},
      Studio.mark('pair',14),h('strong',{text:L('從卡牆找關聯','Find more on wall')}),done?h('kbd',{text:'R'}):null);
    const help=links.length?h('small',{class:'lab-link-help',text:done?
      L('這組走完了 · 點線可回看','All seen · Tap a line to revisit'):
      L('點線換卡 · 拉到綠色再放開','Tap to follow · Pull until green')}):null;
    fill(list,help,...items,more);
    expand(s.width>=953&&s.height>=454||opened);
  }
  function update(){
    weights.fill(0);
    for(const [i,v] of s.hand.entries())if(v>0){
      for(const d of graph[i])weights[d.i]+=v*d.intensity;
    }
    const hide=!s.reading||!!s.grasp||!!s.port||s.direction!==0;
    if(region.hidden!==hide)region.hidden=hide;
    if(!hide)show(s.choice);
    if(!s.reading){focus=expected=-1;seen.clear()}
  }
  return {region,graph,weights,update,layout:diagram.layout,get dragging(){return diagram.busy},close:()=>expand(false),
    jump(){
      if(diagram.busy||s.direction||s.port||s.grasp||s.choice!==focus)return;
      if(next<0)further();else follow(next);
    }};
}
// Only real neighbours of the selected rune get a red line. Endpoints
// follow the two *projected* fronts. A line doubles as the pointer target
// and its larger transparent hit stroke does not cover the rest of a card.
function linkDiagram(s,graph,select,wake){
  const svg=(name,cls)=>{
    const el=document.createElementNS('http://www.w3.org/2000/svg',name);
    el.setAttribute('class',cls);return el;
  };
  const sheet=svg('svg','lab-strings');
  sheet.setAttribute('aria-hidden','true');
  const tip=h('span',{class:'lab-string-label','aria-hidden':'true'});
  const bar=h('i'),detail=h('strong'),action=h('small');
  const readout=h('div',{class:'lab-pull-proof',hidden:true},detail,action,bar);
  const holder=h('div',{class:'lab-runes','aria-hidden':'true'},sheet,tip,readout);
  const code=i=>String(i+1).padStart(2,'0');
  const labels=s.landings.map((_,i)=>h('b',{text:code(i)}));
  holder.append(...labels);holder.hidden=tip.hidden=true;
  s.stage.append(holder);
  const {width:w,height:hgt}=s;
  const clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
  const size=Math.max(45,Math.min((hgt-64)/3.17,(w-30)/3.47,300));
  const limit=clamp(size*.31,29,66);
  let pull=null,over=-1,focus=-1,recoil=null;
  const xy=(item,x,y)=>item.style.transform='translate3d('+x.toFixed(2)+'px,'+y.toFixed(2)+'px,0)';
  const at=(id,px,py)=>{
    const points=s.scene?.places.areas[id]?.points;
    if(!points||!Number.isFinite(points[0]))return [w*.5,hgt*.5];
    const p=k=>(points[k]*(1-px)+points[k+2]*px)*(1-py)+(points[k+6]*(1-px)+points[k+4]*px)*py;
    return [p(0),p(1)];
  };
  function point(e){
    const r=s.stage.getBoundingClientRect();
    return [clamp(e.clientX-r.left,5,w-5),clamp(e.clientY-r.top,6,hgt-6)];
  }
  const handles=svg('g','thread-handles');
  const edges=s.landings.map((d,i)=>{
    const root=svg('g','lab-link-edge');
    const cord=svg('path','thread-red'),border=svg('path','thread-shadow');
    const nub=svg('path','thread-grip'),hit=svg('path','thread-hit');
    const a=svg('circle','thread-eye'),b=svg('circle','thread-eye');
    for(const pt of [a,b])pt.setAttribute('r','3.8');
    nub.setAttribute('d','M0 -8L8 0L0 8L-8 0ZM0 -2L2 0L0 2L-2 0Z');
    root.append(border,cord,a,b,nub,hit);sheet.append(root);
    // A branch may share a trunk. A diamond always wins over an adjacent
    // transparent stroke, regardless of the record order.
    const handle=svg('circle','thread-knob');
    handle.setAttribute('r','11');handles.append(handle);
    const bind=(type,fn)=>{for(const el of [hit,handle])el.addEventListener(type,fn)};
    bind('pointerenter',e=>{if(!pull&&e.pointerType!=='touch'){over=i;wake()}});
    bind('pointerleave',()=>{if(!pull&&over===i){over=-1;wake()}});
    bind('pointerdown',e=>{
      if(pull||!e.isPrimary||e.button!==0||s.grasp||s.direction||s.port||s.drag||s.changing||s.stage.dataset.playing==='yes')return;
      const [x,y]=point(e);
      pull={i,from:s.choice,id:e.pointerId,x,y,dx:0,dy:0,r:0,max:0};
      detail.textContent=graph[s.choice].find(to=>to.i===i)?.matches.map(evidenceName).join(' ／ ')||'';
      over=i;recoil=null;e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();e.stopPropagation();wake();
    });
    bind('pointermove',e=>{
      if(!pull||pull.id!==e.pointerId)return;
      const [x,y]=point(e);pull.dx=x-pull.x;pull.dy=y-pull.y;
      pull.r=Math.hypot(pull.dx,pull.dy);pull.max=Math.max(pull.max,pull.r);
      const k=Math.min(1,pull.r/limit);
      bar.style.transform='scaleX('+k+')';readout.hidden=k<.056;
      readout.dataset.ready=k>=1?'yes':'no';
      action.textContent=k>=1?L('放開對照','Release to compare'):L('再拉一點','Pull farther');
      e.stopPropagation();wake();
    });
    const release=e=>{
      if(!pull||pull.id!==e.pointerId)return;
      const g=pull;pull=null;over=-1;e.stopPropagation();
      readout.hidden=true;tip.hidden=true;
      if(e.type==='pointerup'&&g.from===s.choice&&g.r>=limit){
        recoil=null;layout();
        Desk.open([s.landings[g.from].id,s.landings[i].id],{point:[e.clientX,e.clientY]});
        return;
      }else if(e.type==='pointerup'&&g.from===s.choice&&g.max<5){
        recoil=null;select(i);s.reader.card.focus({preventScroll:true});
      }else if(g.from===s.choice){
        recoil={...g,time:s.clock};
      }
      wake();
    };
    for(const event of ['pointerup','lostpointercapture','pointercancel'])bind(event,release);
    return {root,hit,handle,i,cord,border,nub,a,b};
  });
  sheet.append(handles);
  const move=(el,[x,y])=>el.setAttribute('transform','translate('+x.toFixed(2)+' '+y.toFixed(2)+')');
  const pointText=pair=>pair[0].toFixed(1)+' '+pair[1].toFixed(1);
  const place=(el,k,v)=>{if(el.dataset[k]!==v)el.dataset[k]=v};
  const show=(el,on)=>{if(el.hidden===on)el.hidden=!on};
  const cancel=()=>{pull=null;over=-1;recoil=null;tip.hidden=readout.hidden=true};
  s.abort.signal.addEventListener('abort',cancel,{once:true});
  function layout(){
    const active=s.reading&&!s.grasp&&!s.port&&!s.direction&&s.t>=s.fold-.002&&!s.paused&&!!s.scene;
    show(holder,active);
    if(!active){cancel();focus=-1;return}
    if(focus!==s.choice){cancel();focus=s.choice}
    const links=graph[focus],side=focus%2?1:-1;
    const x0=w/2,y0=hgt/2;
    const sign=side=>side===1?0:1;
    const A=at(focus,sign(side),.5),row=j=>Math.floor(j/2);
    // Route from the selected rock, not by strength of the relationship.
    // At most three cords cross the central channel. Reserve one grip per
    // lane. A long diagonal crosses in the far gap, leaving the near gap
    // free for the short diagonal. Middle-to-middle can share the lower
    // gap with a diagonal but never shares its handle.
    const split=row(focus)===1&&links.some(x=>x.i===(focus^1))&&links.some(x=>x.i%2!==focus%2&&row(x.i)===2);
    const busy=links.length>1;
    const spread=split?Math.min(size*.245,Math.max(14,size*.165)):0;
    if(recoil&&s.clock-recoil.time>.32)recoil=null;
    const g=pull||recoil,age=recoil?(s.clock-recoil.time)/.32:0;
    const showTip=over!==-1&&!s.stage.querySelector('.lab-destinations:not([hidden])');
    if(!showTip)show(tip,false);
    for(const {root,hit,handle,i,cord,border,nub,a,b} of edges){
      const order=links.findIndex(l=>l.i===i),other=i%2?1:-1;
      const role=i===focus?'from':order<0?'none':'to';
      const label=labels[i];
      const [lx,ly]=at(i,other>0?.81:.19,.16);
      xy(label,lx,ly);place(label,'role',role);
      if(order<0){if(root.style.display!=='none')root.style.display=handle.style.display='none';continue}
      if(root.style.display)root.style.display=handle.style.display='';
      const hot=over===i;
      place(root,'lit',hot?'yes':'no');
      const dest=at(i,sign(other),.5),same=side===other;
      const far=Math.abs(row(focus)-row(i))===2;
      const dir=far&&busy?row(i)-1:row(focus)===row(i)?1:row(focus)+row(i)>2?1:-1;
      const parallel=split&&dir===1;
      const lift=dir*size*(busy?(parallel?(row(i)===1?.439:.654):.521):.458);
      const jolt=hot?1.3:0;
      const tilt=Studio.prefs.ambient?Math.sin(s.clock*1.53+i)*.009*size:0;
      const offset=(order-(links.length-1)*.5)*Math.min(12,.071*size);
      const start=same?at(focus,1-sign(side),.5):[...A],end=same?at(i,1-sign(side),.5):dest;
      start[1]+=offset;
      let mid;
      if(same){
        const reach=Math.abs(row(focus)-row(i))===2?1.57:1.338;
        mid=[clamp(x0+side*size*reach,16,w-16),(start[1]+end[1])*.5+tilt];
      }else if(row(focus)===row(i)&&row(i)!==1){
        mid=[(start[0]+end[0])*.5,(start[1]+end[1])*.5+size*(busy?(row(i)===0?-.018:.018):.119)+tilt];
      }else{
        // Leave the glowing central rhombus clear. Opposing pairs use
        // distinct upper and lower lanes between the three stone courses.
        const lane=parallel?(row(i)===1?-side:side)*spread:busy?0:-size*.057;
        mid=[x0+lane,y0+lift+tilt];
      }
      let dx=0,dy=0;
      if(g?.i===i){
        const decay=pull?1:(1-age)**2*Math.cos(age*9);
        dx=clamp(g.dx*decay,-size*.53,size*.53);
        dy=clamp(g.dy*decay,-size*.51,size*.51);
        mid[0]+=dx;mid[1]+=dy;
      }
      const tang=same?[0,Math.sign(end[1]-start[1])]:[-side,0];
      const soft=Math.min(size*.154,Math.hypot(mid[0]-end[0],mid[1]-end[1])*.37);
      const approach=(p,f)=>[p[0]+(same?1:-1)*f*Math.min(size*(same?.305:.147),Math.abs(p[0]-mid[0])*.85),p[1]];
      const near=by=>[mid[0]+tang[0]*by*soft,mid[1]+tang[1]*by*soft];
      let path='M'+pointText(start)+'C'+pointText(approach(start,side))+' '+pointText(near(-1))+' '+pointText(mid)+
        'C'+pointText(near(1))+' '+pointText(approach(end,other))+' '+pointText(end);
      if(!same&&row(focus)!==row(i)){
        // A diagonal across two courses must go *around* the lens even
        // when the window is very wide. Two rounded elbows use the gaps.
        const elbow=(p,f)=>{
          const x=x0+f*size*(busy?(far?.424:.357):.335)+dx*.35;
          return [x,p[1],mid[1]];
        };
        const [ax,ay,by]=elbow(start,side),[cx,cy]=elbow(end,other);
        const join=(x,y)=>pointText([x,y]);
        path='M'+pointText(start)+' C'+join(ax,ay)+' '+join(ax,(ay+by)/2)+' '+join(ax,by+(ay-by)*.18)+
          ' Q'+join(ax,by)+' '+pointText(mid)+' Q'+join(cx,by)+' '+join(cx,by+(cy-by)*.18)+
          ' C'+join(cx,(cy+by)/2)+' '+join(cx,cy)+' '+pointText(end);
      }
      for(const mark of [border,cord,hit])mark.setAttribute('d',path);
      move(a,start);move(b,end);move(nub,mid);move(handle,mid);
      if(hot&&showTip){
        const k=links[order].matches[0],name=code(focus)+' ↔ '+code(i);
        const action=L('點按跳轉 · 拉開對照','Tap to follow · Pull to compare');
        const msg=pull?name:name+'　'+k.label+'　·　'+action;
        if(tip.textContent!==msg)tip.textContent=msg;
        show(tip,true);
        const gutter=Math.min(w/2,151);
        xy(tip,clamp(mid[0],gutter,w-gutter),clamp(mid[1]-24-jolt,47,hgt-24));
      }
    }
  }
  return {layout,mark(i){if(!pull){over=i;wake()}},get busy(){return !!pull}};
}
