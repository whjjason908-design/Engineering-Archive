/* Permanent record identity, two scales. The wall may be a thumbnail-free
   row. A travelling print uses only the same local cover EA can show. The
   original row texture returns under a moving registration edge at landing. */
'use strict';
const Prints=(()=>{
  function source(d){
    const card=d.data,c=card?.cover;
    if(!c||!['manual','image','pptx'].includes(c.mode))return null;
    const active=d.node?.querySelector('.cover-img,.dense-thumb');
    if(active?.naturalWidth)return active;
    const src=coverAddress(card);
    if(failedCovers.has(src))return null;
    // Do not mutate the wall's lazy loading policy, error handling or caches.
    return h('img',{alt:'',decoding:'async',src});
  }
  async function ready(s){
    const waiting=[];
    for(const d of s.landings){
      const img=source(d);
      if(!img)continue;
      d.photo=img;
      if(!img.naturalWidth)waiting.push(img.decode());
    }
    if(!waiting.length)return;
    // Browsers may suspend RAF inside a theme transition. A slow or absent
    // preview still yields a typeset title plate. Never wait for an original.
    let timer;
    await Promise.race([Promise.allSettled(waiting),new Promise(ok=>{timer=setTimeout(ok,218)})]);
    clearTimeout(timer);
  }
  function line(g,text,x,y,max){
    let label=String(text||'').replace(/\s+/g,' ').trim().slice(0,160);
    if(g.measureText(label).width>max){
      const a=Array.from(label);
      let lo=0,hi=a.length;
      while(lo<hi){
        const mid=Math.ceil((lo+hi)/2);
        if(g.measureText(a.slice(0,mid).join('')+'…').width<=max)lo=mid;else hi=mid-1;
      }
      label=a.slice(0,lo).join('')+'…';
    }
    g.fillText(label,x,y,max);
  }
  function plate(s,d,index,frame){
    const photo=d.photo?.naturalWidth?d.photo:null;
    const slide=d.data?.cover?.mode==='pptx';
    const framed=slide&&['viridian','dragon','reload'].includes(s.style);
    // Preserve the large native grid's image, highlights and typography.
    if(!framed&&frame&&S.view==='compact'&&photo&&d.aperture&&d.w/d.h<1.63)return frame;
    const width=384,height=s.style==='paper'?286:354;
    const sheet=h('canvas',{width:width*2,height:height*2});
    const g=sheet.getContext('2d'),card=d.data;
    const css=getComputedStyle(d.node||s.wall);
    const val=(key,alt)=>css.getPropertyValue(key).trim()||alt;
    const page=val('--card',s.day?'#fff9e8':'#1d1a25');
    const ink=val('--ink',s.day?'#15252d':'#fff');
    const accent=val('--accent-ink',ink);
    const sans='"Segoe UI","Microsoft JhengHei",sans-serif';
    const mono='Consolas,"Microsoft JhengHei",monospace';
    const kind=card?typeCode(card):'EA',date=card&&cardDate(card);
    const m=12,band=height-114,bw=width-m*2,bh=band-m;
    g.scale(2,2);g.fillStyle=page;g.fillRect(0,0,width,height);
    g.save();g.beginPath();g.rect(m,m,bw,bh);g.clip();
    if(photo){
      // Slides are often typeset to both edges. Centre the whole page
      // inside the safe square of a bevelled stone, bubble or glass pane.
      const fit=slide?Math.min((framed?bh*.764:bw)/photo.naturalWidth,(framed?bh*.69:bh)/photo.naturalHeight):
        Math.max(bw/photo.naturalWidth,bh/photo.naturalHeight);
      const iw=fit*photo.naturalWidth,ih=fit*photo.naturalHeight;
      const left=m+(bw-iw)*.5,top=m+(bh-ih)*.5;
      if(slide){
        g.fillStyle=ink;g.globalAlpha=.085;g.fillRect(m,m,bw,bh);
        g.globalAlpha=1;g.strokeStyle=accent;g.lineWidth=2;
        g.strokeRect(left-4,top-4,iw+8,ih+8);
        d.flightAperture=[left/width,1-(top+ih)/height,(left+iw)/width,1-top/height];
      }
      g.drawImage(photo,left,top,iw,ih);
    }else{
      // The mark is deliberately typographic: no invented chart for a
      // record whose media cannot be shown.
      g.fillStyle=ink;g.globalAlpha=.085;g.fillRect(m,m,bw,bh);
      g.strokeStyle=ink;g.lineWidth=1.4;
      for(let j=-100;j<440;j+=17){g.beginPath();g.moveTo(j,m);g.lineTo(j-bh,band);g.stroke()}
      // A square crystal, bubble or film cell crops the long side. Keep
      // the whole file code inside its common central safe area.
      const cx=m+bw*.5,cy=m+bh*.5,limit=Math.min(bw-32,bh*.718);
      g.globalAlpha=1;g.textAlign='center';
      g.strokeStyle=accent;g.lineWidth=2.6;g.lineJoin='round';
      const mark=s.style==='viridian';
      g.beginPath();
      if(mark){
        g.moveTo(cx,cy-bh*.419);g.lineTo(cx+10,cy-bh*.362);g.lineTo(cx,cy-bh*.305);
        g.lineTo(cx-10,cy-bh*.362);g.closePath();
      }else{
        g.moveTo(cx-12,cy-bh*.301);g.lineTo(cx-12,cy-bh*.414);g.lineTo(cx+5,cy-bh*.414);
        g.lineTo(cx+12,cy-bh*.414+7);g.lineTo(cx+12,cy-bh*.301);g.closePath();
        g.moveTo(cx+5,cy-bh*.414);g.lineTo(cx+5,cy-bh*.414+7);g.lineTo(cx+12,cy-bh*.414+7);
      }
      g.stroke();g.fillStyle=ink;
      g.font='900 '+Math.min(54,bh*.258)+'px '+mono;
      g.fillText(kind,cx,cy+bh*.02,limit*.88);
      g.fillStyle=accent;g.fillRect(cx-limit*.34,cy+bh*.094,limit*.68,2);
      g.fillStyle=ink;g.font='bold '+Math.min(19,bh*.099)+'px '+mono;
      line(g,card?.attachments?.[0]?.name||L('實驗筆記','Field notes'),cx,cy+bh*.235,limit);
    }
    g.restore();
    d.aperture=[m/width,1-band/height,1-m/width,1-m/height];
    const x=s.style==='phantom'?36:23,limit=width-2*x;
    g.fillStyle=accent;g.font='700 17px '+mono;
    line(g,kind+(date?.text?'    '+date.text:'')+(d.pinned?'   ◆':''),x,band+24,limit-48);
    g.textAlign='right';g.fillText(String(index+1).padStart(2,'0'),width-x,band+24);g.textAlign='left';
    g.fillStyle=ink;g.font='bold 26px '+sans;line(g,d.title,x,band+58,limit);
    g.font='18px '+sans;g.globalAlpha=.85;
    line(g,[d.topic,card?.tags?.[0]?.name?'#'+card.tags[0].name:''].filter(Boolean).join('    ')||d.summary,x,band+89,limit);
    g.globalAlpha=.52;g.lineWidth=2;g.strokeStyle=accent;g.strokeRect(1,1,width-2,height-2);
    d.faceRatio=width/height;d.wallImage=frame;
    return sheet;
  }
  return {ready,plate};
})();
