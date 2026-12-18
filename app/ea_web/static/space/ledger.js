/* 紙境 · Clothbound field ledger. The boards rotate about the hinge.
   Page vertices integrate tangent angles along the sheet, keeping each strip's arc length. */
'use strict';
window.createLedger=function createLedger(ctx){
  const {T,unit,w,h,pi,tau,sin,cos,rng,clamp,ramp,mix,root,group,mesh,flat,paint,basic,graphic,box,ring,cord,disc,shape,text,images,quality}=ctx;
  const W=1.87,H=2.51;
  const gold=paint(0xe4b96d,{metalness:.57,roughness:.33});
  const goldDim=paint(0xa9773b,{metalness:.38,roughness:.57});
  const ivory=paint(0xf6e8c5,{roughness:.82,metalness:0});
  const crimson=paint(0x932517,{roughness:.83,metalness:.04});
  const linen=paint(0x183f32,{roughness:.91});
  const thread=paint(0xb58d61,{roughness:.83});
  const Wpx=768,Hpx=1024;
  // Tile a small grain sample. This avoids canvas readback for each book page.
  const fibres=document.createElement('canvas');fibres.width=fibres.height=164;
  const fibreCtx=fibres.getContext('2d'),sample=fibreCtx.createImageData(164,164);
  for(let i=0;i<sample.data.length;i+=4){
    const c=rng()<.5?0:255;
    sample.data[i]=sample.data[i+1]=sample.data[i+2]=c;sample.data[i+3]=rng()*18;
  }
  fibreCtx.putImageData(sample,0,0);
  function grain(g,width,height,amt){
    g.save();g.globalAlpha=amt/19;g.fillStyle=g.createPattern(fibres,'repeat');g.fillRect(0,0,width,height);g.restore();
  }
  function rectangle(g,x,y,width,height,radius){
    g.beginPath();g.roundRect(x,y,width,height,radius);g.stroke();
  }
  function line(g,x1,y1,x2,y2){
    g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.stroke();
  }
  function weave(g,width,height){
    const base=g.createLinearGradient(0,0,width,height);
    base.addColorStop(0,'#27584a');base.addColorStop(.45,'#184032');base.addColorStop(1,'#0e2a25');
    g.fillStyle=base;g.fillRect(0,0,width,height);
    for(let i=0;i<width;i+=3){
      g.fillStyle=i%2?'#79b59426':'#061d1b40';g.fillRect(i,0,1,height);
    }
    for(let j=1;j<height;j+=3){
      g.fillStyle=j%2?'#e6edce10':'#02090530';g.fillRect(0,j,width,1);
    }
    grain(g,width,height,14);
    const seam=g.createLinearGradient(0,0,93,0);
    [ [0,'#04101073'],[.24,'#eef4be0e'],[.64,'#081f18a0'],[.73,'#011009b0'],[.78,'#66957449'],[1,'#16332200'] ].forEach(([x,c])=>seam.addColorStop(x,c));
    g.fillStyle=seam;g.fillRect(0,0,93,height);
  }
  function emboss(g,width,height){
    const metal=g.createLinearGradient(120,0,620,830);
    [[0,'#b1873f'],[.26,'#ffe7a1'],[.48,'#e6c681'],[.56,'#cca25b'],[.78,'#ffe2a1'],[1,'#bb8a3d']].forEach(([p,c])=>metal.addColorStop(p,c));
    g.strokeStyle=metal;g.fillStyle=metal;g.lineWidth=2;
    rectangle(g,81,31,653,962,15);
    g.lineWidth=1;rectangle(g,89,39,637,946,12);
    g.setLineDash([8,6]);g.strokeStyle='#c4ad72';rectangle(g,15,15,738,994,18);g.setLineDash([]);
    g.strokeStyle=metal;
    for(const x of [111,704])for(const y of [63,960]){
      g.save();g.translate(x,y);g.rotate(pi/4);g.strokeRect(-8,-8,16,16);g.fillRect(-3,-3,6,6);g.restore();
    }
    // A surveying plate. Hand-drawn elevation contours and a brass sun at the horizon.
    g.save();g.translate(386,425);g.lineWidth=3;g.beginPath();g.arc(0,0,205,0,tau);g.stroke();
    g.lineWidth=1;g.beginPath();g.arc(0,0,214,0,tau);g.stroke();
    for(let n=0;n<120;n++){
      g.rotate(tau/120);line(g,214,0,n%10===0?233:n%5===0?226:219,0);
    }
    g.beginPath();g.arc(0,0,198,0,tau);g.clip();
    g.fillStyle=metal;g.beginPath();g.arc(53,-80,51,0,tau);g.fill();
    g.strokeStyle=metal;
    for(let i=0;i<32;i++){
      const a=i*tau/32;
      line(g,53+62*cos(a),-80+62*sin(a),53+(i%4?76:89)*cos(a),-80+(i%4?76:89)*sin(a));
    }
    for(let j=0;j<31;j++){
      g.lineWidth=j%5===0?3:1.35;g.beginPath();
      for(let x=-205;x<=210;x+=3){
        const y= j*10-19+sin(x*.021+j*.17)*22+cos(.031*x-j*.12)*9+sin(x*.054+j*.27)*5-43*Math.exp(-(((x+76)/47)**2));
        g.lineTo(x,y);
      }
      g.stroke();
    }
    g.restore();
    g.shadowColor='#001813bd';g.shadowOffsetY=2;
    text(g,'E N G I N E E R I N G',388,111,'bold 31px Georgia',metal);
    text(g,'A R C H I V E',388,156,'bold 31px Georgia',metal);
    text(g,'Field Notes',386,746,'italic bold 83px Georgia',metal);
    g.lineWidth=1.3;line(g,157,815,615,815);
    text(g,'M O T I O N    L A B     /     0 8',388,855,'bold 23px Consolas',metal);
    text(g,'✦',388,933,'33px Georgia',metal);
    line(g,271,931,357,931);line(g,418,931,500,931);
  }
  const frontMap=graphic(Wpx,Hpx,(g,w,h)=>{weave(g,w,h);emboss(g,w,h)});
  const backMap=graphic(384,512,(g,w,h)=>{
    weave(g,w,h);
    g.strokeStyle='#c7a365';g.lineWidth=1;
    rectangle(g,19,18,330,476,9);
    g.translate(184,257);g.scale(-1,1);
    text(g,'EA',0,0,'italic bold 72px Georgia','#e5c680');
    text(g,'A R C H I V E',0,54,'14px Georgia','#e5c680');
  });
  const frontMat=paint(0xffffff,{map:frontMap,roughness:.77,metalness:.12,bumpMap:frontMap,bumpScale:.0012});
  ctx.finish(frontMat,'linen');
  const backMat=paint(0xffffff,{map:backMap,roughness:.79,metalness:.12});
  const pagesMap=graphic(512,128,(g,w,h)=>{
    g.fillStyle='#efd9ad';g.fillRect(0,0,w,h);
    for(let i=0;i<h;i++){
      g.fillStyle='rgba(125,87,43,'+rng()*.36+')';g.fillRect(0,i,w,1);
      g.fillStyle='#fff8d066';g.fillRect(rng()*w*.35,i,rng()*w,1);
    }
    grain(g,w,h,11);
  });
  const foreMap=graphic(128,512,(g,w,h)=>{
    g.save();g.translate(w,0);g.rotate(pi/2);g.drawImage(pagesMap.image,0,0,h,w);g.restore();
  });
  const longEdge=paint(0xfffdf5,{map:pagesMap,roughness:.85}),shortEdge=paint(0xfffdf8,{map:foreMap,roughness:.85});
  const book=group(root);
  // Keep the catalogue, landing plane and front hinge invariant. More
  // results add signatures behind the top sheet, up to the binding limit.
  const thickness=.129+.163*Math.min(1,Math.log10(1+ctx.total)/5.62);
  const extra=thickness-.207;
  const back=box(book,W,H,.067,backMat,0,0,-.15-extra,.038,.013);
  box(book,W-.05,H-.056,.008,ivory,0,0,-.111-extra,.044,.002);
  const block=box(book,W-.085,H-.098,.207,ivory,-.013,0,-.004,.023,.005);
  const leafEdge=flat(book,W-.13,.205,longEdge,-.015,-(H-.096)/2,-.004);leafEdge.rotation.x=pi/2;
  const topEdge=flat(book,W-.13,.205,longEdge,-.015,(H-.096)/2,-.004);topEdge.rotation.x=-pi/2;
  const fore=flat(book,.205,H-.16,shortEdge,(W-.084)/2-.012,0,-.004);fore.rotation.y=pi/2;
  block.scale.z=thickness/.207;
  leafEdge.scale.y=topEdge.scale.y=fore.scale.x=thickness/.207;
  for(const edge of [block,leafEdge,topEdge,fore])edge.position.z-=extra*.5;
  const hinge=group(book,-W/2+.018,0,.143);
  const board=box(hinge,W-.014,H,.067,frontMat,W/2-.01,0,0,.04,.013);
  // A separate foil impression keeps the cover cloth matte between strokes.
  const foil=graphic(Wpx,Hpx,emboss);
  const foilMat=paint(0xffecbb,{map:foil,metalness:.35,roughness:.27,emissiveMap:foil,emissive:0xc49a60,emissiveIntensity:.72,transparent:true,depthWrite:false,opacity:.87});
  ctx.finish(foilMat,'gilt');
  const tooling=flat(hinge,W-.014,H,foilMat,W/2-.01,0,.035);
  tooling.castShadow=false;
  const bookplate=graphic(512,688,(g,w,h)=>{
    g.fillStyle='#ead5ae';g.fillRect(0,0,w,h);grain(g,w,h,10);
    g.strokeStyle='#9e6538';g.lineWidth=1.5;rectangle(g,12,12,w-24,h-24,8);
    g.translate(w,0);g.scale(-1,1);
    g.fillStyle='#fff6d8';g.fillRect(65,128,380,346);
    g.strokeStyle='#6b7862';rectangle(g,77,139,356,322,1);rectangle(g,81,143,348,314,1);
    text(g,'EX  LIBRIS',255,206,'bold 38px Georgia','#315040');
    text(g,'EA',255,296,'italic bold 76px Georgia','#315040');
    text(g,'A R C H I V E',255,370,'bold 18px Georgia','#315040');
    g.save();g.translate(378,437);g.rotate(-.32);g.strokeStyle='#a1422b';g.lineWidth=4;
    g.beginPath();g.arc(0,0,53,0,tau);g.stroke();g.beginPath();g.arc(0,0,43,0,tau);g.stroke();
    text(g,'07',0,0,'bold 43px Georgia','#a1422b');g.restore();
  });
  const inner=flat(hinge,W-.068,H-.058,paint(0xffffff,{map:bookplate,side:T.DoubleSide}),W/2-.01,0,-.036);
  inner.rotation.y=0;
  const spine=mesh(book,new T.CylinderGeometry(.188,.188,H-.013,36,1,false,pi,pi),linen,-W/2+.028,0,-.002);
  box(book,.085,H-.024,.345+extra,linen,-W/2+.026,0,-.003-extra*.5,.011);
  spine.position.z-=extra*.5;spine.scale.z=1+extra/.376;
  for(const y of [-1.12,-1.044,-.68,.68,1.044,1.12]){
    const band=mesh(book,new T.CylinderGeometry(.191,.191,.017,36,1,true,pi,pi),gold,-W/2+.028,y,-.002-extra*.5);band.scale.z=1+extra/.382;
  }
  const spineText=graphic(640,90,(g)=>{
    text(g,'E N G I N E E R I N G     /     E A',320,44,'bold 24px Georgia','#e8cf91');
  });
  const lettering=flat(book,1.30,.17,basic({map:spineText,transparent:true,depthWrite:false}),-W/2-.161,0,0);
  lettering.rotation.set(0,-pi/2,pi/2);
  for(const d of [-1,1]){
    const brace=group(hinge,W-.118,d*(H/2-.088),.037);
    const vertices=[[.08,.08],[-.087,.08],[.08,-.087]];
    if(d===-1)vertices.forEach(p=>p[1]*=-1);
    shape(brace,vertices,.005,gold,.003,0,0,.004);
    disc(brace,.012,.006,goldDim,.043,.044*d,.006,16);
    box(hinge,.012,.18,.066,gold,W-.017,d*(H/2-.11),0,.002);
  }
  ctx.places.grip(hinge,0,W-.105,-H*.5+.126,.056,.292,'corner');
  const strap=group(hinge,W-.253,0,.036);
  box(strap,.094,H+.004,.014,crimson,0,0,.002,.004);
  for(let i=-3;i<=3;i++)box(strap,.002,H+.004,.002,i%2?thread:crimson,.011*i,0,.01);
  const buckle=box(strap,.123,.194,.028,gold,0,-.46,.023,.018);
  box(strap,.092,.161,.013,crimson,0,-.46,.039,.009);
  for(const y of [-.525,-.405])disc(strap,.012,.009,gold,0,y,.051,16);
  // A stitched ribbon on the bottom edge and three colour-coded index tabs.
  const ribbon=group(book,.34,-H/2+.055,-.012);
  shape(ribbon,[[-.064,.05],[.064,.05],[.07,-.314],[0,-.262],[-.074,-.318]],.009,crimson,0,0,0,.002);
  // Index actual subjects once, in printed order. Missing subjects leave
  // empty space on the edge rather than inventing three chapters.
  const tabs=[],subjects=new Set();
  for(const [index,record] of ctx.landings.entries()){
    const topic=record.data?.categories?.[0]||record.topic||record.title;
    if(!topic||subjects.has(topic))continue;
    subjects.add(topic);
    const i=tabs.length;
    const tab=group(book,W/2-.061,.864-i*.403,.079-i*.064);
    const grip=ctx.places.grip(tab,index,.117,0,.02,.164,'index');
    ctx.places.tag(tab,index,.117,0,.02,.151);
    grip.title=topic;
    tabs.push({tab,index,topic});
    const paper=[crimson,goldDim,linen][i];
    box(tab,.315,.361,.014,paper,0,0,0,.024,.004);
    const ink=graphic(258,84,(g,width,height)=>{
      g.font='bold 41px "Microsoft JhengHei UI",Georgia';
      g.fillStyle=i===1?'#fff5c5':'#fff4d4';g.textAlign='center';g.textBaseline='middle';
      g.fillText(Array.from(topic).slice(0,5).join(''),width*.51,height*.526,228);
    });
    const inked=flat(tab,.326,.102,basic({map:ink,transparent:true,depthWrite:false}),.090,0,.01);
    inked.rotation.z=-pi/2;
    for(const y of [-.139,.139])disc(tab,.009,.004,gold,.018,y,.01,12);
    if(tabs.length===3)break;
  }
  // The reader's last slip leaves a small brass clip. In an open book it
  // moves with the index, without obscuring the live title or its hit target.
  const clip=group(book,0,H*.5-.084,.135);
  const loopPath=[[-.034,-.082,0],[-.034,.099,0],[-.012,.129,0],[.031,.112,0],[.037,.072,0],
    [.037,-.128,0],[.014,-.152,0],[-.009,-.13,0],[-.009,.052,0],[.012,.064,0],[.013,-.089,0]];
  cord(clip,loopPath,.008,gold,false,46);
  const stitchFlag=group(book,0,0,0);
  const flagMat=paint(0xa22a19,{roughness:.89,metalness:.02});
  shape(stitchFlag,[[-.049,.084],[.049,.084],[.049,-.127],[0,-.096],[-.049,-.127]],.004,flagMat,0,0,0,.002);
  disc(stitchFlag,.017,.004,gold,0,.029,.01,16);
  box(stitchFlag,.059,.005,.003,thread,0,-.036,.008);
  box(stitchFlag,.045,.005,.003,thread,0,-.05,.008);
  const verso=graphic(540,720,(g,width,height)=>{
    g.translate(width,0);g.scale(-1,1);
    g.fillStyle='#fff5db';g.fillRect(0,0,width,height);grain(g,width,height,10);
    g.strokeStyle='#b9a88b';g.lineWidth=1;rectangle(g,25,25,width-50,height-50,2);
    text(g,'OBSERVATIONS',53,58,'bold 17px Consolas','#55685d','left');
    text(g,'EA',486,58,'italic bold 24px Georgia','#a1422b','right');
    g.strokeStyle='#a8b4a7';line(g,47,86,493,86);
    for(let y=123;y<678;y+=28){g.strokeStyle='#a7b3af99';line(g,49,y,490,y)}
    g.strokeStyle='#cc8164';line(g,73,86,73,661);
    g.save();g.translate(272,302);g.rotate(-.1);g.strokeStyle='#3d635c';g.lineWidth=1.4;
    for(let i=0;i<29;i++){
      g.beginPath();
      for(let j=-170;j<172;j+=3)g.lineTo(j,50*sin(.021*j+.052*i)+12*cos(j*.043-.135*i)+4*i-40);
      g.stroke();
    }
    g.restore();
    text(g,'F I G .    0 8',270,511,'17px Georgia','#615747');
  });
  const reverseMat=paint(0xffffff,{map:verso,side:T.BackSide,roughness:.92,metalness:0});
  // The two leaves form a single 6-position field catalogue. The physical mounts
  // and the card carriers below use these same coordinates in book-local units.
  const leafW=W-.112,leafH=H-.112,leftEdge=-W/2+.047;
  const slots=images.map((image,i)=>{
    const side=i%2?1:-1,row=Math.floor(i/2);
    const ratio=image.width/image.height;
    const total=Math.ceil((images.length-i%2)/2);
    const width=Math.min(total===1?.936:.812,(total===1?.978:total===2?.725:.556)*ratio),height=width/ratio;
    const y=total===1?.023:total===2?.437-.861*row:.624-row*.651;
    const x=leftEdge+side*(.906+(row%2?-.268:.286));
    return {x,y,w:width,h:height,side,roll:side*(row%2?.062:-.052)};
  });
  const labels=['Observations','Specimen','Study','Reference','Notes','Section'];
  function catalogue(g,width,height,side,printing=false){
    g.save();
    if(side<0){g.translate(width,0);g.scale(-1,1)}
    if(!printing){
    g.fillStyle=side<0?'#f9efd1':'#fff7df';g.fillRect(0,0,width,height);
    grain(g,width,height,13);
    const spine=side<0?width:0;
    const AO=g.createLinearGradient(spine,0,spine+side*width*.23,0);
    AO.addColorStop(0,'#56391b47');AO.addColorStop(.16,'#71491a21');AO.addColorStop(1,'#684b2300');
    g.fillStyle=AO;g.fillRect(0,0,width,height);
    g.strokeStyle='#8175548f';g.lineWidth=1.6;rectangle(g,20,20,width-40,height-40,6);
    g.strokeStyle='#6c967853';g.lineWidth=1.1;
    for(let y=114;y<height-40;y+=28)line(g,36,y,width-36,y);
    text(g,side<0?'FIELD  JOURNAL':'PLATE  INDEX',width*.5,62,'bold 26px Georgia','#254a3a');
    g.strokeStyle='#355648';line(g,51,89,width-51,89);
    g.strokeStyle='#b54e318c';line(g,51,94,width-51,94);
    }
    for(let row=0;row<3;row++){
      const i=row*2+(side===1?1:0),slot=slots[i];
      if(!slot)continue;
      const origin=side<0?leftEdge-leafW*.5:-.015;
      const x=((slot.x-origin)/leafW+.5)*width;
      const y=(.5-slot.y/leafH)*height;
      const a=slot.w/leafW*width,b=slot.h/leafH*height;
      g.save();g.translate(x,y);g.rotate(-slot.roll);
      if(printing){
        g.drawImage(images[i],-a*.5,-b*.5,a,b);
        g.fillStyle='#c6a05d70';g.fillRect(-a*.19,-b*.53,a*.38,10);
        g.strokeStyle='#89633355';g.lineWidth=.76;
        g.strokeRect(-a*.19,-b*.53,a*.38,10);
        g.restore();continue;
      }
      g.fillStyle='#492c1514';g.fillRect(-a*.5-6,-b*.5-4,a+18,b+22);
      g.fillStyle='#fffdf2';g.fillRect(-a*.5-8,-b*.5-8,a+16,b+21);
      g.lineWidth=1.7;g.strokeStyle='#a5936b';g.setLineDash([5,5]);g.strokeRect(-a*.5,-b*.5,a,b);g.setLineDash([]);
      text(g,'0'+(i+1),0,1,'italic bold 24px Georgia','#a393796e');
      g.restore();
      const noteX=x<width*.5?width*.733:width*.267;
      g.save();g.translate(noteX,y);g.rotate(i%3===2?.054:-.053);
      text(g,'FIG.  0'+(i+1),0,-39,'bold 16px Consolas','#a43b22');
      const label=ctx.landings[i].topic||labels[i];
      g.font='italic 23px "Segoe Print","Microsoft JhengHei UI",Georgia';g.fillStyle='#244b41';
      g.textAlign='center';g.textBaseline='middle';g.fillText(Array.from(label).slice(0,9).join(''),0,-7,139);
      // Six pen studies, each drawn in the local coordinates of its caption.
      g.lineWidth=1.46;g.strokeStyle='#365e54';
      const curve=(count,fn)=>{
        g.beginPath();
        for(let n=0;n<=count;n++){const [x,y]=fn(n/count);g.lineTo(x,39+y)}
        g.stroke();
      };
      if(i===0){
        for(let n=0;n<6;n++)curve(82,u=>[124*u-62,5*n-11+10*sin(u*7+n*.16)+3*cos(u*18+n*.48)]);
      }else if(i===1){
        for(let n=0;n<4;n++)curve(64,u=>[123*u-61,(19-n*2.8)*sin(u*9.42+n*.34)*sin(u*pi)]);
        g.strokeStyle='#9b533a';line(g,-62,39,62,39);
      }else if(i===2){
        for(let n=0;n<2;n++)curve(75,u=>[119*u-59,3+n*5+7*sin(u*12+.25*n)-12*Math.exp(-110*(u-.42)**2)]);
        g.strokeStyle='#a64826';g.lineWidth=2;line(g,-48,59,57,59);line(g,-48,59,-48,18);
      }else if(i===3){
        for(let n=0;n<7;n++)curve(55,u=>[40*cos(u*tau)+n*2-7,18*sin(u*tau+n*.157)]);
      }else if(i===4){
        for(let n=0;n<4;n++)curve(72,u=>[(49-n*10)*cos(tau*u),sin(tau*u)*(.42+n*.05)*(44-n*10)+5*sin(tau*3*u+n*.31)]);
      }else{
        for(let n=0;n<16;n++)line(g,-51+n*6.8,39-14*sin(n*.82),-46+n*6.8,39+14*sin(n*.75));
        g.strokeStyle='#ac4b31';curve(64,u=>[125*u-63,15*sin(u*12)]);
      }
      g.restore();
    }
    if(printing){g.restore();return}
    if(images.length<3){
      g.save();g.translate(width*.51,height*.16);g.rotate(-.042);
      text(g,side===1?'Measurement ledger':'Sample collection',0,21,'italic 24px "Segoe Print",Georgia','#85563d');
      g.strokeStyle='#b24e36';g.lineWidth=2;line(g,-99,39,104,36);
      g.restore();
      g.save();g.translate(width*.485,height*.756);g.rotate(.041);
      for(let n=0;n<5;n++){
        g.beginPath();g.strokeStyle=n===1?'#ad5436':'#34594188';g.lineWidth=1.44;
        for(let j=0;j<=100;j++)g.lineTo(j*3-150,14*sin(j*.18+.5*n)+5*n+10*sin(j*.073+side*.7));
        g.stroke();
      }
      g.restore();
    }
    g.save();g.translate(width*(side<0?.215:.79),height-63);g.rotate(-.13);
    g.strokeStyle='#9f351abb';g.lineWidth=2.35;
    for(const rad of [31,36]){g.beginPath();g.arc(0,0,rad,0,tau);g.stroke()}
    text(g,'EA',0,0,'italic bold 24px Georgia','#9f351a');g.restore();
    text(g,side<0?'VIII   /   '+ctx.total:'VIII   /   '+images.length+'   PL.',width*.5,height-43,'15px Consolas','#476558');
    g.restore();
  }
  // Deposit the live images on the actual bending leaf. A second sampler
  // lets each photograph detach independently, with no floating proxy plane,
  // no z-fighting and no per-frame canvas uploads. Row zero is at the top.
  function pageStock(side){
    const base=graphic(540,736,(g,w,h)=>catalogue(g,w,h,side));
    const ink=graphic(540,736,(g,w,h)=>catalogue(g,w,h,side,true));
    const weights=new T.Vector3(1,1,1),total=Math.ceil((images.length-(side>0?1:0))/2);
    const mat=paint(0xffffff,{map:base,side:side<0?T.BackSide:T.FrontSide,roughness:.94,metalness:0});
    mat.onBeforeCompile=shader=>{
      shader.uniforms.mounted={value:ink};
      shader.uniforms.adhered={value:weights};
      shader.fragmentShader='uniform sampler2D mounted;\nuniform vec3 adhered;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        vec4 cardInk=texture2D(mounted,vMapUv);
        float keep=${total<=1?'adhered.x':total===2?'vMapUv.y>.5?adhered.x:adhered.y':'vMapUv.y>.633?adhered.x:vMapUv.y>.348?adhered.y:adhered.z'};
        diffuseColor.rgb=mix(diffuseColor.rgb,cardInk.rgb,keep*cardInk.a);
      `);
    };
    mat.customProgramCacheKey=()=>'index-'+side+'-'+total;
    return {mat,weights};
  }
  const spread=[pageStock(-1),pageStock(1)];
  const registerMat=spread[0].mat;
  function makeLeaf(n){
    const map=graphic(540,720,(g,width,height)=>{
      g.fillStyle=n%2?'#fcf1d6':'#fff8e1';g.fillRect(0,0,width,height);
      g.strokeStyle='#bfb7a1';g.lineWidth=1;rectangle(g,25,25,width-50,height-50,2);
      text(g,'EA   /   FIELD   NOTES',50,58,'bold 16px Consolas','#55685d','left');
      text(g,'0'+(n+1),488,58,'bold 16px Consolas','#ab472f','right');
      g.strokeStyle='#a8b4a7';line(g,47,86,493,86);
      for(let y=123;y<678;y+=28){g.strokeStyle='#a7b3af99';line(g,49,y,490,y)}
      g.strokeStyle='#cc8164';line(g,73,86,73,661);
      if(n===0){
        g.strokeStyle='#ac3c24';g.lineWidth=2;
        g.translate(278,324);g.rotate(-.11);
        g.beginPath();g.arc(0,0,98,0,tau);g.stroke();g.beginPath();g.arc(0,0,88,0,tau);g.stroke();
        text(g,'EA',-2,3,'italic bold 98px Georgia','#ad4128');
      }else if(images.length){
        // The small print on the paper is the same live snapshot as the moving card.
        const img=images[(n-1)%images.length];
        const sc=Math.min(348/img.width,333/img.height);
        g.save();g.translate(287,297);g.rotate(n%2?-.067:.074);
        g.shadowColor='#462a1933';g.shadowBlur=12;g.shadowOffsetY=5;
        g.fillStyle='#fffdf0';g.fillRect(-img.width*sc/2-10,-img.height*sc/2-11,img.width*sc+20,img.height*sc+34);
        g.shadowColor='transparent';g.drawImage(img,-img.width*sc/2,-img.height*sc/2,img.width*sc,img.height*sc);
        g.restore();
      }
      grain(g,width,height,8);
    });
    const count=quality==='low'?24:52,rows=quality==='low'?5:13;
    const width=W-.112,height=H-.112;
    const geo=new T.PlaneGeometry(width,height,count,rows);
    const mat=paint(0xffffff,{map,side:T.FrontSide,roughness:.92,metalness:0});
    const leaf=mesh(book,geo,mat,-W/2+.047,0,.126-.004*n);
    const reverse=mesh(leaf,geo,n===4?registerMat:reverseMat);reverse.castShadow=false;
    const pos=geo.attributes.position;
    const stiffness=[.69,.92,.78,.86,.97][n];
    let last=-1,oldCurl=0;
    return (value,curl=0)=>{
      if(value===last&&curl===oldCurl)return;
      last=value;oldCurl=curl;
      // Integrate a constant-length strip along each horizontal ruling.
      // The lower corner takes the load first. All leaves share the same
      // twist field so the binding stays closed and the leaves remain ordered.
      const pulse=sin(pi*value),ds=width/count;
      for(let row=0;row<=rows;row++){
        let x=0,z=0;
        const f=row/rows,y=height*(.5-f);
        const twisted=value+curl*pulse*(f*f-.259)*.124;
        const bend=sin(pi*twisted);
        for(let j=0;j<=count;j++){
          const u=j/count;
          if(j>0){
            const a=(j-.5)/count;
            const shape=.782-1.481*a+.087*y-.135*sin(a*pi*1.25);
            const drag=curl*(.441*f*f*a*a-.069*(1-f));
            const angle=pi*twisted+bend*(stiffness*shape+drag);
            x+=cos(angle)*ds;
            z+=sin(angle)*ds;
          }
          const ripple=bend*sin(u*pi)*(.018*(y/height)**2+.008*curl*sin(3.2*f+2.5*u));
          pos.setXYZ(row*(count+1)+j,x,y,z+ripple);
        }
      }
      leaf.position.z=.126-.004*n+.008*n*value;
      pos.needsUpdate=true;geo.computeVertexNormals();geo.computeBoundingSphere();
    };
  }
  const pages=Array.from({length:5},(_,i)=>makeLeaf(i));
  flat(book,leafW,leafH,spread[1].mat,-.015,0,.103);
  const sewing=group(book,leftEdge,0,.16);
  const stitch=paint(0x996025,{roughness:.82,metalness:.02});
  for(let j=0;j<11;j++){
    const y=1.014-.202*j;
    disc(sewing,.017,.008,linen,-.033,y,.006,10);
    disc(sewing,.017,.008,linen,.033,y-.047,.006,10);
    cord(sewing,[[-.033,y,.008],[0,y-.018,.034],[.033,y-.047,.008]],.007,stitch,false,5);
  }
  const loop=paint(0x663e2a,{roughness:.43});
  // Brass pen loop and the leather keeper on the back board.
  const pen=group(book,W*.5+.023,-.59,-.093);
  box(pen,.108,.544,.126,loop,0,0,0,.032,.012);
  for(const y of [-.176,.176])box(pen,.12,.033,.132,gold,0,y,.001,.009,.004);
  const pencil=group(pen,.076,0,0);
  const wood=paint(0xe7c696,{roughness:.75,metalness:.01});
  mesh(pencil,new T.CylinderGeometry(.044,.044,1.255,8),linen,0,.057,0);
  mesh(pencil,new T.CylinderGeometry(.046,.01,.146,8),wood,0,-.639,0);
  mesh(pencil,new T.CylinderGeometry(.013,.004,.045,8),paint(0x292725),0,-.727,0);
  for(const y of [.571,.637])mesh(pencil,new T.CylinderGeometry(.048,.048,.039,18),gold,0,y,0);
  mesh(pencil,new T.CylinderGeometry(.043,.043,.069,18),crimson,0,.687,0);
  function update(s,angle){
    const {t,clock,lookX,lookY,gather:g}=s;
    foilMat.emissiveIntensity=.72+.28*Math.cos(s.yaw*3.21+lookX*1.2+clock*.58);
    const open=g?ramp(.039,.326,t):ramp(.06,.322,t);
    const opened=ramp(.046,.335,t);
    const bookScale=mix(.959,Math.min(.932,(w-31)/(unit*4.24)),opened);
    root.scale.multiplyScalar(bookScale);
    root.rotation.set(.316+s.pitch*angle-.226*opened+.021*cos(clock*.63)*angle,
      -.371+.083*sin(clock*.66)*angle+s.yaw*angle+.36*opened,-.104+.098*opened+.015*sin(clock*.82)*angle);
    book.position.x=.917*opened;
    root.position.y+=unit*.039;
    root.position.z=-unit*(.49*sin(open*pi)+.047);
    hinge.rotation.y=-3.116*open;
    hinge.position.z=.143-.19*ramp(.21,.96,open);
    const snap=ramp(g?.006:.014,g?.089:.119,t);
    strap.position.x=W-.253+.308*snap;
    strap.position.z=.036+.131*sin(pi*snap);
    strap.scale.x=1-ramp(.36,1,snap);strap.visible=snap<.999;
    strap.rotation.z=-.102*sin(pi*snap)+lookX*.008;
    ribbon.rotation.z=.08+.046*sin(clock*1.3)+.132*lookX*angle+.234*sin(open*pi);
    ribbon.rotation.x=sin(clock*1.71)*.057+.175*lookY*angle;
    pencil.position.y=.011+.112*sin(open*pi)+.021*angle*lookY;
    const gtip=s.grasp&&!s.grasp.leaf?s.grasp:null;
    const load=gtip?.force||0;
    const twist=load*(.82-.435*(gtip?.dragY||0));
    pencil.rotation.z=.083*load*sin(pi*open);
    ribbon.rotation.x+=.191*twist;
    const mark=slots[s.marked],onSpread=ramp(.414,.458,t)*(1-ramp(.489,.553,t));
    clip.visible=!!mark;
    if(mark){
      clip.position.x=mix(-.654+.17*s.marked,mark.x,opened);
      clip.position.z=mix(.071,mark.side===-1?.159:.114,opened);
      clip.rotation.z=.041*mark.side+.068*load;
      clip.scale.setScalar(1-ramp(.437,.699,t));
    }
    stitchFlag.visible=!!mark&&onSpread>.001;
    if(stitchFlag.visible){
      const edge=leftEdge+mark.side*1.698;
      stitchFlag.position.set(edge,mark.y+.187,mark.side<0?.174:.128);
      stitchFlag.rotation.z=.115*mark.side;
      stitchFlag.scale.y=onSpread*(.673+.327*(s.hand[s.marked]||0));
      stitchFlag.scale.x=onSpread;
    }
    for(const [i,{tab,index}] of tabs.entries()){
      const touch=Math.max(0,1-Math.abs(lookY-(.51-i*.29))*4)*Math.max(0,lookX);
      tab.position.x=W/2-.061+.056*touch*angle+.093*(s.hand[index]||0)+.062*sin(pi*ramp(.042+i*.019,.31+i*.025,t))+.04*opened;
      tab.rotation.z=-load*.044*sin(pi*open+i*.61);
    }
    for(let i=0;i<pages.length;i++){
      const begin=g?.076+i*.048:.107+.033*i;
      const end=g?.284+i*.032:.319+i*.034;
      pages[i](ramp(begin,end,t),twist);
    }
    sewing.visible=t>.314;
    sewing.scale.x=ramp(.314,.468,t);
    for(let i=0;i<slots.length;i++){
      const n=[0,.28,.54,.16,.73,1][i];
      const start=g?.432+.097*(1-n):.476+.096*n;
      const end=g?.801+.097*(1-n):.787+.119*n;
      const handoff=(t-start)/(end-start);
      spread[i%2].weights.setComponent(Math.floor(i/2),1-Math.max(ramp(.029,.077,handoff),ramp(.022,.142,s.hand[i]*ramp(.441,.459,t))));
    }
  }
  return {update,trim:0xf8dfb1,thickness,
    source(i){
      const p=slots[i];
      return [book.position.x+p.x,p.y,p.side<0?.154:.111,p.w,p.h,p.roll];
    }
  };
};
