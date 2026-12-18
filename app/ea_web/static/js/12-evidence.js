/* Native photos, sampled values and linked documents. Changing a lens
   changes how the two cards are read, never the evidence or source order. */
'use strict';
const Evidence=(()=>{
  const keys=['standard','slash','phantom','reload','revival','viridian','neko','cyberpunk','paper','dragon'];
  const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
  const round=Math.round;
  function el(tag,attrs,...kids){
    const part=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v] of Object.entries(attrs))part.setAttribute(k,String(v));
    part.append(...kids);return part;
  }
  const path=(d,fill,stroke='none',wide=1)=>el('path',{d,fill,stroke,'stroke-width':wide,'stroke-linejoin':'round','stroke-linecap':'round'});
  const dot=(cx,cy,r,fill)=>el('circle',{cx,cy,r,fill});
  const button=(cls,label,act,...kids)=>h('button',{class:cls,title:label,'aria-label':label,type:'button',onclick:act},...kids);
  const safe=(s,n=460)=>String(s||'').slice(0,n);
  function validInk(ink){
    return Array.isArray(ink)&&ink.length<=80&&ink.every(line=>Array.isArray(line)&&line.length>=4&&line.length%2===0&&
      line.every(i=>Number.isInteger(i)&&i>=0&&i<=1000))&&ink.reduce((n,l)=>n+l.length,0)<=4096;
  }
  function signature(change){
    let strokes=[],active=null,count=0;
    const view=el('svg',{viewBox:'0 0 1000 342','aria-label':L('手寫區','Sketch pad'),role:'img',preserveAspectRatio:'none'});
    const undo=button('dk-undo',L('復原上一筆','Undo last stroke'),()=>{
      if(active||!strokes.length)return;
      count-=strokes.pop().length;view.lastElementChild.remove();update();change();
    },Studio.mark('reopen',14));
    const limit=h('small',{text:L('已滿，可復原','Full · undo'),hidden:true});
    const box=h('div',{class:'dk-ink',hidden:true},view,undo,limit);
    function update(){undo.disabled=!strokes.length;limit.hidden=count<4096&&strokes.length<80}
    function paint(line,node){
      let d='M'+line[0]+' '+line[1]*.342;
      let x=line[0],y=line[1]*.342;
      for(let i=2;i<line.length;i+=2){
        const u=line[i],v=line[i+1]*.342;
        d+=' Q'+x+' '+y.toFixed(1)+' '+(x+u)*.5+' '+((v+y)*.5).toFixed(1);x=u;y=v;
      }
      node.setAttribute('d',d+' L'+(x+.08)+' '+y.toFixed(1));
    }
    function add(line){
      const node=path('','none','currentColor',6.48);view.append(node);paint(line,node);
      strokes.push(line);count+=line.length;update();return node;
    }
    const at=e=>{
      const r=view.getBoundingClientRect();
      return [round(1000*clamp((e.clientX-r.left)/r.width)),round(1000*clamp((e.clientY-r.top)/r.height))];
    };
    function move(e){
      if(active?.id!==e.pointerId||count>=4096)return;
      const [x,y]=at(e),{line,node}=active;
      if(Math.hypot(x-line.at(-2),(y-line.at(-1))*.342)<4.4)return;
      line.push(x,y);count+=2;paint(line,node);
    }
    function finish(e){
      if(active?.id!==e.pointerId)return;
      // A cancelled touch can report 0,0 instead of the last real point.
      if(e.type==='pointerup')move(e);
      active=null;update();change();
    }
    view.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0||active||strokes.length>=80||count>4092)return;
      const start=at(e),line=[...start,...start];
      view.setPointerCapture(e.pointerId);active={id:e.pointerId,line,node:add(line)};change();
    };
    view.onpointermove=move;
    view.onpointerup=view.onpointercancel=view.onlostpointercapture=finish;
    return {el:box,read:()=>strokes,set(lines){
      active=null;count=0;strokes=[];fill(view);
      if(validInk(lines))for(const line of lines)add(line.slice());update();
    }};
  }
  function reasons(pair){
    const links=traceRecords(pair.map(data=>({data})));
    return links[0][0]?.matches||[];
  }
  function facts(node,pair,state){
    const matches=reasons(pair);
    const left=pair[0],right=pair[1];
    const tags=c=>[...c.categories,...c.tags.map(t=>'#'+t.name)];
    const dates=pair.map(c=>c.date);
    const gap=dates.every(Boolean)?Math.round(Math.abs(Date.parse(dates[0])-Date.parse(dates[1]))/86400000):NaN;
    const distinct=(a,b)=>tags(a).filter(t=>!tags(b).some(k=>k.normalize('NFKC').toLowerCase()===t.normalize('NFKC').toLowerCase()));
    const aOnly=distinct(left,right),bOnly=distinct(right,left);
    const chosen=h('div',{class:'dk-evidence'});
    const headline=h('h3',{},h('span',{text:L('共同線索','Shared clues')}),h('small',{text:Number.isFinite(gap)?gap?L('相隔 ','')+gap+L(' 天',' days apart'):L('同一天','Same day'):''}));
    const match=h('div',{class:'dk-match'},matches.length?
      matches.slice(0,8).map(m=>h('span',{'data-evidence':m.type,title:evidenceName(m),text:evidenceName(m)})):
      h('small',{text:L('兩張卡沒有共同標籤、分類、檔案或資料夾。','No matching tag, category, file or folder.')}));
    const tabs=h('div',{class:'dk-tabs'});
    const names=[L('摘要','Summary'),L('差異','Differences'),L('附件','Files')];
    function show(tab){
      for(const [i,item] of [...tabs.children].entries())item.setAttribute('aria-pressed',String(tab===i));
      const rows=pair.map((c,i)=>{
        const p=tab===0?safe(c.summary||mdPlain(c.notes||'')||c.title,700):tab===1?
          ((i?bOnly:aOnly).join('   ·   ')||L('無獨有標籤或分類','No unique tags or categories')):'';
        const files=c.attachments.slice(0,18).map(a=>h('span',{dir:'auto',text:a.name+'  ·  '+
          (a.folder?a.files+L(' 個檔案',' files'):a.size.toLocaleString()+' B')}));
        return h('div',{class:'dk-side-row'},h('b',{text:i?'B':'A'}),h('div',{dir:'auto'},
          tab===2?files.length?files:L('純筆記，無附件','Text only'):h('span',{text:p,title:p}),
          tab===1?h('small',{text:[c.date||'—',typeCode(c),L('版本 ','Rev ')+c.revision].join('   /   ')}):null));
      });
      fill(chosen,...rows);chosen.scrollTop=0;
    }
    for(const [i,name] of names.entries())tabs.append(button('',name,()=>show(i),name));
    fill(node,headline,match,tabs,chosen);show(state.lens==='viridian'?1:0);
  }
  function photo(card){
    const frame=h('div',{class:'ev-photo'});
    const page=()=>{
      const content=h('div',{class:'ev-note'},h('strong',{dir:'auto',text:safe(card.title,94)}),
      h('span',{dir:'auto',text:safe(card.summary||mdPlain(card.notes||'')||card.attachments[0]?.name,264)}));
      // An unavailable cover must not remove the attached magnifier.
      const img=frame.querySelector(':scope>img');
      if(img)img.replaceWith(content);else frame.prepend(content);
    };
    if(['image','manual','pptx'].includes(card.cover?.mode)){
      const img=h('img',{alt:card.title,draggable:'false',decoding:'async',onerror:page,src:coverAddress(card)});
      frame.append(img);
    }else page();
    return frame;
  }
  const side=i=>i?'B':'A';
  // Original paper cutouts for the two flat lenses. They remain available
  // on machines that never create a WebGL context.
  function friend(dragon){
    const white='#fff9ed',violet='#d8d0fc',ink='#302654',blue='#5dfbfc',pink='#ff7bb8';
    const model=el('svg',{viewBox:'0 0 240 204',class:'ev-friend','aria-hidden':'true'});
    const group=(...kids)=>el('g',{},...kids);
    if(dragon){
      const body=path('M23 114C22 50 65 28 116 27C175 23 218 52 218 112C218 162 176 188 118 187C64 187 23 165 23 114Z','#f5f0ff',violet,4);
      const horn=()=>group(path('M58 63Q22 44 54 4Q52 22 71 30Q101 49 71 68Q68 69 58 63Z','#fcfaff',violet,2),
        path('M49 34Q53 26 63 25M48 46Q58 35 75 36M56 57Q58 44 82 45','none','#e6e0fc',4));
      const a=horn(),b=horn();b.setAttribute('transform','translate(240) scale(-1 1)');
      const pin=group(dot(171,54,14,'#e6b95e'),dot(171,54,11,ink));
      for(let j=0;j<6;j++)pin.append(el('path',{d:'M166 53 V50 Q167 41 175 48 L178 50',fill:'none',stroke:'#ffe89c','stroke-width':1.85,transform:'rotate('+j*60+' 171 54)'}));
      model.append(path('M103 39L115 8L131 29L137 13L151 42Z',violet),body,a,b,pin);
      for(const x of [77,163])model.append(path('M'+(x-19)+' 99h38v14a19 19 0 0 1-38 0Z','#c1b6ef',ink,5),
        dot(x-5,108,3,white),dot(x+(x<120?14:-14),82,6.6,ink));
      model.append(path('M108 142Q114 147 120 142Q126 147 132 142','none',ink,3.4));
    }else{
      for(const i of [0,1]){
        const ear=group(path('M26 96L39 7L105 55Z',white,'#c3a7ce',5),path('M42 66L49 26L90 56Z','#ff96b6'));
        if(i)ear.setAttribute('transform','translate(240) scale(-1 1)');
        model.append(ear);
      }
      model.append(el('ellipse',{cx:120,cy:110,rx:109,ry:80,fill:white,stroke:'#966cd8','stroke-width':7}),
        el('ellipse',{cx:120,cy:110,rx:98,ry:70,fill:'#221933',stroke:blue,'stroke-width':5}),
        path('M34 89Q97 24 195 71Q208 89 202 99Q123 65 34 103Z','#ffffff14'),
        path('M61 108Q75 85 89 108M151 108Q165 85 179 108','none',blue,8),
        path('M103 126Q111 143 120 128Q129 143 137 126','none',pink,5.5));
    }
    for(const x of [52,172]){
      for(let j=0;j<3;j++)model.append(path('M'+(x+j*7)+' 126l-3 7','none',pink,3.3));
    }
    return model;
  }
  function paw(i,dragon){
    const elPaw=el('svg',{viewBox:'0 0 60 60',class:'ev-paw paw-'+i,'aria-hidden':'true'},
      dot(30,30,27,dragon?'#e8e3ff':'#fff6df'),path('M9 41Q29 60 51 41Q32 68 9 41Z','#624db842'));
    if(!dragon)elPaw.append(dot(15,25,4.5,'#ffa4bd'),dot(25,17,5,'#ffa4bd'),dot(38,18,4.67,'#ffa4bd'),dot(46,26,4,'#ffa4bd'),
      el('ellipse',{cx:29,cy:36,rx:12,ry:9,fill:'#e786a8'}));
    return elPaw;
  }
  function graph(pair){
    const a=pair[0].samples?.rows,b=pair[1].samples?.rows;
    if(!a||!b)return null;
    const length=Math.min(a.length,b.length);
    if(length<2||a.slice(0,length).some((p,i)=>p[0]!==b[i][0]))return null;
    const trace=el('svg',{class:'ev-graph',viewBox:'0 0 720 382',role:'img','aria-label':L('兩份 CSV 的取樣曲線','Sample curves from both CSVs')});
    const coord=i=>57+i*632/(length-1);
    const time=el('line',{y1:30,y2:337,stroke:'#fff','stroke-width':1.35,'stroke-dasharray':'4 3'});
    const dots=['#f9e943','#50ebf9'].map(color=>el('circle',{r:6,fill:color,stroke:'#170d19','stroke-width':2}));
    const xOut=el('text',{y:373,fill:'white','text-anchor':'middle'});
    let y,channel;
    const fmt=v=>Number(v).toFixed(2);
    function draw(k){
      channel=k;fill(trace);
      const series=[a,b].map(rows=>rows.slice(0,length).map(p=>p[channel]));
      const data=series.flat(),min=Math.min(...data),max=Math.max(...data),step=Math.max(.01,(max-min)/4);
      const low=min-step*.24,high=max+step*.24;
      y=v=>30+(high-v)/(high-low)*307;
      for(let i=0;i<=8;i++){
        const x=57+i*79;
        trace.append(path('M'+x+' 30 V337','none','#eca9ae36',.92));
      }
      for(let i=0;i<=4;i++){
        const v=min+(max-min)*i/4,py=y(v);
        if(min===max&&i)continue;
        trace.append(el('text',{x:48,y:py+4,'text-anchor':'end',fill:'#e4acb8'},fmt(v)),
          path('M57 '+py+'H689','none','#eca9ae63',1));
      }
      series.forEach((values,i)=>{
        const d=values.map((v,j)=>(j?'L':'M')+coord(j).toFixed(2)+' '+y(v).toFixed(2)).join(' ');
        const color=dots[i].getAttribute('fill');
        trace.append(path(d,'none',color+'25',11),path(d,'none',color,3.2));
      });
      trace.append(path('M57 21V337H697','none','#ff7685',1.5),time,...dots,xOut);
    }
    function update(p,ch){
      if(channel!==(ch==='A'?1:2))draw(ch==='A'?1:2);
      const i=round((length-1)*p),x=coord(i),left=a[i][channel],right=b[i][channel],delta=right-left;
      time.setAttribute('x1',x);time.setAttribute('x2',x);
      dots.forEach((d,j)=>{d.setAttribute('cx',x);d.setAttribute('cy',y(j?right:left))});
      xOut.setAttribute('x',x);xOut.textContent=String(a[i][0]).padStart(2,'0');
      return {left:fmt(left),right:fmt(right),delta:(delta>0?'+':'')+fmt(delta),index:a[i][0]};
    }
    return {trace,update,length};
  }
  function create(host,pair,state,change,replace){
    const style=state.lens;
    const labels={
      paper:['移動雙頁放大鏡','Move twin loupes'],standard:['同步檢視','Inspect both'],
      slash:['拖曳斜切線','Slide the cut'],phantom:['移動分鏡','Move the gutter'],
      revival:['轉動選台鈕','Tune the dial'],reload:['調整疊影','Mix exposures'],
      cyberpunk:['同步游標','Sync cursor'],viridian:['檢視紅線','Trace the link'],
      neko:['交給貓貓','Pass to Neko'],dragon:['牽動星軌','Guide the orbit']
    };
    const moving=()=>Studio.enabled();
    const terminal=style==='cyberpunk',tv=style==='revival',stone=style==='viridian';
    const charm=style==='neko'||style==='dragon',dragon=style==='dragon',paper=style==='paper';
    const inspect=style==='standard'||paper;
    const layers=style==='reload',comic=style==='phantom',cut=style==='slash';
    const scope=terminal?graph(pair):null;
    const reason=reasons(pair);
    const basis=reason.map(evidenceName);
    if(stone&&!basis.length)basis.push(L('沒有共同線索','No shared clues'));
    const desc=terminal&&!scope?L('同步檢視封面','Inspect covers'):L(...labels[style]);
    const scene=h('div',{class:'ev-scene','data-sampled':scope?'yes':'no'});
    const art=h('div',{class:'ev-art'});
    const grid=h('div',{class:'ev-grid','aria-hidden':'true'});
    const canvas=h('div',{class:'ev-glass'},art);
    const read=h('output',{class:'ev-output'});
    const control=h('input',{class:'ev-range',type:'range',min:0,max:1000,step:1,value:state.position,'aria-label':desc});
    const channel=button('ev-channel',L('切換資料欄','Switch signal'),()=>{
      state.channel=state.channel==='A'?'B':'A';place(state.position);
    });
    const other=button('ev-another',L('更換 B 卡','Change B'),replace,L('換 B 卡','Change B'));
    const note=terminal&&!scope?h('small',{class:'ev-alert',text:L('需兩份同取樣序號的實驗 CSV 才能疊圖','Two matching sample CSVs needed for a plot')}):null;
    const legend=h('div',{class:'ev-tools'},h('span',{text:desc}),control,read,scope?channel:null);
    const samples=scope?h('div',{class:'ev-samples'},...['A','B','Δ B−A'].map(v=>h('b',{},v,h('span')))):null;
    const dial=h('div',{class:'ev-dial','aria-hidden':'true'},h('em'),h('b'));
    const left=photo(pair[0]),right=photo(pair[1]);
    const sheets=[left,right].map((pic,i)=>{
      const card=pair[i];
      const spot=inspect||terminal&&!scope?h('div',{class:'ev-loupe','aria-hidden':'true'},photo(card)):null;
      if(spot)pic.append(spot);
      const str=paper?'FIG. 0'+(i+1):tv?'CH 0'+(i+1):side(i);
      const strip=h('div',{class:'ev-strip'},h('b',{text:str}),h('span',{text:typeCode(card)+'  /  '+(card.date||'—')}));
      const title=h('h4',{text:card.title,dir:'auto'});
      const memo=h('div',{class:'ev-copy',text:safe(card.summary||mdPlain(card.notes)||card.title,232),dir:'auto'});
      const pass=h('div',{class:'ev-sheet ev-'+i},strip,pic,title,memo);
      if(inspect)pass.append(h('i',{class:'ev-tape'}),h('span',{class:'ev-seal',text:i?'B':'A'}));
      if(charm)pass.append(paw(i,dragon));
      return pass;
    });
    const head=charm?friend(dragon):null;
    const thread=h('div',{class:'ev-thread'},h('b'),h('span'));
    const center=h('div',{class:'ev-cross','aria-hidden':'true'});
    const lines=h('div',{class:'ev-rings','aria-hidden':'true'},...Array.from({length:9},()=>h('i')));
    const gage=h('div',{class:'ev-gage','aria-hidden':'true'},h('span'),h('strong'));
    const opt=button('ev-mode',L('切換封面影像的差值與疊影','Toggle cover difference or blend'),()=>{
      state.difference=!state.difference;layerMode();place(state.position);
    });
    function layerMode(){
      const on=!!state.difference;
      art.dataset.mode=on?'difference':'mix';
      opt.setAttribute('aria-pressed',String(on));opt.textContent=on?L('回疊影','Blend'):L('看差值','Difference');
      const name=on?L('差值對比','Contrast'):desc;
      legend.firstElementChild.textContent=name;control.setAttribute('aria-label',name);
    }
    if(layers)layerMode();
    let progress=.5,links=null;
    if(stone&&reason.length){
      const stroke=path('','none','#ff536d',2.8);
      const shadow=path('','none','#340b18',6);
      const view=el('svg',{'aria-hidden':true,class:'ev-red-cord'},shadow,stroke);
      thread.prepend(view);
      const needles=sheets.map(sheet=>{
        const tie=h('i',{class:'ev-pin'});sheet.append(tie);return tie;
      });
      const draw=()=>{
        if(!art.isConnected)return;
        const rect=thread.getBoundingClientRect();
        const [a,b]=needles.map(t=>{
          const r=t.getBoundingClientRect();
          return [r.x+r.width*.5-rect.left,r.y+r.height*.5-rect.top];
        });
        const x=rect.width*(.44+progress*.12),y=rect.height*(.761+.038*Math.sin(Math.PI*progress));
        const cubic=(p,d)=>' C'+p[0]+' '+(p[1]+rect.height*.094)+' '+(x+rect.width*.113*d)+' '+y+' '+x+' '+y;
        const d='M'+a.join(' ')+cubic(a,-1)+' M'+b.join(' ')+cubic(b,1);
        for(const cord of [stroke,shadow])cord.setAttribute('d',d);
        const nub=thread.querySelector('b');nub.style.left=x+'px';nub.style.top=y+'px';
      };
      const observer=new ResizeObserver(draw);
      observer.observe(art);
      links={draw,close:()=>observer.disconnect()};
    }
    if(scope){
      art.append(samples,scope.trace,h('div',{class:'ev-data-key'},...pair.map((c,i)=>h('span',{text:side(i)+'  /  '+c.samples.name}))));
    }else{
      if(charm||paper||stone)art.append(lines);
      if(head)art.append(head);
      art.append(...sheets);
      if(tv)art.append(dial);
      if(comic||cut||stone||layers||tv)art.append(center);
      if(charm||stone)art.append(thread);
      if(tv||layers||comic)art.append(gage);
      if(layers)art.append(opt);
      if(terminal)art.append(h('div',{class:'ev-help'},note,other));
    }
    canvas.prepend(grid);scene.append(canvas,legend);host.append(scene);
    function setCSS(k,v){art.style.setProperty('--'+k,String(v))}
    let lastChannel=-1,vertical=(state.vertical??477)/1000,swipe=null,movement=0;
    function place(n,edited=true){
      const v=round(clamp(n,0,1000)),p=v/1000;
      state.position=v;
      control.value=String(v);
      control.style.setProperty('--pos',p*100+'%');
      setCSS('t',p);setCSS('x',(p*100).toFixed(3)+'%');
      setCSS('push',p*2-1);setCSS('tilt',((p-.5)*144)+'deg');
      let result;
      if(scope){
        const s=scope.update(p,state.channel);
        for(const [i,v] of [s.left,s.right,s.delta].entries())samples.children[i].querySelector('span').textContent=v;
        channel.textContent='signal_'+state.channel;
        result='#'+String(s.index).padStart(2,'0');
      }else if(tv){
        const which=p>=.5?1:0;
        result='CH 0'+(which+1);
        if(which!==lastChannel){
          art.dataset.channel=side(which);
          gage.lastElementChild.textContent=result;
          if(lastChannel!==-1&&moving()){
            center.getAnimations().forEach(a=>a.cancel());
            center.animate([{opacity:.64,transform:'scaleY(.012)'},{opacity:.18,transform:'scaleY(.326)'},{opacity:0,transform:'scaleY(1)'}],{duration:Studio.delay(176)});
          }
          lastChannel=which;
        }
        setCSS('hiss',.067+.259*Math.pow(Math.cos(2*p*Math.PI),4));
      }else if(layers&&state.difference){
        const gain=.65+p*2.3;
        setCSS('gain',gain.toFixed(4));result=gain.toFixed(2)+'×';
        gage.lastElementChild.textContent='| A − B |';
      }else if(layers){
        result=round(p*100)+'% B';
        gage.lastElementChild.textContent=(100-round(p*100))+' / '+round(100*p);
      }else if(comic||cut){
        const edge=(cut?-13:18)+p*(cut?126:64);setCSS('edge',edge+'%');
        if(comic)gage.lastElementChild.textContent=p<.22?'Ⅱ':p>.78?'Ⅰ':'VS';
        result=round(100*p)+'%';
      }else if(stone){
        const index=Math.min(basis.length-1,Math.floor(basis.length*p));
        thread.lastElementChild.textContent=basis[index];thread.title=basis[index];
        thread.dataset.empty=reason.length?'no':'yes';
        result=reason.length?(index+1)+' / '+basis.length:'0';
        progress=p;links?.draw();
      }else if(charm){
        const pick=p<.442?0:p>.558?1:-1;
        art.dataset.focus=pick<0?'both':side(pick);
        thread.lastElementChild.textContent=pick<0?dragon?'✦':'♡':side(pick);
        result=pick<0?'A + B':side(pick);
      }else result=round(p*100)+'%';
      if(inspect||terminal&&!scope){
        const u=.156+p*.688,y=.222+vertical*.556;
        for(const pic of [left,right]){
          const loupe=pic.lastElementChild;
          loupe.style.left=u*100+'%';loupe.style.top=y*100+'%';
          const copy=loupe.firstElementChild;
          copy.style.left=(50-100*u*5.42)+'%';copy.style.top=(50-100*y*3.46)+'%';
        }
      }
      read.textContent=result;
      control.setAttribute('aria-valuetext',result);
      if(edited)change();
    }
    function slide(e){
      if(!swipe||swipe.id!==e.pointerId)return;
      const rect=swipe.rect,x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height;
      if(swipe.loupe){
        state.vertical=round(1000*clamp((y-.222)/.556));
        vertical=state.vertical/1000;
      }
      // The SVG preserves its aspect ratio. On a wide desk the gutters
      // beside it are real pixels and must not count as CSV sample time.
      const ctm=scope?.trace.getScreenCTM();
      const sample=ctm?(new DOMPoint(e.clientX,e.clientY).matrixTransform(ctm.inverse()).x-57)/632:null;
      const n=swipe.loupe?(x-.156)/.688:cut?(x+.26*y)/1.26:
        comic?(x+.083-.166*y-.18)/.64:sample??x;
      movement=Math.max(movement,Math.abs(e.clientX-swipe.x));place(n*1000);
    }
    art.onpointerdown=e=>{
      if(e.button!==0||!e.isPrimary||swipe||e.target.closest('button'))return;
      e.preventDefault();
      const loupe=(inspect||terminal)&&e.target.closest('.ev-sheet>.ev-photo');
      const rect=(loupe||scope?.trace||art).getBoundingClientRect();
      swipe={id:e.pointerId,rect,loupe:!!loupe,x:e.clientX};
      art.setPointerCapture(e.pointerId);movement=0;slide(e);
    };
    art.onpointermove=slide;
    art.onpointerup=e=>{
      if(!swipe||swipe.id!==e.pointerId)return;
      slide(e);swipe=null;
      if(tv&&movement<7&&e.target===art)place(lastChannel?755:245);
    };
    art.onpointercancel=art.onlostpointercapture=()=>{swipe=null};
    control.oninput=()=>place(Number(control.value));
    control.onkeydown=e=>{
      if(!['ArrowRight','ArrowLeft','ArrowDown','ArrowUp','PageUp','PageDown'].includes(e.key))return;
      e.preventDefault();
      const move=['ArrowRight','ArrowUp','PageUp'].includes(e.key)?1:-1;
      if(e.key.startsWith('Page')){place(state.position+move*200);return}
      if(stone&&reason.length>1){
        const i=clamp(Math.min(basis.length-1,Math.floor(state.position*basis.length/1000))+move,0,basis.length-1);
        place((i+.5)*1000/basis.length);return;
      }
      const step=scope?1000/(scope.length-1):tv?500:stone?250:e.shiftKey?1:25;
      place(scope?(round(state.position*(scope.length-1)/1000)+move)*step:state.position+move*step);
    };
    place(state.position,false);
    if(moving()){
      const spec={
        paper:['perspective(900px) rotateY(46deg)','perspective(900px) rotateY(-46deg)'],
        standard:['translate(-10%,7%) rotate(-4deg)','translate(10%,7%) rotate(4deg)'],
        slash:['translateX(-35%) skew(-9deg)','translateX(35%) skew(-9deg)'],
        phantom:['scale(1.25) rotate(-4deg)','scale(.65) rotate(9deg)'],
        revival:['scaleY(.024)','scaleY(.024)'],
        reload:['scale(.83)','scale(1.29)'],
        viridian:['translateX(-22%) rotate(-9deg)','translateX(22%) rotate(9deg)'],
        neko:['translate(-30%,-17%) rotate(-18deg)','translate(30%,-17%) rotate(18deg)'],
        dragon:['translate(-12%,31%) scale(.22)','translate(12%,31%) scale(.22)'],
        cyberpunk:['translateY(-21%)','translateY(21%)']
      }[style];
      (scope?[scope.trace]:sheets).forEach((node,i)=>node.animate([
        {opacity:.24,transform:spec[i]},{opacity:1,transform:getComputedStyle(node).transform}],
        {duration:Studio.delay(comic?209:405),delay:Studio.delay(47*i),easing:charm?'cubic-bezier(.21,.79,.35,1.21)':'cubic-bezier(.17,.82,.23,1)',fill:'backwards'}));
    }
    if(links){
      const entering=sheets.flatMap(n=>n.getAnimations());
      const follow=()=>{
        if(!art.isConnected)return;
        links.draw();
        if(entering.some(a=>a.playState==='running'||a.pending))requestAnimationFrame(follow);
      };
      if(entering.length)requestAnimationFrame(follow);
    }
    return {destroy(){links?.close();swipe=null;scene.remove()}};
  }
  function cover(c){
    const ink=signature(()=>{});ink.set(c.ink);ink.el.hidden=!c.ink.length;ink.el.inert=true;
    return h('div',{class:'dk-cover'},...c.pair.map((name,i)=>h('div',{},
      h('b',{text:side(i)}),h('span',{text:name,dir:'auto'}))),ink.el);
  }
  return {keys,create,facts,signature,validInk,cover};
})();
