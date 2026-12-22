/* Motion Lab 08 · nine independent scores.
   t is always a wall coordinate. At zero the object is complete, at one the
   DOM is complete. "gather" changes the mechanics, including which edge leads.
   World distance is in CSS pixels. Each carrier names its own docking time.
   No random walk or velocity integration: poses are safe to scrub in either direction. */
'use strict';
window.makeChoreography=function makeChoreography(c){
  const {w,h,unit:U,root,camera,style,pi,tau,sin,cos,abs,clamp,mix,ramp,landings,object}=c;
  const distance=h/(2*Math.tan(14*pi/180));
  const count=landings.length;
  // A phone often shows just two members of the wall. Give them the whole
  // available height rather than treating them as the first two of six.
  const column=count<=3&&h>w*1.14;
  const progress=(x,a,b)=>clamp((x-a)/(b-a));
  const out=t=>1-(1-t)**3;
  const bounce=t=>Math.sin(t*pi)*Math.sin(t*pi*2);
  const smooth=t=>t*t*(3-2*t);
  const arc=t=>sin(pi*t);
  const spring=t=>1-Math.exp(-6*t)*cos(8*t)*(1-t);
  const curved=(x,y,z,u)=>mix(mix(x,y,u),mix(y,z,u),u);
  const beat=(a,b,t)=>arc(ramp(a,b,t));
  const phase=(s)=>1-ramp(0,.29,s.t);
  const rig={
    dragon(s,e,k){
      const t=s.t,g=s.gather,bow=beat(.081,.336,t),leap=beat(.403,.634,t);
      const drift=ramp(g?.61:.603,g?.851:.834,t),one=1-e;
      const nod=s.cuddle||0;
      root.rotation.x+=k*.021*cos(s.clock*.961)+.062*bow-.039*leap;
      root.rotation.y+=k*(-.396*one)+.046*nod;
      root.rotation.z+=k*(.274*one-.086*sin(pi*e))+(g?-.13:.097)*leap;
      root.position.x+=U*(one*1.132-.146*sin(pi*e)+.093*leap*(g?1:-1)+.287*drift);
      root.position.y+=U*(-1.52*one+.399*sin(pi*e)+.056*k*sin(s.clock*1.03)-.106*bow+.105*leap+
        .135*nod)-(.631*h+U*.638)*drift;
      root.position.z+=U*(.112*bow-.641*drift);
      root.scale.multiplyScalar((.76+.24*spring(e))*(1-.193*ramp(.191,.394,t))*(1-.526*drift));
      camera.rotation.z=(g?-.036:.041)*beat(.153,.776,t);
      camera.position.z+=U*(.514*one+.041*bow-.251*leap);
    },
    standard(s,e,k){
      const t=s.t,g=s.gather;
      const settle=ramp(.39,.88,e),lift=arc(e);
      root.position.x-=U*(1-settle)*.57;
      root.position.y+=U*((1-e)**2*.81-.055*beat(.56,.91,e)-(.93+.62*h/U)*ramp(g?.544:.567,g?.82:.812,t));
      root.rotation.z+=(1-e)*.16+lift*.048+k*s.lookX*.022;
      root.rotation.x+=.15*lift-.28*beat(.21,.61,t)+s.lookY*.026*k;
      root.rotation.y-=s.lookX*.05*k;
      root.scale.multiplyScalar(1-.37*ramp(.553,.79,t));
      camera.position.y=U*.094*beat(.09,.6,t);
    },
    slash(s,e,k){
      const t=s.t,g=s.gather;
      root.position.x+=U*((1-e)*-.55+.053*beat(.52,.98,e));
      root.rotation.z+=(1-e)*-.26+s.lookX*k*.051;
      root.rotation.y+=k*s.lookX*.128;
      root.position.z+=U*(.28*beat(.06,.31,t)-1.18*ramp(.412,.702,t));
      camera.rotation.z=(g?.075:-.067)*beat(.15,.69,t);
      camera.position.x=U*(g?-.21:.21)*beat(.14,.64,t);
    },
    phantom(s,e,k){
      const t=s.t,g=s.gather,hit=beat(.062,.312,t);
      const stamp=clamp(e*1.08);
      // The burst can retire only after the final hinge has released.
      root.scale.multiplyScalar((.71+.29*spring(stamp))*(1+.038*hit)*(1-ramp(.569,.773,t)));
      root.rotation.z+=-(1-e)*.193+hit*(g?.062:-.053)+k*s.lookX*.053;
      root.rotation.y+=k*s.lookX*.061;
      camera.position.z+=U*(.67*(1-e)-.134*hit+.095*beat(.314,.483,t));
      camera.rotation.z=(g?-.044:.048)*hit;
    },
    paper(s,e,k){
      const t=s.t,g=s.gather;
      const lifted=beat(g?.37:.412,g?.80:.785,t);
      const desk=ramp(g?.604:.634,g?.85:.883,t);
      root.position.x+=U*((1-e)*.68+k*s.lookX*.042);
      root.position.y+=U*((1-e)**2*.206-.062*beat(.63,.982,e)-desk*(.62+.68*h/U));
      root.position.z+=U*((1-e)*.39-1.01*desk+.09*lifted);
      root.rotation.z+=-(1-e)*.264-.078*desk;
      root.rotation.x+=(1-e)*-.22+k*s.lookY*.063+desk*.29;
      root.rotation.y+=k*s.lookX*.12;
      root.scale.multiplyScalar((.89+.11*e)*(1-.73*desk));
      camera.position.z+=U*(.58*beat(.067,.376,t)-.275*lifted);
      camera.position.x=U*(g?-.068:.067)*beat(.131,.43,t);
    },
    revival(s,e,k){
      const t=s.t,g=s.gather;
      const zoom=ramp(.02,.32,t),off=ramp(g?.532:.495,g?.756:.725,t);
      root.rotation.x*=1-zoom;
      root.rotation.y+=-k*(.28*(1-e)-s.lookX*.094);
      root.rotation.z+=k*(.075*arc(e)+.011*s.lookY);
      root.position.x+=U*.22*zoom;
      root.position.y+=U*((1-e)*-.68+.068*beat(.6,1,e)+.17*zoom-.27*off);
      root.position.z-=U*(.91*off+.431*ramp(.236,.54,t));
      root.position.y-=Math.max(U*3.84,h*.59+U*1.42)*off;
      root.rotation.x+=.196*off;
      root.scale.multiplyScalar(1-.46*off);
      camera.position.z-=U*.57*beat(.055,.594,t);
    },
    viridian(s,e,k){
      const t=s.t,g=s.gather;
      root.position.y+=U*((1-e)**2*-1.99+.047*beat(.68,1,e)-.16*beat(.24,.756,t));
      root.rotation.y+=k*((1-e)*.6+s.lookX*.103);
      root.rotation.x+=k*((1-e)*-.18+s.lookY*.038);
      root.rotation.z+=k*.017*sin(s.clock*.48);
      root.position.z-=U*.39*ramp(.26,.62,t);
      root.scale.multiplyScalar(1-ramp(g?.596:.571,g?.779:.758,t));
      camera.position.y=U*(g?.115:-.105)*beat(.12,.745,t);
      camera.position.z-=U*.32*beat(.075,.418,t);
    },
    neko(s,e,k){
      const t=s.t,g=s.gather,bat=beat(.065,.54,t);
      const leap=ramp(g?.592:.575,g?.79:.762,t);
      const hello=sin(pi*e);
      root.rotation.z+=k*((1-e)*.39-.136*hello+s.lookX*.097);
      root.rotation.y+=k*(s.lookX*.235-.35*hello);
      root.rotation.x-=k*s.lookY*.151;
      root.position.x+=U*((1-e)*-.94+.16*hello+.114*bat*(g?-1:1));
      root.position.y+=U*((1-e)**2*-1.62+.278*hello-.054*bat+.094*k*sin(s.clock*1.38)+(.46+.568*h/U)*leap);
      root.position.z-=U*.63*ramp(.31,.57,t);
      root.scale.multiplyScalar((.63+.37*spring(e))*(1-.214*ramp(.206,.563,t))*(1-.64*leap));
      camera.position.x=U*.074*sin(t*tau*1.52)*beat(.075,.75,t);
      camera.rotation.z=(g?-.055:.053)*beat(.115,.69,t);
      // Open the field just enough for the outer prints as they approach
      // the lens. Keep the closed helmet and the final wall at full size.
      const spread=ramp(.061,.302,t)*(1-ramp(.385,.657,t));
      const border=Math.max(35,w*.5-13);
      const reach=w>h*1.2?2.104+.835*border/distance:1.859+.58*border/distance;
      const fit=Math.min(1,border/(reach*U),(h-27)/(3.541*U));
      const tight=clamp((5.92-w/U)*1.21);
      root.scale.multiplyScalar(1-(1-fit)*spread);
      root.position.x-=(root.position.x-camera.position.x)*spread*tight;
      root.position.y+=.039*U*spread;
    },
    cyberpunk(s,e,k){
      const t=s.t,g=s.gather;
      const unlock=beat(.04,.38,t),retire=ramp(g?.554:.529,g?.752:.724,t);
      root.position.z+=U*((1-e)*-1.04+.148*beat(.4,.73,e)-retire*1.8);
      root.rotation.z+=k*(1-ramp(.025,.92,e))*pi*.45;
      root.rotation.y+=k*s.lookX*.151;
      root.rotation.x+=k*s.lookY*.098;
      root.scale.multiplyScalar((1-.985*retire)*(1-.099*ramp(.102,.318,t)-.046*s.lift));
      camera.position.z+=U*(-.49*unlock+.098*beat(.28,.428,t));
      camera.rotation.z=.049*unlock;
    }
  };
  function direct(s){
    const e=ramp(0,1,s.entry),k=phase(s),t=s.t;
    camera.position.set(0,0,distance);camera.rotation.set(0,0,0);
    root.position.set(0,U*(.014+.018*k*sin(s.clock*.85)),0);
    root.scale.setScalar(U);root.rotation.set(0,0,0);
    object.update(s,k,1);
    rig[style](s,e,k);
    if(style==='dragon'&&t<.243)object.fit(ramp(.68,.99,e)*(1-ramp(.027,.243,t)));
    root.visible=t<({dragon:.881,standard:.827,slash:.727,phantom:.779,paper:.877,revival:.788,viridian:.78,neko:.798,cyberpunk:.763})[style];
    root.updateMatrixWorld(true);camera.updateMatrixWorld();
    if(style==='dragon')object.separate(s);
  }
  // Sources are measured in the model's own coordinate system. Only the
  // initial lift inherits the binding, drawer or screen transform.
  function source(d,s){
    const [x,y,z,width,height,roll]=object.source(d.i,s);
    const a=d.anchor.set(x,y,z).applyMatrix4(root.matrixWorld);
    const ratio=d.dest.faceRatio||d.dest.w/d.dest.h;
    d.sw=Math.min(width,height*ratio)*root.scale.x;
    d.sh=d.sw/ratio;d.roll=roll||0;
    return a;
  }
  // The live carrier occupies the exact local mount. Position, size and
  // orientation all come from the same world matrix as the moving chassis.
  function mount(d){
    const joint=object.mount(d.i);
    joint.matrixWorld.decompose(d.anchor,d.hinge,d.extent);
    d.sw=d.extent.x;d.sh=d.extent.y;d.mounted=true;
    return d.anchor;
  }
  function size(d,k,scale=1){
    d.w=mix(d.sw,d.dest.w,k)*scale;d.h=mix(d.sh,d.dest.h,k)*scale;
  }
  function dock(d,t,at){
    d.dest.dock=at;
    d.alpha*=1-ramp(at+.006,at+.066,t);
  }
  const sample={
    // One courier keeps the last letter for an extra beat. The others
    // travel like kites, returning by spiralling down into the open pouch.
    dragon(s,d){
      const {i,dest:D,side:f}=d,t=s.t,g=s.gather,A=mount(d);
      const delay=[.149,.004,.045,.01,.067,.099][i],keeper=+(i===0);
      const start=(g?.421:.449)+delay*(g?.907:1);
      const end=(g?.804:.78)+delay*(g?.671:.849);
      const u=progress(t,start,end),swing=ramp(.031,.526,u),glide=ramp(.031,.977,u);
      const pull=arc(swing),across=arc(glide),side=object.side(i);
      const aimX=column?U*(d.order-.5)*.475:D.x;
      const arcX=U*side*((g?.143:.071)*pull+.187*across);
      const x=mix(A.x,aimX,glide)+arcX;
      const near=ramp(.265,1,u);
      d.x=mix(x,D.x,near);
      const high=keeper?.493:D.y>0?.138:.195;
      d.y=mix(A.y,D.y,glide)+U*((g?.207:high)*across+(g?.036:high*.26)*pull+.043*beat(.627,.976,u));
      d.z=mix(A.z,U*(.72+.036*i),swing)*(1-glide)+U*(keeper?.326:.183)*across;
      d.rz=side*((g?.162:-.195)*pull+.146*sin(3*pi*u)*across);
      d.ry=side*((g?-.39:.339)*across+.117*pull);d.rx=(g?.155:-.32)*across;
      d.attach=1-swing;d.bend=(g?-.572:.552)*pull+.413*sin((u*2.1+.05)*tau)*across;
      size(d,ramp(.093,.989,u),1+.063*beat(.652,.981,u)-.06*pull);
      d.tear=1-ramp(.097,.386,t);d.ink=1-ramp(.394,.935,u);d.alpha=ramp(.055,.264,s.entry);d.u=u;dock(d,t,end);
    },
    // Six live slips in tabbed sleeves. A staggered pull clears the gusset
    // before the pages fan out. Gathering squares the lower edges on the lip
    // and lets them fall in from the opposite end.
    standard(s,d){
      const {i,dest:D,side:f,order:n}=d,t=s.t,g=s.gather,A=mount(d);
      const start=g?.342+(1-n)*.143:.34+n*.138,end=g?.76+(1-n)*.117:.756+n*.128;
      const u=progress(t,start,end),pull=ramp(.011,g?.398:.306,u),glide=ramp(g?.273:.133,.976,u);
      const release=ramp(.034,.753,glide),fall=glide*glide;
      const free=(g?.884:.973)*U-(g?.04:.164)*U*n;
      const x=U*(n-.5)*(column?1.09:g?1.68:2.929);
      const side=n>.5?1:-1;
      d.x=mix(mix(A.x,x,pull),D.x,g?glide:release)+side*U*(g?-.092:.086)*arc(glide);
      d.y=mix(mix(A.y,free,pull),D.y,g?glide:fall)+U*((g?.095:.054)*arc(glide)-.036*beat(.762,.992,u));
      if(column)d.y+=U*(.51-d.order)*.613*arc(glide);
      d.z=mix(A.z,U*(.816-.048*i),pull)*(1-glide)+U*arc(glide)*.086;
      d.rx=arc(u)*(g?.183:-.239);d.ry=f*.141*arc(u);
      d.rz=side*arc(pull)*(g?-.042:.092)+f*.037*arc(glide);
      d.attach=1-pull;d.bend=arc(u)*(g?-.614:.665);d.ink=arc(pull)*.33;
      d.alpha=1;d.u=u;
      size(d,ramp(.239,.995,u),1-.111*arc(glide));dock(d,t,end);
    },
    // Guillotine: narrow strips first slide out on the physical rails.
    // The two cut faces counter-travel, clear the slats, then zip together.
    slash(s,d){
      const {i,dest:D,side:f,order:n}=d,g=s.gather,t=s.t,A=mount(d);
      const end=.705+n*.149;
      const u=progress(t,.301+(g?1-n:n)*.099,end);
      const lift=ramp(.004,.322,u),rail=ramp(g?.238:.134,.937,u);
      const split=beat(g?.081:.015,g?.836:.681,u),sweep=arc(rail);
      const sign=(i%2?1:-1)*(g?-1:1);
      const cross=U*(.142*split+.224*sweep)*sign;
      const hand=s.hand[i]*(1-ramp(.302,.498,t));
      d.x=mix(A.x,D.x,rail)+cross*.39;
      d.y=mix(A.y,D.y,rail)+cross;
      d.z=mix(A.z,U*(.548+.09*sign),lift)*(1-rail)+.264*U*sweep;
      d.rx=sign*.14*sweep;d.ry=sign*(g?.451:-.278)*split;
      d.rz=(g?f:sign)*.063*split;
      d.attach=1-lift;
      d.w=mix(d.sw,D.w,ramp(.059,.93,u));d.h=mix(d.sh,D.h,ramp(.156,.982,u));
      d.split=(g?.574:.471)*split;d.shear=.39*(1-ramp(.177,.912,u))*(1-.76*hand);
      d.ink=1-ramp(.446,.945,u);
      d.alpha=1;d.u=u;dock(d,t,end);
    },
    // The flanking prints unfold with the cover into a double-page spread.
    // Each punch throws that same print clear of its own hinge. During
    // collection, a page lands on one of two concertinas at the gutter.
    phantom(s,d){
      const {i,dest:D,side:f,order:n}=d,g=s.gather,t=s.t,A=mount(d);
      const order=g?([5,3,1,4,2,0][i]):[0,3,1,4,2,5][i];
      const begin=(g?.332:.344)+order*(g?.019:.021);
      const end=(g?.78:.746)+order*(g?.018:.024);
      const u=progress(t,begin,end),knee=ramp(0,g?.42:.258,u);
      const hit=beat(.004,g?.41:.283,u),fly=ramp(g?.063:.172,.991,u),ease=arc(fly);
      const align=ramp(.056,.719,u),hand=s.hand[i]*(1-ramp(.322,.54,t));
      const x=column?.113:.177,ySign=i<3?1:-1;
      const curl=g?1:-1;
      d.x=mix(A.x,D.x,fly)+U*f*(x*hit+(g?.122:-.061)*ease);
      d.y=mix(A.y,D.y,fly)+U*ySign*((g?-.096:.128)*hit+.092*ease);
      d.z=A.z*(1-fly)+U*((g?.382:.629)*hit+.296*ease+.427*hand);
      d.attach=1-align;
      d.ry=(g?1.013:-.423)*f*hit+.113*f*ease;
      d.rx=ySign*(g?-.07:.29)*ease;
      d.rz=f*curl*((g?.218:.111)*hit+.138*ease);
      size(d,ramp(.126,.963,u),1+.223*hand+(g?-.162:.181)*hit+.047*beat(.833,1,u));
      d.ink=1-ramp(.444,.917,u);d.tear=(g?.74:1)*hit;
      d.alpha=ramp(0,.204,s.entry);d.u=u;dock(d,t,end);
    },
    // An album spread occupies both sides of the gutter. Tape first lifts
    // at one corner, the far edge stays pinned, then the leaf travels flat.
    paper(s,d){
      const {i,dest:D,side:f,order:n}=d,t=s.t,g=s.gather,A=source(d,s);
      const order=[0,.28,.54,.16,.73,1][i],side=i%2?1:-1;
      const start=g?.432+.097*(1-order):.476+.096*order,end=g?.801+.097*(1-order):.787+.119*order;
      const u=progress(t,start,end),peel=ramp(.015,.485,u);
      const travel=ramp(g?.294:.192,1,u),turn=arc(travel);
      const shelf=U*(.53+.163*(i%3));
      const wave=g?-.59:.77;
      const up=mix(A.y,(column?.78-d.order*1.31:.73-.613*Math.floor(i/2))*U,peel);
      d.x=g?mix(mix(A.x,side*shelf,peel),D.x,travel)+side*.083*U*turn:
        curved(mix(A.x,A.x*.88,peel),side*shelf*1.53,D.x,travel);
      d.y=g?mix(up,D.y,travel)+U*(.26*turn+.073*arc(peel)):
        mix(up,D.y,travel)+U*(.216*turn+.039*arc(peel));
      d.z=mix(A.z,U*(.64+.055*i),peel)*(1-travel)+U*(.316+.21*n)*turn;
      d.rz=d.roll*(1-peel)+turn*(g?-.178*side:.154*f)+.066*side*arc(peel);
      d.rx=(g?.41:-.49)*turn-.149*arc(peel);
      d.ry=side*(wave*.77*arc(peel)+.146*turn);
      d.attach=1-peel;
      // Sheet curvature is applied to tessellated geometry, never live type.
      d.bend=side*wave*(1.13*arc(peel)+.64*turn);
      d.ink=.91*(1-ramp(.44,.921,u));
      // On the last turn the index is still *on* a curved sheet. Wait until
      // it is flat before lifting the mounted photograph through its surface.
      const read=s.hand[i]*ramp(.441,.459,t)*(1-ramp(.471,.631,t));
      d.x-=U*side*.085*read;d.z+=U*.318*read;
      d.rz-=side*.071*read;d.ry+=.288*side*read;
      d.bend+=side*.235*read;
      d.alpha=Math.max(ramp(.005,.064,u),ramp(.015,.13,read));d.u=u;
      size(d,ramp(.097,1,u),(1-.075*turn)*(1+.41*read));
      dock(d,t,end);
    },
    // A video wall becomes a set of separate bowed CRT cells. Each retains
    // its own raster coordinates until its line has passed the glass.
    revival(s,d){
      const {i,dest:D,order:n}=d,t=s.t,g=s.gather,A=mount(d);
      const cell=object.cell(i),row=Math.sign(cell.y),col=Math.sign(cell.x);
      const wait=(g?(i%2?.077:0)+(1-n)*.062:n*.129);
      const end=.749+wait;
      const u=progress(t,.309+wait,end);
      const scan=ramp(0,.29,u),line=beat(g?.11:.026,g?.525:.373,u);
      const x=ramp(.137,.944,u),y=ramp(g?.079:.303,.973,u);
      const jitter=sin(44*u+i*1.841)*beat(.081,.553,u);
      const hop=U*(g?.061:.09)*jitter;
      d.x=mix(A.x,D.x,x)+hop+col*U*.156*arc(x);
      d.y=mix(A.y,D.y,y)+row*U*(g?.22:.072)*arc(y);
      d.z=mix(A.z,U*(.885-.012*i),scan)*(1-ramp(.36,.985,u));
      d.attach=1-scan;
      d.cell=cell;d.curve=(1-scan)*d.extent.z;
      d.ry=col*arc(u)*.184;d.rx=-row*.115*arc(u);
      d.w=mix(d.sw,D.w,x)*(1+.135*line);
      d.h=mix(d.sh,D.h,ramp(.328,.95,u))*(1-(g?.93:.821)*line);
      d.ink=1-ramp(.42,.972,u);d.bend=jitter*.56+s.lift*.063;
      d.alpha=ramp(.147,.234,t);d.u=u;dock(d,t,end);
    },
    // The obverse of each slab has a rune, its reverse holds a print.
    // A thread pulls the lithograph free and remains taut until it settles.
    viridian(s,d){
      const {i,dest:D,side:f}=d,t=s.t,g=s.gather,A=mount(d);
      const side=i%2?1:-1,row=1-Math.floor(i/2);
      const delay=(g?[.103,.128,.031,.065,0,.014]:[0,.029,.047,.073,.097,.123])[i];
      const end=.761+delay;
      const u=progress(t,(g?.398:.406)+delay*.837,end);
      const breakOut=ramp(.018,g?.427:.322,u),tension=ramp(g?.197:.089,.974,u);
      const weight=arc(tension),sweep=sin(pi*breakOut);
      const swing=g?(.42-.141*row)*f:side*.195;
      d.x=mix(A.x+side*U*.129*sweep,D.x,tension)+U*(swing*weight+.089*f*bounce(tension));
      d.y=mix(A.y,D.y,tension)-U*((g?.387:.174)*weight+.086*sweep-.059*beat(.78,.989,u));
      d.z=mix(A.z,U*(.771+.078*row),breakOut)*(1-tension)+U*.164*weight;
      d.rz=side*((g?.454:.154)*sweep+(g?-.25:.169)*bounce(tension));
      d.ry=side*sweep*(g?-.61:.407)+.191*f*weight;
      d.rx=(g?.268:-.203)*weight;
      d.attach=1-breakOut;
      size(d,ramp(.117,.963,u));
      d.ink=1-ramp(.55,.974,u);d.tear=1-ramp(.043,.768,u);
      d.alpha=1;d.u=u;dock(d,t,end);
    },
    // Each paw gives its own group of photographs a shove. They coast
    // around the face before escaping with a small gravitational overshoot.
    neko(s,d){
      const {i,dest:D}=d,g=s.gather,t=s.t,A=mount(d),f=object.side(i);
      const delay=(g?[.138,.069,.112,.035,.057,0]:[0,.054,.031,.102,.132,.076])[i];
      const end=.736+delay,u=progress(t,.378+.721*delay,end);
      const swing=ramp(.003,g?.536:.448,u),escape=ramp(g?.134:.097,.968,u);
      const wind=arc(swing),jump=arc(escape);
      const x=A.x+f*U*((g?.252:-.124)*wind+.162*jump);
      const y=A.y+U*((g?.398:-.164)*wind-.127*jump+.07*beat(.726,.947,u));
      d.x=mix(x,D.x,escape)+f*U*(g?-.095:.102)*jump;
      d.y=mix(y,D.y,escape)+U*(g?.164:.228)*jump;
      d.z=mix(A.z,(.8+.022*i)*U,swing)*(1-escape);
      d.rz=(g?-1:1)*f*(.317*wind-.137*jump);
      d.ry=f*(g?.684:-.446)*wind;d.rx=.235*arc(u);d.attach=1-swing;
      size(d,escape,1+.086*beat(.624,.964,u)-.069*wind);
      d.ink=1-escape;d.bend=.115*bounce(swing);
      d.alpha=ramp(.034,.409,s.entry);d.u=u;dock(d,t,end);
    },
    // An optically addressed carrier travels on two distinct rails. The
    // hard stop, recoil and short second stroke occur in measured CSS units.
    cyberpunk(s,d){
      const {i,dest:D,side:f}=d,t=s.t,g=s.gather,A=mount(d);
      const delay=(g?[.079,.045,0,.117,.071,.024]:[.012,.047,.112,.11,.048,0])[i];
      const u=progress(t,.326+delay,.754+delay);
      const unlock=ramp(.018,.311,u),rail=ramp(.094,.552,u);
      const piston=ramp(.463,.854,u),lock=beat(.824,.971,u),grip=beat(.075,.291,u);
      const lateral=g?piston:rail,vertical=g?rail:piston;
      const homeX=mix(A.x,.908*U*f,unlock*.16),homeY=mix(A.y,U*(.648-i%3*.047)*(i<3?1:-1),unlock*.45);
      d.x=mix(homeX,D.x,lateral)+f*U*(.026*lock+.052*grip);
      d.y=mix(homeY,D.y,vertical)-(i<3?1:-1)*U*(.02*lock+.032*grip);
      d.z=mix(A.z,U*(.677+.129*grip-.052*i),unlock)*(1-piston)+lock*U*.051;
      d.attach=1-unlock;
      d.ry=f*(g?-.657:.62)*grip;d.rx=(i<3?.19:-.19)*grip;
      d.rz=(i%2?-1:1)*.071*grip;
      d.w=mix(d.sw,D.w,.819*lateral+.181*vertical)*(1-.018*lock);
      d.h=mix(d.sh,D.h,.884*vertical+.116*lateral)*(1-.018*lock);
      d.ink=1-ramp(.756,.969,u);d.alpha=ramp(.034,.566,s.entry);d.u=u;dock(d,t,.754+delay);
    }
  };
  return {direct,pose(s,d){
    d.side=abs(d.dest.x)>2?Math.sign(d.dest.x):d.i%2?1:-1;
    d.order=d.i/Math.max(1,count-1);
    d.bend=d.ink=d.tear=d.split=d.shear=d.attach=d.rx=d.ry=d.rz=0;
    d.mounted=false;
    sample[style](s,d);
    // A table row can be 30 times as wide as the plate which carries it.
    // Unfold the full width only as the carrier reaches the correct row.
    if(d.dest.wallImage&&d.dest.w>3*d.dest.h){
      // The television is a continuous curved surface. A list row may
      // change aspect only after its channel has lifted away from the tube.
      const freed=style==='revival'?ramp(.14,.32,d.u):1;
      const close=1-freed*(1-ramp(.51,.978,d.u));
      d.w=mix(Math.min(d.w,Math.max(U*.87,d.h*d.dest.faceRatio)),d.w,close);
      d.h=mix(Math.min(d.h,d.w/d.dest.faceRatio),d.h,close);
    }
  }};
};
