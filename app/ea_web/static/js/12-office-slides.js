/* Read and paint the selected slide, master and layout in document order.
   Supports editable diagram groups, transforms, line ends, tables and pictures. */
'use strict';
const OfficeSlides=(()=>{
  const {attr,val,number,kids,child,path,all,first,yes,pt,clamp,paint,palette,fill,lines,line,canvas}=OfficeInk;
  const tuple=(node,k1,k2)=>[pt(node,k1),pt(node,k2)];
  const root=part=>path(part,'cSld','spTree');
  const ph=sp=>first(kids(sp).find(n=>n.localName.startsWith('nv')),'ph');
  function inherited(sp,tree){
    const id=ph(sp);if(!id)return null;
    const shapes=kids(tree,'sp'),role=attr(id,'type','obj');
    const exact=shapes.find(el=>ph(el)&&attr(ph(el),'idx','0')===attr(id,'idx','0'));
    return exact||shapes.find(el=>ph(el)&&attr(ph(el),'type')===role)||
      shapes.find(el=>role==='obj'&&attr(ph(el),'type')==='body');
  }
  function text(ctx,box,w,h,theme,defaults=[],opts={}){
    if(!box||!w||!h)return;
    const props=child(box,'bodyPr'), tc=opts.tc;
    const margin=(key,d)=>Math.max(0,Math.min(d===7.2?w*.2:h*.2,pt(tc||props,(tc?'mar':'')+key,d)));
    const left=tc?margin('L',5):margin('lIns',7.2),right=tc?margin('R',5):margin('rIns',7.2);
    const top=tc?margin('T',3):margin('tIns',3.6),bottom=tc?margin('B',3):margin('bIns',3.6);
    const width=Math.max(1,w-left-right),height=Math.max(1,h-top-bottom);
    const paragraphs=kids(box,'p'),data=[];
    let used=0,longest=0;
    const anchor=attr(tc,'anchor')||attr(props,'anchor')||opts.anchor||'t';
    const color=opts.color||theme.tx1;
    for(const p of paragraphs){
      const para=child(p,'pPr'),level=clamp(number(para,'lvl'),0,8);
      const base=[para,...[child(box,'lstStyle'),...defaults].map(n=>child(n,'lvl'+(level+1)+'pPr'))].filter(Boolean);
      const style=base.map(n=>child(n,'defRPr')).filter(Boolean);
      const primary=(name,otherwise)=>base.map(n=>attr(n,name)).find(Boolean)||otherwise;
      const runs=[];
      const size=(style.map(n=>number(n,'sz')).find(Boolean)||0)/100||opts.size||18;
      const prefix=base.find(el=>child(el,'buNone')||child(el,'buChar')||child(el,'buAutoNum'));
      if(prefix&&!child(prefix,'buNone')){
        runs.push({text:(attr(child(prefix,'buChar'),'char')||'•')+'  ',size,color});
      }
      const shift=Math.max(0,(Number(primary('marL',0))+Number(primary('indent',0)))/12700);
      const room=Math.max(1,width-shift);
      for(const n of kids(p)){
        if(n.localName==='br'){runs.push({br:true});continue;}
        if(!['r','fld'].includes(n.localName))continue;
        const value=child(n,'t')?.textContent||'', props=[child(n,'rPr'),...style].filter(Boolean);
        const pick=k=>props.map(el=>attr(el,k)).find(Boolean);
        const fonts=props.flatMap(el=>[attr(child(el,'ea'),'typeface'),attr(child(el,'latin'),'typeface')]);
        const font=fonts.find(f=>f&&!f.startsWith('+'));
        const fontSize=(Number(pick('sz'))/100||size);
        runs.push({text:value,size:fontSize,color:props.map(el=>paint(child(el,'solidFill'),theme)).find(Boolean)||color,
          bold:yes(pick('b')),italic:yes(pick('i')),font,under:!!pick('u')&&pick('u')!=='none',
          shift:-Number(pick('baseline')||0)/1e5*fontSize});
      }
      if(!runs.length&&paragraphs.length===1)return;
      const spacing=path(para,'lnSpc','spcPct'),leading=spacing?number(spacing,'val')/1e5*1.18:1.18;
      const rows=lines(runs,room,{size,wrap:attr(props,'wrap')!=='none',leading});
      const space=key=>number(path(para,key,'spcPts'),'val')/100+number(path(para,key,'spcPct'),'val')/1e5*size;
      used+=space('spcBef');
      for(const row of rows){
        data.push({row,y:used,align:primary('algn',opts.align||'l'),shift});
        longest=Math.max(longest,shift+row.width);used+=row.height;
      }
      used+=space('spcAft');
    }
    const scale=Math.min(1,height/Math.max(1,used),width/Math.max(1,longest));
    const y0=top+(height-used*scale)*(anchor==='ctr'?.5:anchor==='b'?1:0);
    for(const r of data)line(ctx,r.row,left+r.shift*scale,y0+r.y*scale,width-r.shift*scale,r.align,scale);
  }
  function outline(ctx,kind,w,h,props,pkg){
    ctx.beginPath();
    if(kind==='ellipse')ctx.ellipse(w/2,h/2,w/2,h/2,0,0,2*Math.PI);
    else if(kind==='arc'){ctx.ellipse(w/2,h/2,w/2,h/2,0,-Math.PI/2,0);}
    else if(/^(?:round|snip)/i.test(kind)||kind==='flowChartTerminator')
      ctx.roundRect(0,0,w,h,Math.min(w,h)*(kind==='flowChartTerminator'?.48:.15));
    else if(kind==='line'||kind==='straightConnector1'){ctx.moveTo(0,0);ctx.lineTo(w,h);}
    else if(kind==='lineInv'){ctx.moveTo(0,h);ctx.lineTo(w,0);}
    else if(/^bentConnector/.test(kind)){
      let k=number(child(child(child(props,'prstGeom'),'avLst'),'gd'),'fmla',50000);
      k=clamp(Number(attr(first(props,'gd'),'fmla','val 50000').split(' ').at(-1))||k,0,1e5)/1e5;
      ctx.moveTo(0,0);if(kind==='bentConnector2')ctx.lineTo(w,0);else{ctx.lineTo(w*k,0);ctx.lineTo(w*k,h);}ctx.lineTo(w,h);
    }else if(/^curvedConnector/.test(kind)){ctx.moveTo(0,0);ctx.bezierCurveTo(w*.58,0,w*.42,h,w,h);}
    else if(kind==='freeform'){
      for(const p of kids(path(props,'custGeom','pathLst'),'path')){
        const sx=w/Math.max(1,number(p,'w',w*12700)),sy=h/Math.max(1,number(p,'h',h*12700));
        for(const instruction of kids(p)){
          const points=kids(instruction,'pt').flatMap(n=>[number(n,'x')*sx,number(n,'y')*sy]);
          if(instruction.localName==='close')ctx.closePath();
          else if(points.length===2&&instruction.localName==='moveTo')ctx.moveTo(...points);
          else if(points.length===2)ctx.lineTo(...points);
          else if(points.length===4)ctx.quadraticCurveTo(...points);
          else if(points.length===6)ctx.bezierCurveTo(...points);
          else pkg.warnings.add('graphic');
        }
      }
    }else{
      const arrow=[[0,.29],[.63,.29],[.63,0],[1,.5],[.63,1],[.63,.71],[0,.71]];
      const poly={diamond:[[.5,0],[1,.5],[.5,1],[0,.5]],triangle:[[.5,0],[1,1],[0,1]],
        rtTriangle:[[0,0],[1,1],[0,1]],hexagon:[[.18,0],[.82,0],[1,.5],[.82,1],[.18,1],[0,.5]],
        parallelogram:[[.17,0],[1,0],[.83,1],[0,1]],trapezoid:[[0,0],[1,0],[.82,1],[.18,1]],
        chevron:[[0,0],[.78,0],[1,.5],[.78,1],[0,1],[.22,.5]],
        upArrow:arrow.map(([x,y])=>[y,1-x]),downArrow:arrow.map(([x,y])=>[y,x]),
        leftArrow:arrow.map(([x,y])=>[1-x,y]),rightArrow:arrow};
      poly.flowChartDecision=poly.diamond;poly.flowChartInputOutput=poly.parallelogram;
      const ps=Object.hasOwn(poly,kind)?poly[kind]:null;
      if(ps){
        for(const [i,[x,y]] of ps.entries())i?ctx.lineTo(x*w,y*h):ctx.moveTo(x*w,y*h);
        ctx.closePath();
      }else{
        if(!['rect','flowChartProcess','textBox',''].includes(kind))pkg.warnings.add('shape');
        ctx.rect(0,0,w,h);
      }
    }
  }
  function arrow(ctx,x,y,angle,tip,color,width){
    const t=attr(tip,'type','none');if(t==='none')return;
    const mult=v=>v==='sm'?2.4:v==='lg'?4.5:3.2;
    const size=Math.max(2.5,width),length=size*mult(attr(tip,'len')),half=size*mult(attr(tip,'w'))*.45;
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.beginPath();ctx.setLineDash([]);ctx.fillStyle=ctx.strokeStyle=color;
    if(t==='oval')ctx.ellipse(-length/2,0,length/2,half,0,0,2*Math.PI);
    else{
      ctx.moveTo(-length,-half);ctx.lineTo(0,0);ctx.lineTo(-length,half);
      if(t==='stealth')ctx.lineTo(-length*.7,0);
      if(t==='diamond')ctx.lineTo(-length*1.6,0);
    }
    if(t==='arrow')ctx.stroke();else ctx.fill();ctx.restore();
  }
  function table(ctx,t,w,h,theme){
    const cols=kids(child(t,'tblGrid'),'gridCol').map(c=>pt(c,'w',1)),rows=kids(t,'tr');
    const sum=a=>a.reduce((n,v)=>n+v,0)||1;
    const heights=rows.map(el=>Math.max(1,pt(el,'h'))),sx=w/sum(cols),sy=h/sum(heights);
    const styled=child(t,'tblPr');
    let y=0;
    for(const [i,row] of rows.entries()){
      let x=0;
      for(const [j,cell] of kids(row,'tc').entries()){
        const cw=sx*sum(cols.slice(j,j+number(cell,'gridSpan',1))),ch=sy*sum(heights.slice(i,i+number(cell,'rowSpan',1)));
        if(!yes(attr(cell,'hMerge'))&&!yes(attr(cell,'vMerge'))){
          ctx.save();ctx.translate(x,y);
          const p=child(cell,'tcPr'),header=!i&&yes(attr(styled,'firstRow'));
          const back=fill(ctx,p,theme,cw,ch,header?theme.accent1:i%2?'#f0f4f8':'#ffffff');
          if(back){ctx.fillStyle=back;ctx.fillRect(0,0,cw,ch);}
          ctx.strokeStyle='#b4c1ca';ctx.lineWidth=.5;ctx.strokeRect(0,0,cw,ch);
          text(ctx,child(cell,'txBody'),cw,ch,theme,[],{tc:p,anchor:'ctr',size:12,color:header?'#fff':theme.tx1});
          ctx.restore();
        }
        x+=sx*(cols[j]||0);
      }
      y+=heights[i]*sy;
    }
  }
  function chart(ctx,part,w,h,theme,pkg){
    const series=all(part,'ser').slice(0,16), plot=first(part,'plotArea');
    const values=series.map(s=>all(child(s,'val')||child(s,'yVal'),'pt').slice(0,400).map(n=>Number(child(n,'v')?.textContent)||0));
    const n=Math.max(0,...values.map(a=>a.length));
    if(!n){pkg.warnings.add('graphic');return;}
    pkg.warnings.add('chart');
    const max=Math.max(.00001,...values.flat()),min=Math.min(0,...values.flat());
    ctx.save();ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);
    ctx.font=OfficeInk.font({size:Math.min(h*.08,16),bold:true});ctx.fillStyle=theme.tx1;
    ctx.fillText(all(first(part,'title'),'t').map(n=>n.textContent).join(''),w*.06,h*.12,w*.88);
    const y=v=>h*(.9-.68*(v-min)/(max-min));
    for(const [i,data] of values.entries()){
      ctx.beginPath();ctx.lineWidth=1.7;
      ctx.strokeStyle=ctx.fillStyle=theme['accent'+(1+i%6)];
      const dx=w*.9/n;
      for(const [j,v] of data.entries()){
        const x=w*.05+dx*j;
        if(first(plot,'barChart'))ctx.fillRect(x+dx*(.12+i*.76/values.length),y(v),dx*.72/values.length,y(0)-y(v));
        else if(j)ctx.lineTo(x+dx*.5,y(v));else ctx.moveTo(x+dx*.5,y(v));
      }
      ctx.stroke();
    }
    ctx.restore();
  }
  async function draw(ctx,sp,key,pkg,theme,parents=[],depth=0){
    if(depth>28)throw Error('pages_large');
    const type=sp.localName;
    if(type==='AlternateContent'){
      const branch=child(sp,'Choice')||child(sp,'Fallback');
      for(const item of kids(branch))await draw(ctx,item,key,pkg,theme,parents,depth+1);
      return;
    }
    if(!['sp','pic','cxnSp','grpSp','graphicFrame','wsp','wgp'].includes(type))return;
    if(yes(attr(first(sp,'cNvPr'),'hidden')))return;
    await pkg.yield();
    let ancestor=sp;
    const family=[sp];
    for(const tree of parents){ancestor=inherited(ancestor,tree);if(ancestor)family.push(ancestor);}
    const grouped=type==='grpSp'||type==='wgp';
    const props=child(sp,grouped?'grpSpPr':'spPr');
    const xf=family.map(s=>child(s,'xfrm')||child(child(s,grouped?'grpSpPr':'spPr'),'xfrm')).find(Boolean);
    if(!xf){pkg.warnings.add('graphic');return;}
    const [x,y]=tuple(child(xf,'off'),'x','y'),[w,h]=tuple(child(xf,'ext'),'cx','cy');
    if(!w&&!h)return;
    ctx.save();
    try{
      ctx.translate(x+w/2,y+h/2);
      ctx.rotate(number(xf,'rot')*Math.PI/10800000);
      ctx.scale(yes(attr(xf,'flipH'))?-1:1,yes(attr(xf,'flipV'))?-1:1);
      ctx.translate(-w/2,-h/2);
      if(grouped){
        const [cx,cy]=tuple(child(xf,'chOff'),'x','y'),[cw,ch]=tuple(child(xf,'chExt'),'cx','cy');
        ctx.scale(cw?w/cw:1,ch?h/ch:1);ctx.translate(-cx,-cy);
        for(const item of kids(sp))await draw(ctx,item,key,pkg,theme,[],depth+1);
        return;
      }
      if(type==='graphicFrame'){
        const grid=first(sp,'tbl'),ref=first(sp,'chart');
        if(grid)table(ctx,grid,w,h,theme);
        else if(ref)chart(ctx,pkg.xml(pkg.byId(key,attr(ref,'r:id'))),w,h,theme,pkg);
        else pkg.warnings.add('graphic');
        return;
      }
      const kind=attr(child(props,'prstGeom'),'prst')||(child(props,'custGeom')?'freeform':type==='cxnSp'?'line':'rect');
      const connector=type==='cxnSp'||/^line|Connector/.test(kind),style=child(sp,'style');
      const lf=child(style,'lnRef'),ff=child(style,'fillRef'),ln=child(props,'ln');
      const defaultFill=number(ff,'idx')?paint(ff,theme):'';
      const border=ln?fill(ctx,ln,theme,w,h,paint(lf,theme,theme.tx1)):number(lf,'idx')||connector?paint(lf,theme,theme.tx1):'';
      const back=connector?'':fill(ctx,props,theme,w,h,defaultFill);
      const picture=child(sp,'blipFill')||child(props,'blipFill');
      outline(ctx,kind,w,h,props,pkg);
      if(back){ctx.fillStyle=back;ctx.fill();}
      if(picture){
        ctx.save();ctx.clip();
        const img=pkg.byId(key,attr(first(picture,'blip'),'r:embed'));
        await pkg.picture(ctx,img,w,h,child(picture,'srcRect'));ctx.restore();
      }
      if(border&&pt(ln,'w',1)>0){
        ctx.lineJoin='round';ctx.strokeStyle=border;ctx.lineWidth=Math.max(.45,pt(ln,'w',1));
        if(!['solid',''].includes(val(child(ln,'prstDash'))))ctx.setLineDash([5*ctx.lineWidth,3*ctx.lineWidth]);
        ctx.stroke();ctx.setLineDash([]);
        if(connector){
          const angle=Math.atan2(h,w),bent=/^bentConnector|curvedConnector/.test(kind);
          arrow(ctx,0,0,(bent?0:angle)+Math.PI,child(ln,'headEnd'),border,ctx.lineWidth);
          arrow(ctx,w,h,kind==='bentConnector2'?Math.PI/2:bent?0:angle,child(ln,'tailEnd'),border,ctx.lineWidth);
        }
      }
      if(child(sp,'txBody')){
        const role=attr(ph(sp),'type'),title=/title/i.test(role);
        const defs=family.slice(1).map(a=>path(a,'txBody','lstStyle'));
        const master=parents.at(-1)?.parentElement?.parentElement;
        if(master&&ph(sp))defs.push(path(master,'txStyles',title?'titleStyle':role==='body'||!role?'bodyStyle':'otherStyle'));
        const anchor=family.map(a=>attr(path(a,'txBody','bodyPr'),'anchor')).find(Boolean);
        const color=paint(child(style,'fontRef'),theme,theme.tx1);
        if(yes(attr(xf,'flipH'))){ctx.translate(w,0);ctx.scale(-1,1);}
        if(yes(attr(xf,'flipV'))){ctx.translate(0,h);ctx.scale(1,-1);}
        text(ctx,child(sp,'txBody'),w,h,theme,defs,{anchor,size:title?32:18,color});
      }
    }finally{ctx.restore();}
  }
  async function presentation(pkg){
    const name='ppt/presentation.xml',doc=pkg.xml(name),size=child(doc,'sldSz');
    const w=pt(size,'cx',720),h=pt(size,'cy',540);
    const slides=kids(child(doc,'sldIdLst'),'sldId').map(s=>pkg.byId(name,attr(s,'r:id')));
    if(!slides.length||!slides.every(k=>pkg.data.xml[k])){
      if(slides.length)throw Error('pages_broken');
      slides.push(...Object.keys(pkg.data.xml).filter(k=>/^ppt\/slides\/slide\d+\.xml$/.test(k))
        .sort((a,b)=>a.localeCompare(b,'en',{numeric:true})));
      pkg.warnings.add('order');
    }
    if(!slides.length||slides.some(k=>!k))throw Error('pages_broken');
    return {count:slides.length,aspect:()=>w/h,paint:async(n,c,pixels)=>{
      const key=slides[n-1],layout=pkg.type(key,'slideLayout'),master=pkg.type(layout,'slideMaster');
      const sheet=pkg.xml(key),base=pkg.xml(layout),template=pkg.xml(master);
      const theme=palette(pkg.xml(pkg.type(master,'theme')||'ppt/theme/theme1.xml'),first(template,'clrMap'));
      const ctx=canvas(c,w,h,pixels);
      for(const [part,xml] of [[master,template],[layout,base],[key,sheet]]){
        const bg=path(xml,'cSld','bg');
        if(!bg)continue;
        const bgPr=child(bg,'bgPr'),back=fill(ctx,bgPr,theme,w,h,paint(child(bg,'bgRef'),theme));
        if(back){ctx.fillStyle=back;ctx.fillRect(0,0,w,h);}
        const blip=first(bg,'blip');
        if(blip)await pkg.picture(ctx,pkg.byId(part,attr(blip,'r:embed')),w,h);
      }
      const showMaster=!['0','false'].includes(attr(sheet,'showMasterSp'))&&!['0','false'].includes(attr(base,'showMasterSp'));
      for(const [part,xml] of [[master,template],[layout,base],[key,sheet]]){
        if(!xml||part===master&&!showMaster)continue;
        for(const sp of kids(root(xml))){
          if(part!==key&&ph(sp))continue;
          await draw(ctx,sp,part,pkg,theme,part===key?[root(base),root(template)]:[]);
        }
      }
      pkg.check();
    }};
  }
  return {presentation,draw};
})();
