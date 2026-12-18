/* Offline Office drawing primitives. XML nodes never enter the page DOM.
   All coordinates here are in typographic points. Only raster data produced
   by the authenticated package reader may be decoded as images. */
'use strict';
const OfficeInk=(()=>{
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const attr=(el,name,d='')=>el?.getAttribute(name)??el?.getAttribute('w:'+name)??el?.getAttribute('r:'+name)??d;
  const val=el=>attr(el,'val');
  const number=(el,key,d=0)=>{
    const n=Number(attr(el,key,d));return Number.isFinite(n)?clamp(n,-2e9,2e9):d;
  };
  const kids=(el,key)=>Array.from(el?.children||[]).filter(n=>!key||n.localName===key);
  const child=(el,key)=>kids(el,key)[0];
  const path=(el,...keys)=>keys.reduce(child,el);
  const all=(el,key)=>Array.from(el?.getElementsByTagNameNS('*',key)||[]);
  const first=(el,key)=>el?.getElementsByTagNameNS('*',key)?.[0];
  const yes=value=>/^(1|on|true)$/i.test(value);
  const hex=(value,otherwise='')=>/^[a-f0-9]{6}$/i.test(value||'')?'#'+value:otherwise;
  const pt=(el,key,d=0)=>number(el,key,d*12700)/12700;
  const themeDefault={dk1:'#121212',dk2:'#1c3652',lt1:'#ffffff',lt2:'#e9eef4',
    accent1:'#4472c4',accent2:'#ed7d31',accent3:'#a5a5a5',accent4:'#ffc000',accent5:'#5b9bd5',
    accent6:'#70ad47',hlink:'#245db2',folHlink:'#85548e'};
  const tone={white:'#ffffff',black:'#000000',blue:'#0000ff',red:'#ff0000',green:'#008000',
    yellow:'#ffff00',gray:'#808080',orange:'#ffa500',purple:'#800080',silver:'#c0c0c0',navy:'#000080'};
  function paint(parent,theme={},fallback=''){
    const node=kids(parent).find(n=>/^(s?rgb|sys|scheme|prst|scrgb)Clr$/i.test(n.localName));
    if(!node)return fallback;
    const value=val(node), color=node.localName==='schemeClr'?
       (theme[value]||themeDefault[value]||fallback):node.localName==='prstClr'?(tone[value]||fallback):
       hex(value,hex(attr(node,'lastClr'),fallback));
    if(!/^#[a-f0-9]{6}$/i.test(color))return color;
    let rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)),alpha=1;
    for(const m of kids(node)){
      const v=number(m,'val')/100000;
      if(m.localName==='tint')rgb=rgb.map(x=>255-(255-x)*v);
      if(m.localName==='shade'||m.localName==='lumMod')rgb=rgb.map(x=>x*v);
      if(m.localName==='lumOff')rgb=rgb.map(x=>x+255*v);
      if(m.localName==='alpha')alpha=clamp(v,0,1);
    }
    return '#'+[...rgb,...(alpha<1?[alpha*255]:[])].map(x=>Math.round(clamp(x,0,255)).toString(16).padStart(2,'0')).join('');
  }
  function palette(xml,map){
    const theme={...themeDefault};
    for(const item of kids(first(xml,'clrScheme')))theme[item.localName]=paint(item,{},theme[item.localName]);
    for(const [key,base] of Object.entries({bg1:'lt1',bg2:'lt2',tx1:'dk1',tx2:'dk2'}))
      theme[key]=theme[attr(map,key)]||theme[base];
    return theme;
  }
  function fill(ctx,el,theme,w,h,otherwise=''){
    if(child(el,'noFill'))return '';
    if(child(el,'solidFill'))return paint(child(el,'solidFill'),theme,otherwise);
    const g=child(el,'gradFill');
    if(g){
      const a=number(child(g,'lin'),'ang')*Math.PI/10800000, k=(Math.abs(w*Math.cos(a))+Math.abs(h*Math.sin(a)))/2;
      const dx=k*Math.cos(a),dy=k*Math.sin(a),gr=ctx.createLinearGradient(w/2-dx,h/2-dy,w/2+dx,h/2+dy);
      for(const stop of all(g,'gs'))gr.addColorStop(clamp(number(stop,'pos')/1e5,0,1),paint(stop,theme,'#ffffff'));
      return gr;
    }
    return otherwise;
  }
  const font=style=>{
    const family=String(style.font||'').replace(/[^\p{L}\p{N} _-]/gu,'').slice(0,65);
    const name=family&&!/^(mj|mn)[a-z-]+$/i.test(family)?'"'+family+'",':'';
    return (style.italic?'italic ':'')+(style.bold?'700 ':'400 ')+clamp(style.size||11,.6,500)+'px '+name+
      '"Segoe UI","Microsoft JhengHei","Microsoft YaHei",Arial,sans-serif';
  };
  const reserve=document.createElement('canvas').getContext('2d');
  const advance=(text,style)=>{reserve.font=style.face||font(style);return reserve.measureText(text).width;};
  // A line consists of independent, measured runs. Split long words and CJK
  // at actual code points instead of clipping a paragraph to a fixed height.
  function lines(runs,width,{size=11,wrap=true,leading=1.23,fixed=0}={}){
    const result=[];
    let parts=[],length=0,em=0;
    function next(force=false){
      if(parts.length||force){
        const top=Math.max(.6,em||size);
        result.push({parts,width:length,em:top,height:Math.max(top*1.04,fixed||top*leading)});
      }
      parts=[];length=em=0;
    }
    const grow=(str,style,w)=>{
      if(!str)return;
      if(length>0&&wrap&&length+w>width+.03){next();if(/^\s+$/.test(str))return;}
      const end=parts.at(-1);
      if(end?.style===style){end.text+=str;end.width+=w;}
      else parts.push({text:str,width:w,style});
      length+=w;em=Math.max(em,style.size);
    };
    for(const r of runs){
      if(!r)continue;
      if(r.br){next(true);continue;}
      if(r.figure){
        next();result.push({...r,width:r.figure.w,height:r.figure.h+3,em:0,parts:[]});continue;
      }
      if(!r.text)continue;
      const style={...r,size:clamp(r.size||size,.6,500)};
      style.face=font(style);reserve.font=style.face;
      for(const token of r.text.replace(/\t/g,'    ').matchAll(/[a-z0-9_.:,\-+%]+|[^\S\r\n]+|\r\n|./gisu)){
        const s=token[0];
        if(s==='\n'||s==='\r'||s==='\r\n'){next(true);continue;}
        const w=reserve.measureText(s).width;
        if(wrap&&w>width&&s.length>1){for(const ch of s)grow(ch,style,reserve.measureText(ch).width);}
        else grow(s,style,w);
      }
    }
    next(!result.length);return result;
  }
  function line(ctx,row,x,y,w,align='l',scale=1){
    let pos=x+(['center','ctr','bothCenter'].includes(align)?(w-row.width*scale)/2:
                ['right','end','r'].includes(align)?w-row.width*scale:0);
    const baseline=y+(row.height*.5+row.em*.34)*scale;
    ctx.save();ctx.translate(pos,baseline);ctx.scale(scale,scale);ctx.textBaseline='alphabetic';ctx.textAlign='left';
    let at=0;
    for(const p of row.parts){
      const a=p.style;ctx.font=a.face;ctx.fillStyle=a.color||'#182230';
      ctx.fillText(p.text,at,a.shift||0);
      if(a.under||a.strike)ctx.fillRect(at,a.under?a.size*.115:-a.size*.31,p.width,Math.max(.5,a.size*.05));
      at+=p.width;
    }
    ctx.restore();
  }
  const abort=()=>new DOMException('Cancelled','AbortError');
  class Package{
    constructor(data,signal){
      this.data=data;this.signal=signal;this.trees=new Map();this.photos=new Map();
      this.warnings=new Set(data.notes||[]);this.last=performance.now();
    }
    check(){if(this.signal.aborted||!this.data)throw abort();}
    async yield(){
      this.check();
      if(performance.now()-this.last>10){await new Promise(r=>setTimeout(r,1));this.last=performance.now();this.check();}
    }
    xml(key){
      this.check();if(!key||!Object.hasOwn(this.data.xml,key))return null;
      if(this.trees.has(key))return this.trees.get(key);
      const doc=new DOMParser().parseFromString(this.data.xml[key],'application/xml');
      if(doc.documentElement?.localName==='parsererror'||first(doc,'parsererror'))throw Error('pages_broken');
      if(this.trees.size>=12)this.trees.delete(this.trees.keys().next().value);
      this.trees.set(key,doc.documentElement);return doc.documentElement;
    }
    refs(key){return this.data.links[key]||{};}
    byId(key,id){
      const refs=this.refs(key);
      return id&&Object.hasOwn(refs,id)?refs[id][1]:null;
    }
    type(key,kind){return Object.values(this.refs(key)).find(a=>a[0]===kind)?.[1];}
    async picture(ctx,key,w,h,crop){
      this.check();let image=this.photos.get(key);
      if(!image){
        const raw=this.data.media[key];
        if(typeof raw==='string'&&/^data:image\/(jpeg|png|gif|webp|bmp);base64,/.test(raw)){
          image=new Image();image.decoding='async';image.src=raw;
          try{await image.decode();}catch{image=null;}
          this.check();
          if(image&&image.naturalWidth*image.naturalHeight>32000000)image=null;
          if(image){
            if(this.photos.size>=4)this.photos.delete(this.photos.keys().next().value);
            this.photos.set(key,image);
          }
        }
      }
      if(!image){
        this.warnings.add('graphic');ctx.fillStyle='#e4ebed';ctx.fillRect(0,0,w,h);
        ctx.fillStyle='#526872';ctx.font=font({size:clamp(w/14,4,13)});ctx.textAlign='center';
        ctx.fillText(L('圖片無法顯示','Image unavailable'),w/2,h/2);ctx.textAlign='left';return;
      }
      const iw=image.naturalWidth,ih=image.naturalHeight;
      const trim=k=>clamp(number(crop,k)/1e5,-4,.999);
      const sx=trim('l')*iw,sy=trim('t')*ih,sw=iw-sx-trim('r')*iw,sh=ih-sy-trim('b')*ih;
      if(sw>0&&sh>0)ctx.drawImage(image,sx,sy,sw,sh,0,0,w,h);
    }
    close(){this.data=null;this.trees.clear();this.photos.clear();}
  }
  function canvas(c,width,height,pixels){
    if(!(width>0&&height>0&&width<1e5&&height<1e5))throw Error('pages_large');
    const scale=Math.min(pixels/width,2800/height,Math.sqrt(4800000/(width*height)));
    c.width=Math.max(1,Math.ceil(scale*width));c.height=Math.max(1,Math.ceil(scale*height));
    const ctx=c.getContext('2d',{alpha:false});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.scale(scale,scale);return ctx;
  }
  return {attr,val,number,kids,child,path,all,first,yes,hex,pt,clamp,paint,palette,fill,font,advance,lines,line,canvas,Package,abort};
})();
