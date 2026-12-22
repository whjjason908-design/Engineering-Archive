/* Familiar archive objects, one self-contained motion per existing EA style.
   Every model can hand its faces to the same measured card positions. */
'use strict';
window.createObject=function createObject(c){
  const {T,style,day,unit,pi,tau,sin,cos,rng,clamp,mix,ramp,root,group,mesh,flat,paint,basic,graphic,texture,
    box,ring,cord,disc,shape,glow,text,images,ambient,sun,rim,quality}=c;
  const mono='Consolas,"Cascadia Mono",monospace';
  const ink=paint(0x171922,{metalness:.24,roughness:.42});
  const steel=paint(0xbcc6c8,{metalness:.42,roughness:.26});
  const cream=paint(0xfff4d8);
  const white=basic({color:0xfff9e6});
  const orange=paint(0xf3641e,{roughness:.6});
  function sign(a,width,height,x,y,z,draw,pixels=768){
    const map=graphic(pixels,Math.round(pixels*height/width),draw);
    const m=basic({map,transparent:true,depthWrite:false,side:T.DoubleSide});
    return flat(a,width,height,m,x,y,z);
  }
  function rod(a,p,q,r,mat){
    const start=new T.Vector3(...p),end=new T.Vector3(...q),mid=start.clone().lerp(end,.5);
    const item=mesh(a,new T.CylinderGeometry(r,r,start.distanceTo(end),12),mat,mid.x,mid.y,mid.z);
    item.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),end.clone().sub(start).normalize());return item;
  }
  const ball=(a,x,y,z,r,mat)=>mesh(a,new T.SphereGeometry(r,24,16),mat,x,y,z);
  function radial(a,items,center=0){
    return Array.from({length:items},(_,i)=>{const k=group(a);k.rotation.z=center+i*tau/items;return k});
  }
  function star(a,x,y,z,n,outer,inner,mat,deep=.024,phase=pi/2){
    return shape(a,Array.from({length:n*2},(_,j)=>{
      const angle=phase+j*pi/n;return [cos(angle)*(j%2?inner:outer),sin(angle)*(j%2?inner:outer)];
    }),deep,mat,x,y,z,.003);
  }
  const logo=(g,w,h,fg,word='EA')=>{
    g.save();g.translate(w/2,h/2);g.transform(1,0,-.19,1,0,0);
    text(g,word,0,h*.05,'900 '+Math.floor(h*.87)+'px "Arial Black",Arial',fg);g.restore();
  };
  function folder(){
    const archive=group(root,0,-.05);
    const stock=paint(0xf3ae53,{roughness:.9});
    c.finish(stock,'fibre');c.finish(orange,'fibre');
    const n=images.length,bulk=clamp(Math.log10(c.total+1)/5);
    const depth=.118+.221*bulk;
    shape(archive,[[-1.24,-.883],[1.24,-.883],[1.24,.81],[-.15,.81],[-.35,1.01],[-1.18,1.01],[-1.24,.95]],.072,stock,0,0,-depth,.03);
    sign(archive,.78,.154,-.775,.915,-depth+.071,(g,w,h)=>text(g,'E A    /    0 8',w/2,h/2,'bold 70px '+mono,'#502e12'));
    const flap=group(archive,0,-.893,depth);
    shape(flap,[[-1.25,0],[1.25,0],[1.25,1.54],[1.19,1.61],[.32,1.61],[.1,1.39],[-1.25,1.39]],.073,orange,0,0,.012,.026);
    const front=group(flap,0,.684,.08);
    box(front,1.99,.93,.025,paint(0xfff5e2),0,0,0,.019);
    sign(front,1.85,.78,0,0,.017,(g,w,h)=>{
      g.fillStyle='#e85a20';g.fillRect(0,0,148,145);
      text(g,'EA',70,75,'italic 900 77px Arial','#fff');
      text(g,'ENGINEERING',184,43,'bold 59px Arial','#111515','left');
      text(g,'ARCHIVE',184,113,'bold 59px Arial','#111515','left');
      g.fillStyle='#232a2b';g.fillRect(0,184,w,5);
      text(g,'EA / '+c.total,0,262,'bold 44px '+mono,'#222626','left');
      for(let i=0;i<49;i++)g.fillRect(425+7*i,228,rng()*4+1,58);
    });
    box(archive,2.5,.086,depth*2+.08,orange,0,-.902,0,.027);
    // Scored fold, reinforcement stitches, and a brass index eyelet.
    const spine=paint(0xc14111,{roughness:.76,metalness:.03});
    for(let i=0;i<3;i++)box(flap,2.438,.011,.006,spine,0,.045+.027*i,.054);
    const eyelet=paint(0xce8734,{roughness:.32,metalness:.51});
    ring(flap,.045,.009,eyelet,1.055,1.439,.065);
    disc(flap,.032,.009,ink,1.055,1.439,.061);
    // Pleated kraft: the inner and outer creases share a moving lip, with
    // the valley of each fold inset. Reuse one buffer on either side.
    const gusset=[-1,1].map(side=>{
      const strip=c.hold(new T.BufferGeometry());
      const spans=8,p=new T.BufferAttribute(new Float32Array(spans*18),3).setUsage(T.DynamicDrawUsage);
      strip.setAttribute('position',p);
      const mat=paint(0xeb822b,{roughness:.87,side:T.DoubleSide,flatShading:true});
      const panel=mesh(archive,strip,mat);panel.frustumCulled=false;
      return angle=>{
        const high=1.04-.846*ramp(.26,.91,angle);
        const topY=high*cos(angle),topZ=high*sin(angle);
        for(let i=0;i<spans;i++){
          let j=i*6;
          for(const k of [0,2,1,2,3,1]){
            const ix=i+k%2,v=ix/spans,tall=k>=2;
            p.setXYZ(j++,side*(1.192-.077*(ix%2)),tall?-.877+mix(high,topY,v):-.877,
              mix(-depth+.035,depth-.034+(tall?topZ:0),v));
          }
        }
        p.needsUpdate=true;strip.computeVertexNormals();
      };
    });
    const colors=[0xfdcc75,0xec7450,0x74b4a9,0xaebbd9,0xefa484,0x97babe].map(x=>paint(x));
    const blank=paint(0xfff3d9,{roughness:.96});
    const parts=images.map((image,i)=>{
      const sheet=group(archive),sleeve=group(sheet),joint=group(sheet,0,0,.018);
      const divider=box(sleeve,1,1,.024,blank,0,0,0,.015,.004);
      const tab=group(sleeve);
      box(tab,.439,.148,.023,colors[i],0,0,0,.024);
      const id=c.landings[i].topic||c.landings[i].title;
      sign(tab,.397,.1,0,.009,.015,(g,w,h)=>{
        g.fillStyle='#271909';g.font='bold 44px "Microsoft JhengHei UI",Arial';g.textAlign='center';g.textBaseline='middle';
        g.fillText(Array.from(id).slice(0,4).join(''),w*.5,h*.487,w-6);
      },244);
      c.places.tag(tab,i,0,.024,.02,.137);
      return {sheet,joint,sleeve,divider,tab};
    });
    return {trim:0xffe9c6,mount:i=>parts[i].joint,pull:i=>parts[i].sheet,
      update(s,angle){
        const {t,gather:g}=s,open=ramp(g?.041:.017,g?.267:.237,t);
        root.rotation.set(.091+s.pitch*angle,-.312*angle+s.yaw*angle+.046*sin(s.clock)*angle,-.04*angle);
        flap.rotation.x=.163+(g?1.164:1.059)*open+.042*sin(s.clock*.88)*angle
          +Math.max(0,-s.lookY)*.196*angle+.115*sin(pi*ramp(.16,.322,t));
        for(const move of gusset)move(flap.rotation.x);
        const flat=c.w>c.h*1.21;
        for(const [i,{sheet,joint,sleeve,divider,tab}] of parts.entries()){
          const a=(i-(n-1)*.5)/Math.max(.5,(n-1)*.5),rank=i/Math.max(1,n-1);
          const delay=(g?1-rank:rank)*.098;
          const v=ramp(.069+delay,.227+delay,t),reach=s.hand[i]*(1-ramp(.335,.511,t));
          const touch=Math.max(0,1-Math.abs(s.lookX*4-2.2*a))*angle;
          const cx=mix(.013*a,a*Math.min(n===2?.615:(n-1)*.405,flat?1.57:1.03),ramp(.26,.99,v));
          const cy=mix(.05+.067*rank+.028*touch,.48-a*a*.318,v)+.194*sin(pi*v);
          const cz=mix((depth-.075)*-a,.38-.084*a,v);
          const W=mix(1.656,flat?.807:n<4?.861:.666,v),H=mix(1.493,.842,v);
          sheet.position.set(cx,cy+.205*reach,cz+.388*reach);
          sheet.rotation.z=-a*(.013+.243*v)+angle*.009*sin(s.clock*1.144+i);
          sheet.rotation.y=-a*.056*v;
          joint.scale.set(W,H,1);
          // The paper leaves its coloured separator behind. Empty separators
          // drop out of the way one by one and rise first on the return.
          const begin=g?.342+(1-rank)*.143:.34+rank*.138;
          const slip=ramp(begin+.024,begin+.186,t);
          const dx=-cx*.741,dy=-.53-cy-.026*i,rz=sheet.rotation.z;
          sleeve.position.set((dx*cos(rz)+dy*sin(rz))*slip,(dy*cos(rz)-dx*sin(rz))*slip,(-.291-.021*rank)*slip);
          sleeve.rotation.z=-rz*slip;
          sleeve.scale.y=1-.761*slip;
          divider.scale.set(mix(2.208,W+.058,v),H+.062,1);
          tab.position.set(mix(a*.867,-.074,v),H*.5+.072+touch*.048,.009);
          tab.scale.x=mix(n<=4?1:.79,1,v);
        }
      }
    };
  }
  function slash(){
    const deck=group(root);deck.rotation.z=.02;
    const dark=paint(0x222831,{metalness:.49,roughness:.31});
    const heat=basic({color:0xff6915}),lacquer=paint(0xf55813,{metalness:.32,roughness:.27});
    c.finish(dark,'steel');c.finish(lacquer,'steel');
    const border=paint(0xe9e4d6);
    const plates=Array.from({length:7},(_,i)=>{
      const slat=group(deck,(i-3)*.34,0,i*.029);
      const half=i===0||i===6?.54:i===1||i===5?.88:1.04;
      const a=.39*half;
      const points=[[-.15-a,-half],[.15-a,-half],[.15+a,half],[-.15+a,half]];
      shape(slat,points,.193,i===1||i===5?lacquer:i===0||i===6?border:dark,0,0,0,.011);
      shape(slat,points,.026,heat,0,-.016,-.143,.004);
      if(i%2){
        for(let j=0;j<6;j++)box(slat,.155,.017,.016,ink,.208-j*.024,.55-j*.057,.11).rotation.z=.2;
      }
      return slat;
    });
    const face=group(deck,0,0,.285);
    shape(face,[[-1.11,-.494],[.78,-.494],[1.11,.494],[-.78,.494]],.135,ink,0,0,0,.021);
    sign(face,1.72,.872,0,.027,.096,(g,w,h)=>logo(g,w,h,'#f7f5eb'));
    const notches=group(deck,0,-.604,.26);
    for(let i=0;i<14;i++)box(notches,.052,.076,.027,i<5?heat:border,-.724+i*.086,0,0).rotation.z=-.38;
    const stripe=group(deck,0,.601,.441);
    box(stripe,1.765,.151,.026,ink,0,.001,-.008,.009);
    sign(stripe,1.65,.12,0,0,.01,(g,w,h)=>text(g,'S L A S H    /    0 8',w/2,h/2,'bold 49px '+mono,'#fff1dc'));
    const flash=glow(deck,0xff6915,3.92,1.24,0,0,-.33,.75);
    plates.forEach((slat,i)=>{
      const cut=group(slat,.016,0,.112);
      const max=i===0||i===6?.421:i===1||i===5?.65:.845;
      const inlay=sign(cut,.148,.53,-max*.279,-max*.719,.006,(g,w,h)=>{
        g.fillStyle=i===1||i===5?'#120d0c':'#ff7b32';
        for(let j=0;j<18;j++)g.fillRect(w*.4,12+j*h/19,j%4===0?.56*w:.27*w,3.2);
        text(g,'0'+(i+1),.25*w,.87*h,'bold 27px '+mono,g.fillStyle);
      },100);
      inlay.rotation.z=-.362;
    });
    // A contact strip is bolted to each flank. Its two diagonal halves
    // share a single UV map all the way until the film clears the rail.
    const order=[0,1,2,4,5,6],n=images.length;
    const windows=images.map((image,i)=>{
      const index=order[Math.round((i+.5)*order.length/n-.5)];
      const slat=plates[index],side=index%2?-1:1;
      const seat=group(slat,0,0,.137);
      const wing=group(slat,0,0,.129);
      const caps=[-1,1].map(f=>{
        const cap=group(wing);
        box(cap,.29,.11,.036,f===1?lacquer:dark,0,0,0,.014);
        box(cap,.194,.012,.008,f===1?border:heat,0,.017*f,.023);
        return {cap,f};
      });
      const half=index===0||index===6?.54:index===1||index===5?.88:1.04;
      c.places.tag(slat,i,(half-.125)*.39,half-.125,.134,.129);
      return {index,slat,side,seat,caps,half};
    });
    return {trim:0xff7323,dust:[0xee6622],mount:i=>windows[i].seat,pull:i=>windows[i].slat,
      update(s,angle){
        const {t,gather:g}=s;
        const burst=ramp(.022,.244,t);
        root.rotation.set(.14+angle*s.pitch-.086*burst,angle*(s.yaw-.33)+.066*sin(s.clock)*angle,.086*angle);
        const focusRail=windows.reduce((sum,x,i)=>sum+x.index*s.hand[i],0)/Math.max(.001,s.lift);
        for(const [i,slat] of plates.entries()){
          const step=ramp(.038+i*.012,.207+i*.012,t),sign=i%2?-1:1;
          const key=g?6-i:i,retire=ramp(.436+key*.012,.606+key*.016,t);
          const track=(1-ramp(.014*(6-i),.84,s.entry))*-2.91;
          const hover=Math.max(0,1-Math.abs(3+s.lookX*3-i));
          const big=c.w>c.h*1.17;
          const cross=(i-3)*(.34+step*(big?.257:.07))-Math.sign(i-3)*step*(big?.29:.16);
          slat.position.y=sin(i*.95+s.clock*1.58)*.044*(1-step)+
            (step*(g?.294:.205)+track+retire*4.26)*sign-.142*s.lookY*hover*angle;
          const gap=clamp(i-focusRail,-1,1)*s.lift*(big?.312:.211);
          slat.position.x=cross+slat.position.y*.39+gap;
          slat.position.z=i*.023+hover*.039*angle;
          slat.rotation.y=(.031+step*.203)*sign;
          if(i===3){
            slat.position.y+=ramp(.071,.301,t)*4.66;
            slat.position.x=slat.position.y*.39;
          }
        }
        for(const [i,{seat,caps,half,index,slat,side}] of windows.entries()){
          const v=ramp(.056+index*.01,.217+index*.01,t);
          const hand=s.hand[i]*(1-ramp(.303,.461,t));
          const length=mix(2*half-.244,1.577-.334*hand,v);
          const span=mix(.249,(c.w>c.h*1.17?.539:.376)+.594*hand,v);
          seat.position.z=.137+.188*v+.455*hand;
          seat.position.y=-hand*.177*side;
          seat.position.x=seat.position.y*.39;
          seat.rotation.y=-slat.rotation.y*hand;
          seat.scale.set(span,length,1);
          for(const {cap,f} of caps){
            const end=(length*.5+.055)*f+seat.position.y;
            cap.position.set(end*.39,end,seat.position.z-.136);
            cap.scale.x=span/.276;
          }
        }
        const lock=ramp(.43,.953,s.entry)*(1-ramp(.043,.197,t));
        face.visible=stripe.visible=notches.visible=lock>.009;
        face.position.z=.374+burst*.174;face.scale.z=face.scale.x=Math.max(.001,lock);
        face.position.x=(1-lock)*(t>.035?-1:1)*1.22;
        stripe.position.x=burst*.81;notches.position.x=-burst*.81;
        stripe.scale.y=notches.scale.y=lock;
        flash.material.opacity=(.42+burst*.442)*(1-ramp(.217,.551,t));
      }
    };
  }
  function comic(){
    // The six outside panels are the six live carriers, even at t=0. There
    // is no ornamental deck behind them. Each hinge is on the inside edge
    // of its own panel so closing the comic never empties the centre logo.
    const scarlet=c.finish(basic({color:0xf20b32}),'ink');
    const black=basic({color:0x09080e});
    const yellow=basic({color:0xffffff});
    const comic=group(root),burst=group(comic,0,0,-.53);
    // Unsymmetrical printer's crop. The white wedge is also the lead-in
    // for the row of panels that will open along this diagonal.
    const cuts=[[-1.44,-.279],[-.736,-.139],[-1.126,-1.211],[-.419,-.587],[-.211,-1.217],[-.125,-.763],[.686,-1.46],[.352,-.524],[1.472,-.602],[.757,-.179],[1.903,.724],[.618,.406],[1.083,1.363],[.101,.613],[-.235,1.334],[-.357,.646],[-1.147,1.11],[-.726,.294],[-1.249,.154],[-.965,.061]];
    for(const [z,sz,mat,offset] of [[0,1.06,black,0],[.057,1,white,0],[.117,.913,black,.008],[.171,.788,scarlet,-.011]]){
      const wing=shape(burst,cuts,.034,mat,0,0,z,.002);
      wing.scale.set(sz,sz,1);wing.rotation.z=offset;
    }
    const n=images.length,wide=c.w>c.h*1.21,tall=c.h>c.w*1.26&&n<4;
    const order=c.landings.map((d,i)=>({i,x:d.x,y:d.y})).sort((a,b)=>a.x-b.x||b.y-a.y);
    const wings=Array.from({length:n},(_,i)=>{
      const col=order.findIndex(x=>x.i===i),right=col>=Math.ceil(n/2);
      const side=right?1:-1;
      const sideList=order.filter((d,j)=>(j>=Math.ceil(n/2))===right).sort((a,b)=>b.y-a.y);
      const row=sideList.findIndex(d=>d.i===i);
      const spread=sideList.length===1?0:row/(sideList.length-1)*2-1;
      const pivot=group(root),joint=group(pivot);
      const sequence=side===-1?2*row:2*row+1;
      c.places.tag(joint,i,.272*side,.27,0,.147);
      c.places.grip(joint,i,0,0,.02,.46,'tear');
      // In the open spread read left to right, top to bottom, following the
      // actual wall order even on phones with just one or two covers.
      const across=tall&&n<3?1:wide?Math.min(3,n):Math.min(2,n);
      const down=Math.ceil(n/across),r=Math.floor(i/across),a=Math.min(n-r*across,across);
      const x=i-r*across-(a-1)*.5,y=(down-1)*.5-r;
      return {i,joint,pivot,row,spread,side,sequence,x,y,across,down};
    });
    const call=group(comic,0,.04,.425);
    const blackPrint=basic({color:0x07070b}),news=basic({color:0xffffff});
    // Cut the EA heading from two independent pieces of card stock. A pane
    // may turn over or leave. The red register and the white torn margin
    // remain two pieces of that pane's own artwork.
    const heading=group(call);
    const letters=[
      [[-.913,.392],[-.069,.532],[-.118,.27],[-.568,.181],[-.583,.074],[-.232,.131],[-.264,-.089],[-.629,-.15],[-.653,-.286],[-.203,-.223],[-.262,-.47],[-1.036,-.496]],
      [[-.198,-.498],[.181,.403],[.53,.517],[.722,-.317],[.404,-.381],[.371,-.199],[.191,-.232],[.117,-.446]],
      [[.779,.367],[1.146,.52],[.931,-.067],[.742,-.093]],
      [[.764,-.169],[.919,-.147],[.882,-.32],[.746,-.341]]
    ];
    const badges=letters.map((outline,i)=>{
      const f=i===0?-1:1;
      const center=i===0?-.544:i===1?.262:i===2?.88:.72;
      const part=group(heading,center,0,i*.013);
      const form=outline.map(([x,y])=>[x-center,y]);
      const patch=shape(part,form,.069,blackPrint,.015,-.046,-.046,.059);
      shape(part,form,.067,scarlet,.024,-.027,-.025,.026);
      shape(part,form,.061,news,0,0,.04,.001);
      if(i===1)shape(part,[[.016,-.015],[.097,.017],[.079,.188]],.007,blackPrint,0,0,.077,.001);
      return {part,f,center,i};
    });
    // The folded dart hinges along its actual centre crease, not the
    // bounding box. Both wings fold towards the back. The frontmost ink
    // on the plane sits at -.126, behind even the black keyline of EA!
    const cut=group(call,0,0,-.256);
    const dart=group(call,.865,1.019,-.169);
    // The crease and the top bar of E should also read as separate cuts
    // in projection, including at the low point of the idle oscillation.
    dart.scale.set(.934,.96,1);
    const high=group(dart),low=group(dart);
    shape(high,[[-1.648,.264],[.093,0],[-1.028,-.014]],.013,blackPrint,0,0,0,.019);
    shape(high,[[-1.556,.23],[.028,.005],[-1.026,.002]],.011,news,0,0,.024,0);
    shape(high,[[-1.359,.185],[-.227,.026],[-1.062,.062]],.006,scarlet,0,0,.035,0);
    shape(low,[[-1.031,.013],[.091,0],[-1.391,-.249]],.013,blackPrint,0,0,0,.018);
    shape(low,[[-1.027,-.018],[-.041,-.018],[-1.319,-.212]],.01,news,0,0,.024,0);
    shape(low,[[-1.011,-.027],[-.367,-.03],[-1.175,-.119]],.005,blackPrint,0,0,.034,0);
    shape(cut,[[-1.149,.494],[-.818,.568],[-.948,.662],[-.221,.461],[-.073,.643],[.032,.437],
      [.73,.547],[.711,.288],[1.254,.574],[.946,-.043],[1.137,-.016],[.919,-.129],[1.054,-.503],
      [.429,-.342],[.316,-.542],[-.026,-.411],[-.842,-.583],[-.801,-.488],[-1.228,-.591],[-1.079,-.146],[-1.244,-.198]],
      .034,blackPrint,0,0,-.059,.022);
    const ticket=sign(call,1.214,.211,-.293,-.533,.134,(g,w,h)=>{
      g.fillStyle='#080808';g.fillRect(0,0,w,h);
      g.fillStyle='#ee002b';g.fillRect(12,8,w-19,h-17);
      g.fillStyle='#fff';g.textAlign='center';g.textBaseline='middle';g.font='900 60px '+mono;
      g.fillText('EA 08  /  '+c.total+' FILES',w*.5,h*.525,w-54);
    },720);
    ticket.rotation.z=.137;ticket.renderOrder=12;
    const stars=[[-2.037,.754],[2.012,1.011],[2.121,-.473],[-1.916,-.987]].map(([x,y],i)=>{
      const a=group(root,x,y,.384);
      star(a,0,0,0,5,.139,.065,black);
      star(a,0,0,.029,5,.103,.045,i%2?scarlet:yellow);
      return a;
    });
    const cry=group(root);
    const letter=(word,x,y,angle,col,size)=>{
      const inked=sign(cry,size,size*.51,x,y,.728,(g,w,h)=>{
        g.translate(w/2,h/2);g.transform(1,-.066,-.206,1,0,0);
        g.textBaseline='middle';g.textAlign='center';g.lineJoin='round';g.font='900 196px "Arial Black",Arial';
        for(const [stroke,width] of [['#fff4dc',49],['#08050d',32]]){
          g.strokeStyle=stroke;g.lineWidth=width;g.strokeText(word,0,6,639);
        }
        g.fillStyle=col;g.fillText(word,0,6,639);
      });
      inked.rotation.z=angle;inked.renderOrder=12;
      return inked;
    };
    const pow=letter('FLIP!',wide?1.955:1.07,.947,.217,'#ffffff',1.24);
    const zip=letter('ZIP!',wide?-1.941:-1.1,-.843,-.234,'#ffffff',1.056);
    const clap=letter('FILE!',wide?1.75:1.08,.72,-.205,'#ff2645',1.318);
    return {trim:0x0e0b11,dust:[0xf7d528,0xee1033,0xffffff],mount:i=>wings[i].joint,pull:i=>wings[i].pivot,
      edge:i=>wings[i].side,
      update(s,angle){
        const {t,gather:g,entry:e,clock}=s;
        const first=sin(pi*ramp(.016,.176,t));
        const open=ramp(.047,.315,t);
        root.rotation.set(.065+angle*s.pitch-.041*open,angle*(s.yaw-.099+.063*sin(clock*.92)),-.044*angle);
        comic.position.z=-.34*open;
        const fov=clamp((c.w-22)/(unit*4.13),.66,1);
        for(const d of wings){
          const {side:f,sequence:k,spread:v,i,pivot,joint,x,y,down}=d;
          const middle=wide&&d.across===3&&Math.abs(x)<.25;
          const shift=(g?5-k:k)*.011+(middle?(g?.006:.014):0);
          const u=ramp(.063+shift,.213+shift,t);
          const kick=sin(pi*u),intro=1-ramp(.009*k,.64+.051*k,e);
          const length=tall?1.483:down===3?.792:wide?1.034:1.056;
          const height=tall?1.221:down===3?.784:wide?1.02:1.001;
          const h0=(tall?1.291:d.down===1?1.16:.918)-.044*Math.abs(v);
          const w0=h0*1.073;
          const W=mix(w0*fov,length*fov,u),H=mix(h0,height,u);
          const offX=f*(tall?.603:wide?1.502-.164*v*v:1.214-.129*v*v);
          const x0=(offX+v*.129+.033*angle*s.lookX*(d.row+1))*fov;
          const y0=(tall?(n===1?.83:-f*.944):v*(-.831-.022*angle*sin(clock*1.69+i)))+.015*cos(clock*1.21+k);
          const aimX=(x*(length+.118)-y*.193)*fov,aimY=y*(height+.124)+x*.106;
          const rot=mix(.085+f*(tall?.22:-v*.206-.046)+.022*sin(clock*1.4+i),[.124,.031,.105,.101,.162,.068][i],u);
          // Counter-rotate about the bound edge. On return the two wings
          // accordion into the cover in opposite reading order.
          const yaw=f*(g?1.201:-.907)*kick*(d.row%2?-1:1)*(middle?.65:1);
          pivot.position.set(mix(x0,aimX,u)-W*f*.48+f*(.227*kick+intro*.96),
            mix(y0,aimY,u)+v*intro*.69+(g?.092:-.055)*kick*(d.row%2?1:-1),
            mix(.088+.076*d.row, .126+.017*(i%3),u)+kick*((g?.18:.323)+(middle?.419:0)));
          pivot.rotation.set(.097*v*(1-u)+.108*kick,yaw,rot+intro*f*.94);
          joint.position.set(f*.48*W,0,0);
          joint.scale.set(W,H,1);
        }
        const snap=ramp(.047,.214,t),zipOut=ramp(.147,.296,t);
        // A brief hold after the ink hits gives the eye a fixed baseline.
        const pop=.753+.009*sin(clock*3)+.063*first;
        call.scale.setScalar(Math.max(.0001,pop*ramp(.117,.677,e)*(1-ramp(.203,.276,t))*fov));
        // Drop the masthead towards the rear of the pop-up. Both central
        // frames cross in front, so their numbers are trackable throughout.
        call.position.z=.425-.684*ramp(.057,.153,t);
        call.rotation.z=.116+zipOut*(g?-.295:.306)-.052*s.lookX*angle;
        call.position.y=(g?-.415:.354)*zipOut+.023;
        for(const {part,f,center,i} of badges){
          const enter=1-ramp(.168+.073*i,.633+.078*i,e);
          part.position.x=center+f*(.916*enter+snap*.084+zipOut*.719);
          part.position.y=(i%2?1:-1)*(.368*enter+zipOut*.531);
          part.rotation.z=f*(.238*enter-.059*snap+.421*zipOut);
        }
        dart.rotation.z=.154+.039*sin(clock*.82)+snap*.139;
        high.rotation.x=-.224-.119*sin(clock*1.41)-snap*.64;
        low.rotation.x=.183+.091*cos(clock*1.71)+snap*.861;
        dart.position.set(.865+zipOut*.944,1.019+snap*.224+zipOut*.543+.018*sin(clock*1.33),-.169);
        burst.rotation.z=clock*.009+open*.169+(1-e)*.771;
        burst.scale.set(1.132+open*.312,.941+open*.124,1);
        stars.forEach((item,i)=>{
          item.visible=wide||i===1||i===3;
          item.rotation.z=clock*(i%2?-.7:.8)+open*2;
          item.scale.setScalar((1+.21*sin(clock*2.46+i)+Math.max(0,s.lookX*(i%2?1:-1))*.47*angle)*(1-open*.62));
        });
        pow.visible=zip.visible=!g;clap.visible=g;
        pow.scale.setScalar(ramp(.231,.321,t)*(1-ramp(.422,.545,t)));
        zip.scale.setScalar(ramp(.356,.422,t)*(1-ramp(.48,.594,t)));
        clap.scale.setScalar(ramp(.167,.288,t)*(1-ramp(.392,.536,t)));
      }
    };
  }
  function television(){
    const tv=group(root,0,-.093),plastic=paint(0xf9bc18,{metalness:.04,roughness:.47});
    const shell=paint(0x104744,{roughness:.45});
    const teal=paint(0x00b5a6),red=basic({color:0xf44435});
    box(tv,2.53,1.672,1.033,shell,0,0,-.083,.192,.064);
    box(tv,2.55,1.699,.625,plastic,0,0,.18,.165,.065);
    box(tv,2.45,1.588,.04,paint(0xeb9920),0,0,.487,.146);
    box(tv,1.803,1.413,.163,ink,-.233,.01,.512,.24,.045);
    const tube=group(tv,-.233,.01,.605);
    const colours=['#fffad7','#ffda16','#13c9c5','#30d368','#f54195','#ed3534','#4454e5'];
    const bars=graphic(768,584,(g,w,h)=>{
      g.fillStyle='#151c24';g.fillRect(0,0,w,h);
      for(let i=0;i<7;i++){
        g.fillStyle=colours[i];g.fillRect(i*w/7,0,w/7+1,h*.76);
        g.fillStyle=i%2?'#212c3a':colours[6-i];g.fillRect(i*w/7,h*.76,w/7+1,h*.083);
      }
      g.fillStyle='#07151e';g.beginPath();g.roundRect(182,133,404,191,36);g.fill();
      text(g,'EA',388,230,'italic 900 172px Arial','#fffbe0');
      text(g,'CH  08     /     A R C H I V E',w/2,529,'bold 29px '+mono,'#ffdb14');
      for(let y=1;y<h;y+=4){g.fillStyle='#1b1e2e45';g.fillRect(0,y,w,1.35)}
      const sheen=g.createRadialGradient(0,0,5,44,34,554);
      sheen.addColorStop(0,'#ffffff75');sheen.addColorStop(1,'#ffffff00');
      g.fillStyle=sheen;g.fillRect(0,0,w,h);
    });
    // The face of the tube is bowed in both axes, with rounded corners.
    const curve=new T.PlaneGeometry(1.619,1.23,56,44);
    const coords=curve.attributes.position;
    for(let i=0;i<coords.count;i++){
      const x=coords.getX(i)/.81,y=coords.getY(i)/.615;
      coords.setXYZ(i,x*.825*(1-.086*y**6),y*.612*(1-.095*x**6),.127*(1-x*x)*(1-y*y));
    }
    curve.computeVertexNormals();
    const tubeFace=mesh(tube,curve,c.finish(basic({map:bars}),'crt'));
    // One phosphor display. Redraw the station strip only when the tuning
    // tooth actually changes, never on each frame of the CRT distortion.
    const onAir=graphic(670,156,()=>{});
    const banner=flat(tv,1.356,.316,basic({map:onAir,transparent:true,depthWrite:false,depthTest:false}),-.232,.011,.787);
    banner.renderOrder=13;
    let station=-1;
    function program(i){
      if(station===i)return;
      station=i;
      const g=onAir.image.getContext('2d'),d=c.landings[i];
      g.clearRect(0,0,670,156);g.fillStyle='#091322ec';
      g.beginPath();g.roundRect(3,3,664,150,18);g.fill();
      const accent=colours[1+i%6];
      g.fillStyle=accent;g.beginPath();g.roundRect(17,18,125,120,8);g.fill();
      g.textAlign='center';g.textBaseline='middle';g.fillStyle='#0f1721';g.font='900 70px '+mono;
      g.fillText('0'+(1+i),80,84);
      g.font='bold 30px '+mono;g.fillStyle=accent;g.textAlign='left';
      g.fillText('CH    /    '+(d.topic||'EA'),171,46,450);
      g.fillStyle='#fffbea';g.font='bold 42px "Microsoft JhengHei UI", sans-serif';
      g.fillText(d.title,167,103,462);
      for(let y=1;y<156;y+=4){g.fillStyle='#16162c33';g.fillRect(0,y,670,1)}
      onAir.needsUpdate=true;
    }
    const scan=flat(tube,1.445,.023,basic({color:0xffffff,transparent:true,opacity:.24,blending:T.AdditiveBlending,depthWrite:false}),0,0,.132);
    box(tv,.461,1.397,.102,shell,.927,.018,.51,.075);
    const dials=[];
    for(let i=0;i<2;i++){
      const dial=group(tv,.929,.463-i*.416,.593);dials.push(dial);
      disc(dial,.182,.032,ink,0,0,-.024);
      disc(dial,.14,.09,cream,0,0,.032);
      box(dial,.046,.233,.04,ink,0,0,.092,.009).rotation.z=.427;
      for(const knob of radial(dial,14))box(knob,.009,.017,.009,white,0,.164,.002);
    }
    for(let i=0;i<8;i++)box(tv,.296,.024,.034,ink,.924,-.56+i*.039,.569,.012);
    const lamp=disc(tv,.033,.024,red,.818,-.205,.579);
    sign(tv,.24,.1,.999,-.209,.571,(g,w,h)=>text(g,'ON AIR',w/2,h*.51,'bold 54px '+mono,'#ffdd13'),185);
    for(const f of [-1,1]){
      box(tv,.343,.148,.73,ink,.81*f,-.874,-.019,.045);
      for(let j=0;j<6;j++)box(tv,.014,.62,.028,ink,1.266*f,.024,-.47+j*.053);
    }
    const antennas=group(tv,-.174,.84,-.18);
    ball(antennas,0,-.055,0,.145,ink);
    for(const f of [-1,1]){
      const end=[f*.689,f<0?.566:.693,-.155];
      rod(antennas,[0,0,0],end,.014,steel);ball(antennas,...end,.042,teal);
    }
    // Divide the same glass face into independently addressable channels.
    // There is no baked contact-sheet image left after a channel leaves.
    // Four programmes share a 2 x 2 screen. A single panoramic bottom
    // channel would crop the filename when zooming into its cover.
    const n=images.length,cols=n===4?2:Math.min(3,n),rows=Math.ceil(n/cols);
    const columnGain=n===4?.25:1.317,rowGain=n===4?1.1:.536;
    const channels=images.map((image,i)=>{
      const node=group(tube),row=Math.floor(i/cols),col=i%cols;
      return {node,row,col,cell:new T.Vector4()};
    });
    const screenLabel=sign(tv,.29,.088,.934,-.651,.564,(g,w,h)=>{
      g.fillStyle='#182930';g.fillRect(0,0,w,h);
      g.fillStyle='#ffe96a';g.textAlign='center';g.textBaseline='middle';g.font='bold 60px '+mono;
      g.fillText('Σ '+c.total,w*.5,h*.55,w-17);
    },267);
    for(const [i,k] of dials.entries())c.places.grip(k,i?Math.min(n-1,cols):0,0,0,.1,.241,'dial');
    for(const [i,k] of dials.entries())c.places.tag(k,i?Math.min(n-1,cols):0,0,0,.1,.195);
    const pal=['#fe5363','#ffcd27','#10dbc9','#56a0ff','#fc8ecd','#b0e765'];
    // Keep the ribs of the colour bar together behind the case. When tuned,
    // the centre frequency pulls them apart like a test pattern.
    const bands=pal.map((color,i)=>{
      const outer=group(root,0,-.06,-.883);
      const arc=ring(outer,1.174+.059*i,.027,basic({color}),0,0,0,pi*(.93-.05*i));
      const dot=ball(outer,1.174+.059*i,0,0,.037,arc.material);
      return outer;
    });
    const spec=graphic(576,432,(g,w,h)=>{
      const band=g.createLinearGradient(0,0,w*.41,h);
      band.addColorStop(0,'#fff9e997');band.addColorStop(.25,'#fffceb1c');
      band.addColorStop(.258,'#fcfcfc00');band.addColorStop(.87,'#eef9f400');band.addColorStop(1,'#a7d7ee37');
      g.fillStyle=band;g.fillRect(0,0,w,h);
      g.textAlign='left';
    });
    const glass=mesh(tube,curve,basic({map:spec,transparent:true,depthWrite:false,opacity:.65}),0,0,.008);
    const power=flat(tube,1.486,.027,basic({color:0xfff7bd,transparent:true,depthWrite:false,blending:T.AdditiveBlending}),0,0,.145);
    const frequency=group(tv,.92,.27,.605);
    for(let j=0;j<7;j++){
      box(frequency,.014,.022,.01,j===4?red:white,(j-3)*.037,.0,.016);
    }
    glass.renderOrder=11;scan.renderOrder=11;
    return {trim:0xffcf1f,mount:i=>channels[i].node,cell:i=>channels[i].cell,
      update(s,angle){
        const {t,gather:g,entry:e}=s;
        const pulse=ramp(.025,.283,t),tune=sin(pi*ramp(.056,.226,t));
        const on=ramp(.084,.68,e),blank=ramp(.077,.164,t);
        const dial=s.hand.reduce((a,u,i)=>a+(i+1)*u,0);
        const staticBeat=s.lift-Math.max(...s.hand);
        root.rotation.set(.119*(1-pulse)+s.pitch*angle,angle*(s.yaw-.337+.081*sin(s.clock)),-.022*angle);
        root.scale.multiplyScalar(.9+.145*pulse+.055*s.lift);
        root.position.y-=unit*.115;
        const twist=s.grasp&&!s.grasp.leaf?s.grasp:null;
        const tuning=twist?.force||0;
        banner.visible=tuning>.001;
        if(banner.visible){
          program(twist.i);
          const buzz=1-ramp(0,.123,s.clock-twist.impact);
          banner.material.opacity=tuning*(1-.311*buzz);
          banner.position.x=-.232+.039*buzz*sin(s.clock*215);
          banner.position.y=-.064-.04*tuning;
        }
        tube.scale.y=Math.max(.012,on)*(1-(.959-.518*tuning)*tune**3);
        tube.scale.x=(.23+.77*ramp(.024,.346,e))*(1+.01*pulse);
        tube.position.z=.605+.016*pulse;
        const off=ramp(.482,.589,t);
        tubeFace.material.color.setScalar(1-.988*blank);
        tube.scale.y*=1-.978*off;
        glass.material.opacity=(.55+.196*s.lookX*angle-.23*pulse)*(1-off);
        power.material.opacity=clamp(.94*sin(pi*ramp(.084,.74,e))+.982*tune*tune+.71*off);
        scan.position.y=.534-((s.clock*.476+.081*s.lookY+1)%1)*1.091;
        scan.material.opacity=(.188+.116*sin(s.clock*4)+staticBeat*.34)*(1-off);
        antennas.rotation.x=-1.295*pulse+.185*s.lookY*angle;
        antennas.rotation.z=.089*s.lookX*angle;
        dials[0].rotation.z=-.12-2.75*pulse+.628*s.lookX*angle-dial*.773;
        dials[1].rotation.z=1.134+.54*pulse-.345*s.lookY*angle+.151*dial;
        if(twist){
          const knob=dials[twist.home===0?0:1];
          knob.rotation.z=mix(knob.rotation.z,(twist.home===0?-.12:1.134)-twist.turn,tuning);
        }
        lamp.visible=on>.44;
        const widths=[1,1,1],heights=[1,1];
        for(const [i,ch] of channels.entries()){
          widths[ch.col]+=columnGain*s.hand[i];heights[ch.row]+=rowGain*s.hand[i];
        }
        const H=heights[0]+(rows>1?heights[1]:0);
        for(const [i,ch] of channels.entries()){
          const {col,row,node}=ch;
          const count=Math.min(n-row*cols,cols);
          const W=widths[0]+(count>1?widths[1]:0)+(count>2?widths[2]:0);
          const left=(col>0?widths[0]:0)+(col>1?widths[1]:0);
          const x=(2*left+widths[col])/W-1,y=1-(2*(row?heights[0]:0)+heights[row])/H;
          const a=widths[col]*.982/W,b=heights[row]*.981/H;
          node.position.set(.825*x,.612*y,.012);
          node.scale.set(a*1.65,b*1.224,1);
          ch.cell.set(x,y,a,b);
        }
        for(const [i,band] of bands.entries()){
          const gain=sin(pi*ramp(.066,.58,t)),hot=(s.hand[i]||0);
          const power=(.672+.328*ramp(.138,.823,e))*(.783+.21*pulse+.178*gain+.083*hot);
          band.rotation.z=-.427+i*.059+.039*sin(s.clock*.731+i*.075)+pulse*2.421+staticBeat*.4+hot*.104;
          band.scale.setScalar(power);
          band.visible=t<.616;
        }
      }
    };
  }
  function monolith(){
    const stone=paint(0x142422,{roughness:.71,metalness:.37}),edge=paint(0x30483c,{metalness:.32});
    const cold=basic({color:0x5cff99}),blood=basic({color:0xf93454}),veil=paint(0x102a1d,{roughness:.58});
    const core=group(root),cage=group(root);
    const basalt=graphic(256,256,(g,w,h)=>{
      g.fillStyle='#e4eee3';g.fillRect(0,0,w,h);
      for(let j=0;j<5800;j++){
        const v=rng();g.fillStyle='rgba(11,26,21,'+(.13+.28*v)+')';
        g.fillRect(rng()*w,rng()*h,.7+rng()*1.79,.75+rng()**6*5);
      }
      g.strokeStyle='#253d3239';g.lineWidth=1.6;
      for(let j=0;j<32;j++){
        g.beginPath();let x=rng()*w;
        for(let y=0;y<h;y+=21){g.lineTo(x,y);x+=rng()*35-13}g.stroke();
      }
    });
    basalt.wrapS=basalt.wrapT=T.RepeatWrapping;basalt.repeat.set(1.34,1.34);
    stone.map=basalt;veil.map=basalt;stone.bumpMap=basalt;stone.bumpScale=.0037;
    c.finish(veil,'jade');c.finish(edge,'jade');
    const seams=basic({color:0x64ff99,transparent:true,depthWrite:false});
    const pillars=[];
    const upper=[[.021,.433],[.256,.314],[.346,.471],[.529,.369],[.736,.528]];
    const lower=[[.021,-.349],[.173,-.442],[.345,-.331],[.558,-.532],[.736,-.444]];
    const courses=[
      [...upper,[.736,.95],[.422,1.208],[.021,1.332]],
      [...lower,...upper.slice().reverse()],
      [[.021,-1.309],[.436,-1.226],[.736,-.918],...lower.slice().reverse()]
    ];
    for(let row=0;row<3;row++)for(const f of [-1,1]){
      const center=(1-row)*.808;
      const pivot=group(core,.378*f,center,0);
      const piece=group(pivot,-.378*f,-center,0);
      const form=courses[row].map(([x,y])=>[x*f,y]);
      const plate=form.map(([x,y])=>[x*.972+.009*f,center+(y-center)*.977]);
      shape(piece,plate,.464,stone,0,0,0,.008);
      shape(piece,plate,.018,edge,0,0,.248,.004);
      const inset=plate.map(([x,y])=>[x*.949,center+(y-center)*.919]);
      shape(piece,inset,.014,veil,0,0,.264,.005);
      if(row!==2){
        const seam=(row?lower:upper).map(([x,y])=>[x*f,y,.276]);
        for(let j=0;j<seam.length-1;j++)rod(piece,seam[j],seam[j+1],.006,seams);
      }
      for(let j=0;j<3;j++){
        const y=center-.162+j*.151;
        const x=.558*f;
        rod(piece,[x,y-.06,.286],[x,y+.042,.286],.007,j===1?blood:cold);
        rod(piece,[x,y,.286],[x-.057*f,y+.037*(j%2?1:-1),.286],.006,cold);
        box(piece,.029,.01,.008,edge,x+.046*f,y,.286);
      }
      if(row!==1){
        const d=1-row;
        const corners=[[.083,.765],[.083,1.149],[.446,1.022]].map(([x,j])=>[x*f,j*d]);
        shape(piece,corners,.025,edge,0,0,.286,.003);
        rod(piece,[.115*f,.841*d,.31],[.36*f,1.019*d,.31],.009,cold);
      }
      const joint=group(pivot,0,0,-.258);
      joint.scale.set(.636,row===1?.649:.669,1);joint.rotation.y=pi;
      const glyph=glow(pivot,0x2eff78,.757,.888,0,0,.336,.03);
      c.places.tag(piece,pillars.length,.572*f,center,.281,.158);
      pillars.push({piece,pivot,joint,glyph,row,f,center});
    }
    const seal=group(core,0,0,.355);
    for(const [sz,w,mat] of [[.766,.056,ink],[.765,.018,cold],[.594,.015,edge]]){
      const z=mat===cold?.063:0,coords=[[0,sz,z],[sz*.706,0,z],[0,-sz,z],[-sz*.706,0,z],[0,sz,z]];
      for(let i=0;i<4;i++)rod(seal,coords[i],coords[i+1],w,mat);
    }
    const gem=mesh(seal,new T.OctahedronGeometry(.347,0),paint(0x00c86e,{flatShading:true,roughness:.32,metalness:.37,emissive:0x00532e}),0,0,.076);
    gem.scale.y=1.4;
    const sigil=sign(seal,.541,.267,0,0,.421,(g,w,h)=>logo(g,w,h,'#e5ffe2'));
    const inner=glow(core,0x1aff78,1.779,2.971,0,0,.3,.41);
    const outer=glow(core,0x2df462,3.337,3.596,0,0,-.528,day?.22:.49);
    const satellites=[];
    for(let i=0;i<15;i++){
      const size=.046+rng()*.102;
      const shard=mesh(cage,new T.OctahedronGeometry(size),i%4===0?blood:i%2?edge:cold);
      shard.scale.y=2.1;
      satellites.push({shard,angle:tau*i/15,distance:1.108+rng()*.4});
    }
    // Six physical pull cords. Each belongs to one block and terminates
    // in a visible garnet. A rotating decorative ellipse implied edges
    // between unrelated records, especially when seen through the core.
    const laces=images.map((_,i)=>{
      const {pivot,f,row}=pillars[i],tilt=(1-row)*.105;
      const socket=group(pivot,.235*f,tilt,.294);
      const cordage=group(socket);
      const pin=ring(cordage,.048,.012,blood,0,0,.023);
      const pull=group(cordage,.388*f,.039*tilt-.084,.102);
      const knob=box(pull,.098,.098,.048,blood,0,0,0,.006,.004);
      knob.rotation.z=pi*.25;
      const cut=box(pull,.047,.047,.012,white,0,0,.031);cut.rotation.z=pi*.25;
      cord(cordage,[[.045*f,0,.025],[.143*f,-.052,.082],[.262*f,-.094,.098],[.386*f,.039*tilt-.084,.102]],.0087,blood);
      const grip=c.places.grip(pull,i,0,0,.018,.147,'string');
      grip.title=L('向外拉開銘文 ','Pull to open rune ')+String(i+1).padStart(2,'0');
      // The cord itself, from its eyelet to the handle, is also grabbable.
      c.places.grip(cordage,i,.192*f,-.076,.08,.113,'string').title=grip.title;
      return {socket,cordage,pull,f};
    });
    return {trim:0x41ff93,seal,laces,mount:i=>pillars[i].joint,dust:[0x4efb83,0x01b474,0xed426d],
      update(s,angle){
        const {t,clock,gather:g}=s;
        const spread=ramp(.072,.389,t);
        root.rotation.set(.028+s.pitch*angle,angle*(s.yaw-.396+.089*sin(clock*.84)),.019);
        seams.opacity=.19+.107*sin(clock*1.717)+.67*sin(pi*ramp(.026,.361,t));
        pillars.forEach(({pivot,center,glyph,row,f},i)=>{
          const delay=(g?2-row:row)*.029+(f>0?.018:0);
          const crack=ramp(.056+delay,.239+delay,t);
          const flip=ramp((g?.111:.134)+delay,.303+delay,t);
          const drop=ramp(.496+delay,.713+delay,t);
          const close=1-ramp(.046*row,.686+.107*row,s.entry);
          const hand=Math.max(0,s.lookX*f)*Math.max(0,1-Math.abs(1-row-s.lookY*1.56));
          const choose=(s.hand[i]||0)*(1-ramp(.406,.548,t)),nudge=sin(pi*flip);
          const avail=!!images[i];
          const radius=avail?row===1?.867:.667:.522;
          const excite=sin(pi*ramp(.029+delay,.216+delay,t));
          const lift=(1-row)*.131*crack+.069*close+.039*sin(s.clock*.969+i)*flip;
          const link=s.links?.weights[i]||0;
          const pull=s.grasp?.i===i&&!s.grasp.leaf?s.grasp.force:0;
          const z=choose*.427+.154*nudge+.075*hand*angle-.282*drop+.19*link+.067*pull;
          pivot.position.set(f*(.378+crack*(radius-.378)+.423*drop+.138*close+.079*hand*angle+.095*choose),
            center+lift-close*.723,z);
          pivot.position.x+=f*link*.112+pull*.139*s.lookX;
          pivot.position.y+=pull*s.lookY*.133;
          const roll=f*(row-1)*(.105*crack+.036*choose-.082*drop);
          pivot.rotation.set((row-1)*.227*nudge+.045*flip,
            f*((avail?pi*flip:.767*crack)*(g?-1:1)+.061*crack+.162*drop),roll);
          const volume=1+.258*choose+.031*excite+.083*link-.093*clamp(s.lift-link-choose);
          pivot.scale.setScalar(volume*(avail?1:1-.567*flip));
          glyph.material.opacity=clamp(.059*hand+.55*excite+.75*choose+.118*sin(flip*pi)+.753*link+.605*pull);
          glyph.visible=glyph.material.opacity>.004;
        });
        seal.rotation.z=spread*pi+(1-s.entry)*pi*.56;
        seal.scale.setScalar(1-.561*ramp(.101,.344,t)+.032*sin(clock*2.1)*spread);
        seal.position.z=.355+.138*spread;
        gem.rotation.y=clock*.68+spread*pi+s.lookX*.4;
        sigil.material.opacity=1-ramp(.028,.203,t);
        inner.material.opacity=.234+.069*sin(clock*2.42)+.278*spread;
        const fade=1-ramp(.014,.122,t);
        for(const [i,{cordage,pull,f}] of laces.entries()){
          const free=1-(s.grasp?.i===i&&!s.grasp.leaf?s.grasp.force:0);
          cordage.visible=fade*free>.008;
          cordage.scale.setScalar(fade*free);
          cordage.rotation.z=f*(.093*sin(1.57*clock+i)+.14*angle*s.lookY);
          pull.rotation.z=sin(clock*2.16+i)*.159;
          pull.scale.setScalar(1+.1*cos(2.16*clock+i));
        }
        for(const d of satellites){
          const a=d.angle+clock*.128+spread*.37;
          const radius=d.distance*(1+spread*.087);
          d.shard.position.set(cos(a)*radius,sin(a)*radius*(.885-.123*spread),.32*sin(a*3+clock)-.871*spread);
          d.shard.rotation.set(a,clock*.84+a,.6*sin(a));
        }
      }
    };
  }
  function orbit(){
    const helmet=group(root);
    const peach=paint(0xff98c6,{roughness:.3,metalness:.19}),lilac=paint(0x977af2,{roughness:.3,metalness:.23});
    const pink=basic({color:0xff76c5}),blue=basic({color:0x65f6ff}),gold=basic({color:0xffdf61});
    const porcelain=paint(0xfff6ef,{roughness:.21,metalness:.1}),glass=paint(0x211238,{roughness:.16,metalness:.41,emissive:0x160e26});
    c.finish(glass,'visor');
    c.places.tag(helmet,-2,0,.074,.988,.351);
    const head=mesh(helmet,new T.SphereGeometry(.935,60,38),porcelain);
    head.scale.set(1.07,.94,.9);
    const visor=mesh(helmet,new T.SphereGeometry(.849,64,40),glass,0,0,.333);visor.scale.set(1,.79,.771);
    const gasket=ring(helmet,.837,.051,lilac,0,-.006,.526);gasket.scale.y=.791;
    const trim=ring(helmet,.824,.021,blue,0,-.006,.574);trim.scale.y=.79;
    const ears=[],eyes=[];
    for(const f of [-1,1]){
      const ear=group(helmet,.536*f,.558,0);ears.push(ear);
      const outline=[[-.316,-.044],[-.282,.141],[.116,.586],[.196,.596],[.317,-.109]].map(([x,y])=>[x*f,y]);
      shape(ear,outline,.306,porcelain,0,0,-.017,.065);
      shape(ear,outline.map(([x,y])=>[x*.716,y*.739]),.081,peach,0,.02,.168,.032);
      const phones=group(helmet,.926*f,-.034,.008);
      disc(phones,.298,.24,lilac,0,0,0).rotation.set(0,0,pi/2);
      disc(phones,.242,.033,peach,.135*f,0,0).rotation.set(0,0,pi/2);
      ring(phones,.193,.019,blue,.163*f,0,0).rotation.y=pi/2;
      const eye=box(helmet,.109,.254,.069,blue,.301*f,.081,.959,.058,.016);eyes.push(eye);
      eye.rotation.y=.335*f;
      for(let j=0;j<3;j++){
        const blush=box(helmet,.023,.105,.013,pink,(.372+.052*j)*f,-.144,.921-j*.025,.012,.003);
        blush.rotation.z=-.33;blush.rotation.y=.639*f;
      }
      cord(helmet,[[0,-.067,1], [.058*f,-.142,.99],[.132*f,-.135,.98],[.17*f,-.09,.982]],.019,pink);
    }
    // The orbital mobile hangs in its own plane behind the helmet.
    // Spinning the toy cannot swing a wire through its ears or visor.
    const sky=group(c.scene);
    const trajectories=[[-.35,.455,1.587,pink],[.295,-.674,1.756,blue],[.31,.807,1.642,lilac]].map(([tilt,dip,radius,wire],i)=>{
      const orbit=group(sky);orbit.rotation.set(dip,0,tilt,'ZXY');
      const arc=ring(orbit,radius,i===2?.008:.014,wire);
      const starlet=star(orbit,radius,0,0,4,.184,.058,i===1?pink:gold);
      const moon=ball(orbit,-radius,0,0,.064,i===1?blue:gold);
      return {orbit,starlet,tilt,dip};
    });
    const nebula=glow(root,0xec75f6,3.792,3.61,0,0,-1,day?.23:.565);
    for(const [x,y,sz] of [[1.19,.829,.129],[-1.086,.762,.106],[-.831,-.943,.184],[.57,-1.153,.075],[.2,1.28,.111]]){
      star(sky,x,y,.01,4,sz,.29*sz,sz>.12?pink:gold);
    }
    // A pair of independently pivoted magnetic paws. The three warm pads sit
    // in front of the joint casing, so the reach reads clearly even in profile.
    const paws=[-1,1].map(f=>{
      const socket=group(helmet,.553*f,-.436,.299);
      const cuff=group(socket,0,-.146,.174);
      const pad=ball(cuff,0,-.024,0,.224,porcelain);pad.scale.set(1.05,1.16,.839);
      const heart=ball(cuff,0,-.073,.161,.091,peach);heart.scale.set(1.14,.83,.34);
      for(let j=-1;j<=1;j++){
        const toe=ball(cuff,j*.096,.043+.024*(1-Math.abs(j)),.157,.043,peach);toe.scale.z=.48;
      }
      ring(cuff,.185,.018,lilac,0,0,-.097).rotation.x=.15;
      const joint=ball(socket,.032*f,.012,-.046,.144,lilac);
      return {socket,cuff,f};
    });
    const crescent=eyes.map((eye,i)=>{
      const lid=group(helmet,eye.position.x,eye.position.y,.968);
      cord(lid,[[-.097,-.024,0],[-.045,.04,.017],[.012,.049,.018],[.067,.021,.007],[.09,-.027,0]],.021,blue);
      lid.rotation.y=eye.rotation.y;return lid;
    });
    const glints=eyes.map((eye,i)=>ball(helmet,eye.position.x,eye.position.y+.057,1.004,.021,white));
    const starDust=glow(helmet,0x99eaff,.609,.089,-.149,.353,.863,.15);
    // The paw sockets own the cards. Solve the rigid transforms in helmet
    // coordinates, then let go of the print, never of a second proxy.
    const n=images.length;
    const sorted=c.landings.map((d,i)=>({i,x:d.x,y:d.y})).sort((a,b)=>a.x-b.x||b.y-a.y);
    const held=images.map((image,i)=>{
      const side=sorted.findIndex(item=>item.i===i)<Math.ceil(n/2)?-1:1;
      const sortedSide=sorted.filter((v,j)=>side<0?j<Math.ceil(n/2):j>=Math.ceil(n/2)).sort((a,b)=>b.y-a.y);
      const row=sortedSide.findIndex(d=>d.i===i),total=sortedSide.length;
      const f=side<0?0:1,ray=total===1?0:1-2*row/(total-1);
      const paw=paws[f].cuff,joint=group(root),spark=group(root);
      const starlet=star(spark,0,0,0,4,.052,.018,row%2?blue:gold,.009);
      if(row===0)c.places.tag(paw,i,0,-.034,.16,.214);
      return {i,side,row,ray,paw,joint,spark,starlet};
    });
    for(const grip of held)if(grip.row===0){
      c.places.areas[grip.i].pile=held.filter(d=>d.side===grip.side).map(d=>d.i);
    }
    const pin=c.V(),seat=c.V(),delta=c.V(),invTurn=new T.Quaternion();
    const wide=c.w>c.h*1.2;
    // Test the finite card in its OWN axes. An arbitrary pointer tug
    // can leave the authored arc, particularly after a turn of the head.
    // Use each shell's directional support and a smooth conservative cap
    // near its rim. Only advance along the face normal when needed.
    const shell=[],details=[],u0=c.V(),u1=c.V(),front=c.V(),rel=c.V();
    helmet.traverse(mesh=>{
      const g=mesh.geometry;
      if(!mesh.isMesh||!g||g.type==='PlaneGeometry')return;
      if(g.type==='SphereGeometry'&&g.parameters.radius>.03){
        const r=g.parameters.radius;
        shell.push({mesh,r,max:r*Math.max(...mesh.scale.toArray())});
        return;
      }
      // The tips of the ears and headphones extend past the round head.
      // Keep the open and closed lids in one envelope so a blink can't
      // kick a print away. Cache local bounds; no triangle work per frame.
      if(!g.boundingBox)g.computeBoundingBox();
      const half=g.boundingBox.getSize(c.V()).multiplyScalar(.5);
      details.push({mesh,half,center:g.boundingBox.getCenter(c.V())});
    });
    function extent(dir,a,h){
      const {x,y,z}=dir;
      return Math.abs(x*a[0]+y*a[1]+z*a[2])*h.x+
        Math.abs(x*a[4]+y*a[5]+z*a[6])*h.y+
        Math.abs(x*a[8]+y*a[9]+z*a[10])*h.z;
    }
    function clearPrint(d,q){
      if(!root.visible||d.alpha<.002||!d.w||!d.h)return;
      u0.set(1,0,0).applyQuaternion(q);u1.set(0,1,0).applyQuaternion(q);
      front.set(0,0,1).applyQuaternion(q);
      const size=root.scale.x*helmet.scale.x,pad=size*.016,soft=size*.154;
      let push=0;
      for(const {mesh,r,max} of shell){
        const a=mesh.matrixWorld.elements;
        rel.set(a[12]-d.x,a[13]-d.y,a[14]-d.z);
        const radius=size*max+pad,z=rel.dot(front);
        if(z+radius<=push)continue;
        const dx=Math.max(0,absDot(rel,u0)-d.w*.5),dy=Math.max(0,absDot(rel,u1)-d.h*.5);
        const rr=dx*dx+dy*dy;
        if(rr>=(radius+soft)**2)continue;
        const x=front.x,y=front.y,f=front.z;
        const reach=r*Math.hypot(x*a[0]+y*a[1]+f*a[2],x*a[4]+y*a[5]+f*a[6],x*a[8]+y*a[9]+f*a[10])+pad;
        const cap=Math.min(reach,radius-.5*rr/radius);
        const k=rr<=radius*radius?1:1-ramp(radius,radius+soft,Math.sqrt(rr));
        push=Math.max(push,(z+cap)*k);
      }
      for(const {mesh,half,center} of details){
        const mat=mesh.matrixWorld,a=mat.elements;
        rel.copy(center).applyMatrix4(mat);
        rel.x-=d.x;rel.y-=d.y;rel.z-=d.z;
        const reach=rel.dot(front)+extent(front,a,half)+pad;
        if(reach<=push)continue;
        const dx=Math.max(0,absDot(rel,u0)-d.w*.5-extent(u0,a,half)-pad);
        if(dx>=soft)continue;
        const dy=Math.max(0,absDot(rel,u1)-d.h*.5-extent(u1,a,half)-pad);
        if(dy>=soft)continue;
        push=Math.max(push,reach*(1-ramp(0,soft,Math.sqrt(dx*dx+dy*dy))));
      }
      if(push>0){
        d.x+=push*front.x;d.y+=push*front.y;d.z+=push*front.z;
      }
    }
    function absDot(a,b){return Math.abs(a.dot(b))}
    return {trim:0xff9dd4,clearPrint,dust:[0x95f3ff,0xf884ca,0xffdda3],
      mount:i=>held[i].joint,pull:i=>held[i].joint,
      backdrop(){
        sky.visible=root.visible;
        sky.position.copy(root.position);sky.position.z-=unit*2.64;
        const ratio=(c.camera.position.z-sky.position.z)/(c.camera.position.z-root.position.z);
        sky.scale.setScalar(root.scale.x*ratio);
      },
      follow(g){
        const {joint,spark}=held[g.i];
        spark.position.copy(joint.position);spark.position.x+=joint.scale.x*.44;
        spark.position.y+=joint.scale.y*.48;spark.position.z+=.15;spark.updateMatrixWorld(true);
      },
      arm:i=>held[i].paw,side:i=>held[i].side,

      update(s,angle){
        const {t,clock,gather:g,entry:e}=s;
        const pulse=ramp(.015,.32,t),spring=sin(pi*ramp(.029,.324,t));
        root.rotation.set(.055+s.pitch*angle,angle*(s.yaw-.271+.115*sin(clock)),.047*sin(clock*.67));
        // Return a high five on the same side of the visor as the tap.
        // The paw stays on its socket. Stop the greeting before docking.
        const age=clock-(s.nudgeAt??-9),answer=s.pawSide||1;
        const pet=ramp(.016,.243,age)*(1-ramp(.623,1.081,age))*(1-ramp(0,.079,t));
        const aiming=held.reduce((v,a,i)=>v+s.hand[i]*a.side,0);
        const proud=s.lift*(1-ramp(.38,.51,t));
        const ready=ramp(.55,.995,Math.max(0,...s.hand))*(1-ramp(.379,.50,t));
        const bowl=ready*(1-(s.port?.amount||0));
        helmet.rotation.z=-.107*pet*answer-.057+.057*sin(clock*1.365)+.13*spring*(g?1:-1)+aiming*.111;
        helmet.position.y=.162*proud;
        helmet.scale.setScalar(Math.max(.001,1+.064*spring-.37*ramp(.244,.63,t)));
        helmet.updateMatrix();invTurn.copy(helmet.quaternion).invert();
        for(const [i,o] of trajectories.entries()){
          o.orbit.rotation.set(o.dip+.089*sin(clock*.61+i)+pulse*.08,.093*cos(clock*.49+i),o.tilt+.081*sin(clock+i)+clock*(i%2?.29:-.241)+pulse*1.216,'ZXY');
          o.orbit.scale.setScalar((.59+.41*e)*(1+.154*spring)*(1-ramp(.34,.652,t)));
          o.starlet.rotation.x=-o.dip;o.starlet.rotation.z=clock;
        }
        for(const [i,eye] of eyes.entries()){
          const f=i?1:-1;
          const blink=((1+cos(tau*clock/4.13+.91))*.5)**142;
          const greet=sin(pi*ramp(.458,.976,e));
          const wink=Math.max((f===answer?1:.653)*pet,.941*proud,greet*(i?1:0),sin(pi*ramp(g?.08:.17,g?.279:.421,t))*(i===Number(g)?1:0));
          eye.scale.y=Math.max(.048,1-Math.max(blink,wink));
          const chase=s.grasp?.force||0;
          const shift=mix(.132*s.lookX*angle+.077*sin(pulse*pi*2.1),.263*s.lookX,chase),up=.078*s.lookY*angle+.219*s.lookY*chase;
          eye.position.set(.301*f+shift,.08+up,.959-.229*shift*f-.117*up);
          glints[i].position.copy(eye.position);glints[i].position.y+=.062;glints[i].position.z+=.044;
          glints[i].visible=eye.scale.y>.4;
          crescent[i].position.copy(eye.position);crescent[i].position.z+=.032;
          eye.visible=wink<.706;crescent[i].visible=!eye.visible;
          ears[i].rotation.z=f*(.159*pet*sin(19*age+i)+.081*sin(clock*2)+spring*.361+.192*greet+.191*Math.max(0,s.lookX*f)*angle);
          const {socket,cuff}=paws[i];
          const bat=sin(pi*ramp(.074+i*.055,.311+i*.065,t))+.73*sin(pi*ramp(.316+i*.057,.536+i*.063,t));
          const reach=(g?.865*bat:bat)*(1-proud);
          const wave=(i===1?1:0)*greet+(f===answer?.874*pet:0);
          socket.position.set(f*(.541+.372*reach+.24*wave+.055*angle*Math.max(0,s.lookX*f)),
            -.476+.283*reach+.53*wave+.027*cos(clock*1.49+i),.37+.241*reach+.114*wave);
          socket.rotation.set(-.148-.338*reach,f*(-.247+.316*reach),f*(.23+.77*reach-.365*wave));
          socket.position.x+=f*(proud*.245-.082*bowl);
          socket.position.y-=.205*proud-.024*bowl;
          socket.position.z+=.111*proud+.188*bowl;
          socket.rotation.z-=f*(.153*proud+.217*bowl);
          cuff.rotation.z=f*(.308*pet*sin(17*age)*(f===answer?1:0)+.149+.117*sin(clock*1.64+i)+.515*sin(5*pi*e)*wave);
          if(bowl>0){
            // The wrist is the parent, but the round pad is the actual
            // contact surface. Solve desired print-space corners back
            // through the helmet's current lean and cuff rotation.
            const edge=f*((wide?.677:.605)+.334)*.5;
            seat.set(edge+.018*aiming+f*.154,-.569+.046*aiming*edge,.817)
              .sub(helmet.position).applyQuaternion(invTurn).divideScalar(helmet.scale.x);
            delta.set(0,-.024,0).applyQuaternion(cuff.quaternion).add(cuff.position).applyQuaternion(socket.quaternion);
            socket.position.lerp(seat.sub(delta),bowl);
          }
        }
        for(const paw of paws){paw.socket.updateMatrix();paw.cuff.updateMatrix()}
        for(const {i,side:f,row,ray,paw,joint,spark,starlet} of held){
          const lag=(g?2-row:row)*.039+(f>0?.022:0);
          const u=ramp(.063+lag,.26+lag,t),bat=sin(pi*u);
          // Leave the socket tangentially. Both the fan and the incoming
          // print remain in the helmet frame while it turns to greet us.
          const dock=ramp(.09,.993,u),hand=s.hand[i]*(1-ramp(.379,.501,t));
          pin.set(0,-.024,0).applyMatrix4(paw.matrix).applyMatrix4(paw.parent.matrix).applyMatrix4(helmet.matrix);
          pin.x+=f*(.341+.115*row);pin.y+=.106-.122*row;pin.z+=.337-.054*row;
          const theta=(wide?.716:.832)*ray+.096*sin(clock*1.25+f)*u;
          const radius=(wide?1.766:1.515)+.071*sin(clock+i);
          // On a tall stage the bottom prints need room for the open pads.
          // Fan the lower two outward while presenting a record. The upper
          // prints keep their arc and the centre pair keeps its hit area.
          const space=Math.max(0,-ray)*proud*(wide?.064:.275);
          const x=mix(pin.x,f*(radius*cos(theta)+space+bat*(g?.252:.143)),dock)+f*(.307*bat+.17*sin(pi*dock));
          const y=mix(pin.y,(wide?1.367:1.47)*sin(theta)+.081+.048*cos(clock*1.94+i),dock)+bat*(g?.479:-.224);
          const z=mix(pin.z,.196+.178*cos(clock*.813+i*.573),dock)+.441*bat;
          // A high print first banks down the *outside* of the cheek.
          // Clear the glass in depth, glide in front of the two open pads,
          // then let the pads rise to its lower corners. On return, float
          // out on the larger arc so two prints do not exchange through
          // the same point.
          const away=s.returnArc?.[i]||0;
          const plane=ramp(.006,.228,hand),swing=ramp(.225,1,hand),turn=sin(pi*hand);
          // Keep the height of the orbit until the corner has cleared
          // its immediate neighbour, including two lower cards in a fan.
          const sink=ramp(.158,.714,hand),wrap=turn*(1-.33*away);
          // Compensate the optical expansion of an approaching print at
          // phone widths. Its outer edge should stay inside the viewfinder.
          const tight=clamp((5.92-c.w/unit)*1.21);
          const slide=mix(.132,.194,away)-tight*(.16+(.171+.121*away)*plane*(1-swing));
          const drift=sin(pi*swing)*(.028+.061*away);
          const cradle=ramp(.622,1,hand);
          joint.position.set(
            mix(x,.018*f,swing)+f*turn*slide,
            mix(y,-.555,sink)-sin(pi*sink)*(.102-.06*ray)-drift-.005*cradle,
            mix(z,1.238+.307*away,plane)-(.223+.307*away)*cradle+.07*turn);
          const flick=sin(pi*2*u);
          joint.rotation.set((.082*ray+bat*.29)*(1-hand)+.079*wrap,
            (-f*.199+f*.537*bat+.144*flick)*(1-hand)+f*.166*turn,
            mix(f*(-.303+row*.172),f*(-.074*ray+.063*sin(clock*1.574+i)),u)*(1-hand)+f*(.335*bat+.03*hand-.193*wrap));
          const scale=mix(.325-.022*row,wide?.677:.605,u)+.057*bat+.334*ramp(.15,1,hand);
          joint.scale.set(scale,scale*(u*.164+.866),1);
          spark.position.copy(joint.position);spark.position.x+=f*scale*.434;
          spark.position.y+=scale*.487;spark.position.z+=.142;
          spark.rotation.z=clock*1.48+i;
          spark.scale.setScalar((.906+.263*sin(clock*2+i)+bat)*u*(1-ramp(.381,.488,t)));
          starlet.visible=spark.scale.x>.025;
        }
        starDust.material.opacity=.13+.069*sin(clock*2.35);
        nebula.material.opacity=day?.21:.48+sin(clock)*.13;
      }
    };
  }
  function iris(){
    const housing=group(root),shutter=group(root);
    const hazard=basic({color:0xffef0a}),cyan=basic({color:0x08e3ff}),red=basic({color:0xf9214d});
    const steel=paint(0x242133,{roughness:.31,metalness:.58});
    const cover=paint(0x101420,{roughness:.55});
    const yellow=paint(0xfadc00,{roughness:.4,metalness:.22});
    c.finish(steel,'lathe');
    disc(housing,1.211,.418,cover,0,0,-.219,12);
    disc(housing,1.15,.059,steel,0,0,-.022);
    ring(housing,1.17,.032,red,0,0,.01);
    ring(housing,.903,.029,cyan,0,0,.113);
    const iris=radial(shutter,10);
    const core=group(root);
    const blades=iris.map((section,i)=>{
      const blade=group(section,.697,0,.183+i*.004);
      shape(blade,[[-.778,.052],[-.261,-.424],[.07,-.283],[.171,.156],[-.114,.26]],.041,i%2?steel:cover,0,0,0,.007);
      rod(blade,[-.635,-.052,.027],[-.251,-.395,.027],.009,i%3===0?red:cyan);
      disc(blade,.054,.022,ink,-.032,-.029,.034);
      disc(blade,.021,.025,yellow,-.032,-.029,.049);
      return blade;
    });
    const parts=radial(housing,6).map((o,i)=>{
      const section=group(o,1.1,0,.194);
      shape(section,[[-.184,-.26],[-.002,-.503],[.147,-.406],[.147,.341],[.025,.465],[-.184,.321]],.088,i%3===1?steel:yellow,0,0,0,.01);
      for(let j=0;j<5;j++)box(section,.102,.029,.011,i%3===1?red:ink,.01,-.197+.071*j,.057).rotation.z=-.29;
      return section;
    });
    const scale=group(root);
    for(const [i,o] of radial(scale,90).entries())box(o,i%5?.011:.019,i%5?.047:.095,.014,i%5?cyan:hazard,0,1.382,.058);
    disc(core,.496,.083,cover,0,0,.322,8);ring(core,.443,.023,red,0,0,.371);
    const face=sign(core,.815,.437,0,0,.386,(g,w,h)=>logo(g,w,h,'#fff015'));
    const eye=glow(shutter,0x02deff,2.023,2.023,0,0,.32,.136);
    const scan=flat(root,3.152,.018,cyan,0,0,.483);
    const pulse=glow(root,0x00cfff,3.63,.173,0,0,.468,.695);
    for(const f of [-1,1]){
      const arc=ring(housing,1.314,.009,red,0,0,.236,.47);
      arc.rotation.z=f*pi/2-.235;
    }
    // The glass and retaining rings are separate from the shutter. The focal
    // carriage can therefore travel past the lens before the blades unlock.
    const optic=group(core,0,0,.406);
    const opticMap=graphic(384,384,(g,w,h)=>{
      const light=g.createRadialGradient(168,101,0,180,187,192);
      light.addColorStop(0,'#86f3f53a');light.addColorStop(.27,'#06265008');
      light.addColorStop(.77,'#08283f17');light.addColorStop(.9,'#0fe6ed4c');light.addColorStop(1,'#143d7282');
      g.fillStyle=light;g.fillRect(0,0,w,h);g.lineWidth=3;
      for(let j=0;j<9;j++){
        g.strokeStyle=j%2?'#7ed3ff28':'#d6f7fd29';g.beginPath();g.arc(192,192,146+j*4,0,2*pi);g.stroke();
      }
      g.strokeStyle='#c3ffff90';g.lineWidth=9;g.beginPath();g.arc(192,192,154,-2.83,-1.84);g.stroke();
    });
    const lens=mesh(optic,new T.CircleGeometry(.411,64),basic({map:opticMap,transparent:true,depthWrite:false}));
    ring(optic,.429,.008,cyan);
    for(let j=0;j<12;j++){
      const a=(j+1)*pi/6;
      c.places.grip(optic,Math.floor(j/2)%images.length,.446*cos(a),.446*sin(a),.016,.148,'ring');
    }
    const bezel=paint(0x485469,{metalness:.768,roughness:.295});
    ring(housing,1.225,.022,bezel,0,0,-.088);
    ring(housing,1.21,.012,bezel,0,0,-.26);
    const latch=parts.map((section,i)=>{
      const lock=group(section,.081,.213,.058);
      disc(lock,.045,.032,ink,0,0,0,8);
      disc(lock,.031,.028,bezel,0,0,.012,6);
      box(lock,.035,.009,.004,cyan,0,0,.027);
      return lock;
    });
    const reticle=group(root,0,0,.517);
    for(const node of radial(reticle,4,pi*.25)){
      box(node,.092,.009,.012,cyan,.519,.047,0);
      box(node,.009,.092,.013,cyan,.566,.005,0);
    }
    // Six replaceable image cassettes sit in actual radial sleds. Each
    // clamp has a raised lip and an etched serial. No unreadable HUD wall.
    const sequence=[2,1,0,3,4,5];
    const sleds=images.map((img,i)=>{
      const index=sequence[i],section=parts[index];
      const bed=group(section,-.34,0,-.042);
      const track=box(section,.49,.065,.057,bezel,-.261,0,-.047,.012);
      box(bed,.376,.517,.059,ink,0,0,0,.031);
      box(bed,.345,.486,.029,bezel,0,0,.038,.021);
      const edge=box(bed,.117,.012,.009,cyan,-.064,.223,.058);
      const nav=group(bed,.128,-.216,.057);
      disc(nav,.012,.009,red,0,0,0);
      const joint=group(section,-.343,0,.033);
      c.places.tag(bed,i,0,0,.058,.193);
      const plate=sign(section,.231,.089,.002,.121,.069,(g,w,h)=>{
        g.fillStyle='#121420';g.fillRect(0,0,w,h);
        text(g,'M.0'+(i+1),w*.5,h*.55,'bold 47px '+mono,'#ffe412');
      },196);
      return {index,section,bed,joint,track};
    });
    const gauge=group(shutter,0,0,.201);
    const counter=sign(gauge,.635,.166,0,-.617,.181,(g,w,h)=>{
      g.fillStyle='#0c1425';g.fillRect(0,0,w,h);
      g.fillStyle='#63ebff';g.font='900 62px '+mono;g.textBaseline='middle';g.textAlign='center';
      g.fillText('Σ '+c.total,w/2,h/2,w-32);
    },340);
    return {trim:0xf8f000,dust:[0x00ecff,0xf43357,0xffef00],mount:i=>sleds[i].joint,

      update(s,angle){
        const {t,gather:g,clock,entry:e}=s;
        const open=ramp(g?.017:.121,g?.329:.338,t);
        const unlock=ramp(.037,.159,t),focus=sin(pi*ramp(.015,.241,t));
        root.rotation.set(.095+angle*s.pitch,angle*(s.yaw-.253+.079*sin(clock)),angle*.032);
        scale.rotation.z=-clock*.116-open*1.745+(1-e)*pi*.443;
        shutter.rotation.z=.035*sin(clock*1.156)+open*1.725;
        if(s.grasp&&!s.grasp.leaf){
          const turn=s.grasp.turn*s.grasp.force;
          shutter.rotation.z-=.43*turn;scale.rotation.z-=turn;
        }
        for(const [i,blade] of blades.entries()){
          blade.rotation.z=-open*1.372+.048*angle*sin(clock+i*.02)-.411*(1-e);
          blade.position.x=.689+open*.326+.136*(1-e);
        }
        const click=ramp(.052,.149,t),detent=sin(pi*ramp(.105,.183,t));
        // A single mechanical stop. The two paths can approach it from
        // different sides, but a change from "gather" to rest cannot rotate
        // the whole cassette rack by 2 x .139 radians.
        const torque=g?-1:1;
        housing.rotation.z=(1-click)*.139+torque*(.051*detent-.066*sin(pi*ramp(.16,.344,t)));
        const wrench=s.grasp&&!s.grasp.leaf?s.grasp:null;
        for(const [i,section] of parts.entries()){
          const shift=.014*(g?5-i:i);
          const drive=ramp(.152+shift,.255+shift,t);
          const jump=ramp(.496+shift,.706+shift,t);
          section.position.x=1.106+.127*unlock+.258*drive+.867*jump+1.287*(1-ramp(.042*i,.76+.032*i,e));
          section.position.z=.22+.114*drive+.143*jump+.031*focus;
          section.rotation.z=(i%2?1:-1)*.157*jump;
          latch[i].rotation.z=unlock*.5*pi+drive*pi;
          if(wrench){
            const mark=(wrench.turn<0?5-i:i);
            const tooth=ramp(mark,mark+.85,wrench.value*6);
            const torque=wrench.force;
            latch[i].rotation.z=mix(latch[i].rotation.z,Math.sign(wrench.turn)*pi*tooth*1.5,torque);
            section.position.z+=.134*torque*tooth;
            section.position.x+=.1*torque*sin(pi*tooth);
          }
        }
        for(const [i,{section,index,joint,bed,track}] of sleds.entries()){
          const lift=ramp(.121+.012*(i%3),.299+.007*(i%3),t);
          const eject=ramp(.353+.012*i,.523+.012*i,t);
          const aim=s.hand[i]*(1-ramp(.329,.478,t));
          const arm=-.316-.196*lift;
          const theta=Math.atan2(sin(-index*pi/3),cos(-index*pi/3));
          joint.rotation.set(0,(i%2?1:-1)*.559*sin(pi*lift),theta*lift);
          joint.position.set(mix(arm,-section.position.x,aim),0,.039+.196*lift+.334*aim);
          joint.scale.set(.303+.283*lift+.474*aim,.406+.116*lift+.538*aim,1);
          bed.position.x=arm+.053*eject;
          bed.position.z=-.043-.032*eject;
          track.position.x=arm*.5;track.scale.x=-arm/.286;
          bed.rotation.z=theta*lift*.192;
        }
        gauge.rotation.z=-shutter.rotation.z;
        gauge.scale.setScalar(1-ramp(.061,.231,t));
        gauge.visible=t<.225;
        core.position.z=.133*focus-.52*open;
        core.scale.setScalar(Math.max(.001,1-ramp(.113,.296,t)));
        eye.material.opacity=.063+.57*open+.134*focus;
        pulse.position.y=scan.position.y=sin(clock*1.435)*.79+.122*s.lookY*angle;
        const beam=1-ramp(.395,.743,open);
        pulse.visible=scan.visible=beam>.001;
        pulse.material.opacity=.695*beam;
        pulse.scale.x=scan.scale.x=beam;
        reticle.position.x=s.lookX*.224*angle;reticle.position.y=s.lookY*.224*angle;
        reticle.position.z=.517+.486*s.lift;
        reticle.scale.setScalar((1-.287*focus+.201*(1-e))*(1-ramp(.189,.31,t))+1.096*s.lift);
        optic.position.z=.406+.041*sin(clock*1.3)+.045*s.lookY*angle;
      }
    };
  }
  switch(style){
    case 'slash':return slash();
    case 'phantom':return comic();
    case 'revival':return television();
    case 'viridian':return monolith();
    case 'neko':return orbit();
    case 'cyberpunk':return iris();
    default:return folder();
  }
};
