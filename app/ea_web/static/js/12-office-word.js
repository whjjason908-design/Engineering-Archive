/* Local DOCX flow. Explicit page breaks and tables are preserved. Font
   metrics and natural page breaks are estimates, never original page numbers. */
'use strict';
const OfficeWord=(()=>{
  const {attr,val,number,kids,child,path,all,first,yes,hex,pt,clamp,palette,lines,line,canvas}=OfficeInk;
  const tw=(n,k,d=0)=>number(n,k,d*20)/20;
  const flag=n=>!!n&&!/^(false|off|0)$/.test(val(n));
  const pick=(els,key)=>els.map(n=>child(n,key)).find(Boolean);
  const value=(els,key)=>val(pick(els,key));
  const flowNodes=(n,depth=0)=>{
    if(depth>14)throw Error('pages_large');
    return kids(n).flatMap(c=>['p','tbl'].includes(c.localName)?[c]:
      ['sdt','sdtContent','ins','customXml','smartTag'].includes(c.localName)?flowNodes(c,depth+1):[]);
  };
  async function documentFlow(pkg){
    const doc='word/document.xml',xml=pkg.xml(doc),body=child(xml,'body');
    if(!body)throw Error('pages_broken');
    const styles=pkg.xml('word/styles.xml'),theme=palette(pkg.xml('word/theme/theme1.xml'));
    const byStyle=new Map(kids(styles,'style').map(a=>[attr(a,'styleId'),a]));
    const defaults=child(styles,'docDefaults'),defRun=path(defaults,'rPrDefault','rPr'),defPara=path(defaults,'pPrDefault','pPr');
    const inherited=id=>{
      const set=[];
      while(id&&byStyle.has(id)&&set.length<12){
        const node=byStyle.get(id);if(set.includes(node))break;set.push(node);id=val(child(node,'basedOn'));
      }
      return set;
    };
    let textCount=0,drawingCount=0;
    const warnings=pkg.warnings;
    function textStyle(r,base){
      const own=child(r,'rPr'),style=[own,...inherited(val(child(own,'rStyle'))).map(n=>child(n,'rPr')),...base,defRun].filter(Boolean);
      const f=pick(style,'rFonts'),sup=value(style,'vertAlign');
      const size=clamp(Number(value(style,'sz')||22)/2,2,260);
      const color=hex(value(style,'color'),'#192734');
      return {size:sup?size*.75:size,shift:sup==='superscript'?-size*.28:sup==='subscript'?size*.17:0,
        font:attr(f,'eastAsia')||attr(f,'ascii')||attr(f,'hAnsi'),color,bold:flag(pick(style,'b')),italic:flag(pick(style,'i')),
        under:!!value(style,'u')&&value(style,'u')!=='none',strike:flag(pick(style,'strike'))};
    }
    function paragraph(p,key,width,capacity){
      const props=child(p,'pPr'),style=inherited(val(child(props,'pStyle'))||'Normal');
      const bases=[props,...style.map(n=>child(n,'pPr')),defPara].filter(Boolean);
      const runs=[child(props,'rPr'),...style.map(a=>child(a,'rPr'))].filter(Boolean);
      const sz=textStyle(null,runs).size,space=pick(bases,'spacing'),ind=pick(bases,'ind');
      const indent=clamp(tw(ind,'left',tw(ind,'start')),0,width*.8),right=clamp(tw(ind,'right'),0,width*.8);
      const firstIndent=clamp(tw(ind,'firstLine')-tw(ind,'hanging'),-indent,width*.6);
      const room=Math.max(4,width-indent-right-Math.max(0,firstIndent));
      const leading=attr(space,'lineRule','auto')==='auto'?clamp(number(space,'line',270)/240*1.08,1,3):1.2;
      const fixed=['exact','atLeast'].includes(attr(space,'lineRule'))?tw(space,'line'):0;
      const align=value(bases,'jc')||'left';
      const chunks=[],current=[];
      if(flag(pick(bases,'pageBreakBefore')))chunks.push({break:true});
      function flush(force=false){
        if(!current.length&&!force)return;
        for(const r of lines(current,room,{size:sz,leading,fixed})){
          const x=indent+(chunks.some(a=>a.line)?0:firstIndent);
          const ratio=Math.min(1,room/Math.max(1,r.width),capacity/Math.max(1,r.height));
          chunks.push({line:r,h:r.height*ratio,x,w:width-right-x,align,scale:ratio});
        }
        current.length=0;
      }
      if(pick(bases,'numPr'))current.push({...textStyle(null,runs),text:'•  '});
      function add(r){
        const styling=textStyle(r,runs);
        if(flag(child(child(r,'rPr'),'vanish')))return;
        for(const a of kids(r)){
          const type=a.localName;
          if(type==='t'||type==='tab'||type==='noBreakHyphen'){
            const text=type==='t'?a.textContent:type==='tab'?'\t':'-';
            textCount+=text.length;if(textCount>800000||text.length>55000)throw Error('pages_large');
            current.push({text,...styling});
          }else if(type==='br'&&attr(a,'type')==='page'){
            flush();chunks.push({break:true,hard:true});
          }else if(type==='br'||type==='cr')current.push({br:true});
          else if(type==='drawing'){
            const box=first(a,'extent'),raster=first(a,'blip'),graphic=first(a,'graphicData');
            const ref=pkg.byId(key,attr(raster,'r:embed'));
            const shape=child(graphic,'wgp')||child(graphic,'wsp');
            if(first(a,'anchor'))warnings.add('flow');
            if(!raster&&!shape){warnings.add('graphic');continue;}
            if(++drawingCount>1200)throw Error('pages_large');
            const w=clamp(pt(box,'cx',room),1,25000),h=clamp(pt(box,'cy',w*.58),1,25000);
            const f=Math.min(1,room/w,(capacity-5)/h);
            current.push({figure:{key,source:ref,shape,w:w*f,h:h*f,scale:f,crop:first(a,'srcRect')}});
          }else if(['pict','object','sym'].includes(type))warnings.add('graphic');
        }
      }
      function descend(node,level=0){
        if(level>20)throw Error('pages_large');
        for(const item of kids(node)){
          if(item.localName==='r')add(item);
          else if(['hyperlink','smartTag','ins','sdt','sdtContent','fldSimple','customXml'].includes(item.localName))descend(item,level+1);
          else if(['oMath','oMathPara'].includes(item.localName)){
            const raw=all(item,'t').map(t=>t.textContent).join('');
            current.push({text:raw,...textStyle(null,runs)});warnings.add('formula');
          }
        }
      }
      descend(p);flush(!chunks.length);
      const firstLine=chunks.find(a=>a.line),lastLine=chunks.findLast(a=>a.line);
      if(firstLine)firstLine.before=clamp(tw(space,'before'),0,capacity*.4);
      if(lastLine)lastLine.after=clamp(tw(space,'after',4),0,capacity*.4);
      return chunks;
    }
    const total=(a,measure=x=>x)=>a.reduce((n,v)=>n+measure(v),0);
    const size=r=>(r.before||0)+(r.h||0)+(r.after||0);
    const pages=[];
    let section=null,box=null,at=0,page=null,hard=false;
    const next=()=>{
      if(pages.length>=3000)throw Error('pages_large');
      page={box,items:[],section};
      pages.push(page);at=box.y;
    };
    function segment(s){
      section=s;
      const paper=child(s,'pgSz'),margin=child(s,'pgMar');
      const w=clamp(tw(paper,'w',595),110,2500),h=clamp(tw(paper,'h',842),110,2500);
      const x=clamp(tw(margin,'left',62),0,w*.41),y=clamp(tw(margin,'top',62),0,h*.41);
      const pageWidth=w-x-clamp(tw(margin,'right',62),0,w*.41),pageHeight=h-y-clamp(tw(margin,'bottom',62),0,h*.41);
      box={w,h,x,y,width:pageWidth,height:pageHeight,head:tw(margin,'header',28),foot:tw(margin,'footer',28)};
      if(number(child(s,'cols'),'num',1)>1)warnings.add('flow');
      next();
    }
    function put(items){
      for(const r of items){
        if(r.break){
          if(page.items.length||r.hard)next();
          if(r.hard)hard=true;
          continue;
        }
        if(at+size(r)>(box.y+box.height+.03)&&page.items.length)next();
        const offset=at===box.y?0:(r.before||0);
        page.items.push({...r,x:box.x+r.x,y:at+offset});at+=offset+r.h+(r.after||0);
      }
    }
    async function table(node){
      const declared=kids(child(node,'tblGrid'),'gridCol').map(c=>Math.max(.1,tw(c,'w',1)));
      for(const row of kids(node,'tr')){
        await pkg.yield();
        const cells=kids(row,'tc'),list=[];
        const cols=declared.length?declared:cells.map(()=>1);
        const unit=box.width/(total(cols)||1);let col=0,x=0;
        for(const c of cells){
          const cp=child(c,'tcPr'),span=clamp(number(child(cp,'gridSpan'),'val',1),1,99);
          const w=Math.max(2,unit*total(cols.slice(col,col+span)));
          const color=hex(attr(child(cp,'shd'),'fill'),'#ffffff');
          const content=flowNodes(c).flatMap(p=>p.localName==='p'?paragraph(p,doc,Math.max(1,w-10),box.height-14):[]);
          if(child(c,'tbl')||child(cp,'vMerge'))warnings.add('flow');
          list.push({color,x,w,content:content.filter(r=>r.line)});
          x+=w;col+=span;
        }
        let minimum=clamp(tw(path(row,'trPr','trHeight'),'val',14),1,box.height);
        // A row taller than one sheet is split into complete lines per cell.
        while(list.length){
          const whole=Math.max(minimum,...list.map(e=>total(e.content,size)+9));
          if(at+whole>box.y+box.height&&page.items.length)next();
          const slots=list.map(e=>{
            let used=0,n=0;
            while(n<e.content.length&&(n===0||used+size(e.content[n])<=box.height-9))used+=size(e.content[n++]);
            return {...e,content:e.content.splice(0,n),used};
          });
          const h=Math.min(box.height,Math.max(minimum,...slots.map(s=>s.used+9)));
          for(const slot of slots){
            page.items.push({cell:true,x:box.x+slot.x,y:at,w:slot.w,h,bg:slot.color});
            let y=at+4;
            for(const r of slot.content){
              page.items.push({...r,x:box.x+slot.x+5+r.x,y:y+(r.before||0)});
              y+=size(r);
            }
          }
          at+=h;
          if(list.every(slot=>slot.content.length===0))break;
          next();minimum=1;
        }
      }
      at+=6;
    }
    const blocks=flowNodes(body);let from=0;
    for(let i=0;i<=blocks.length;i++){
      const setting=i===blocks.length?child(body,'sectPr'):path(blocks[i],'pPr','sectPr');
      if(!setting&&i<blocks.length)continue;
      if(i===blocks.length&&from===blocks.length&&pages.length)break;
      segment(setting);
      for(let j=from;j<=i&&j<blocks.length;j++){
        await pkg.yield();
        const block=blocks[j];
        if(block.localName==='tbl')await table(block);
        else put(paragraph(block,doc,box.width,box.height));
      }
      from=i+1;
    }
    if(!pages.length)throw Error('pages_broken');
    if(first(body,'altChunk'))warnings.add('embedded');
    async function paintItem(ctx,r){
      if(r.cell){
        ctx.fillStyle=r.bg;ctx.fillRect(r.x,r.y,r.w,r.h);
        ctx.strokeStyle='#b9c5ce';ctx.lineWidth=.55;ctx.strokeRect(r.x,r.y,r.w,r.h);
      }else if(r.line.figure){
        const f=r.line.figure;
        const dx=['center','ctr'].includes(r.align)?(r.w-f.w)/2:r.align==='right'?r.w-f.w:0;
        ctx.save();ctx.translate(r.x+dx,r.y);
        if(f.shape){ctx.scale(f.scale,f.scale);await OfficeSlides.draw(ctx,f.shape,f.key,pkg,theme);}
        else await pkg.picture(ctx,f.source,f.w,f.h,f.crop);
        ctx.restore();
      }else line(ctx,r.line,r.x,r.y,r.w,r.align,r.scale);
    }
    return {count:pages.length,hard,aspect:n=>pages[n-1].box.w/pages[n-1].box.h,paint:async(n,c,pixels)=>{
      const sheet=pages[n-1],b=sheet.box;
      const ctx=canvas(c,b.w,b.h,pixels);
      for(const r of sheet.items){await pkg.yield();await paintItem(ctx,r);}
      for(const name of ['header','footer']){
        const rel=kids(sheet.section,name+'Reference').find(r=>attr(r,'type')==='default');
        const key=pkg.byId(doc,attr(rel,'r:id')),region=pkg.xml(key);
        let top=name==='header'?b.head:b.h-b.foot-11;
        const bottom=name==='header'?b.y:b.h;
        for(const pp of kids(region,'p')){
          for(const r of paragraph(pp,key,b.width,b.height)){
            if(!r.line||top+r.h>bottom)continue;
            await paintItem(ctx,{...r,x:b.x+r.x,y:top});top+=r.h;
          }
        }
      }
      pkg.check();
    }};
  }
  return {documentFlow};
})();
