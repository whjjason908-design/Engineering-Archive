'use strict';
window.createAbyss=function createAbyss(input){
const {canvas,gl,landings}=input,stage=canvas,T=window.THREE;
const {sin,cos,PI,abs,sqrt}=Math, TAU=2*PI;
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const mix=(a,b,v)=>a+(b-a)*v;
const smooth=x=>x*x*(3-2*x);
const ramp=(a,b,x)=>smooth(clamp((x-a)/(b-a)));
const ease=x=>x<.5?4*x*x*x:1-(-2*x+2)**3*.5;
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
const appearance=matchMedia('(prefers-color-scheme: light)');
const conf={strength:1,bubbles:1,parallax:true};
let seed=37851;
function random(){seed=(seed*16807)%2147483647;return (seed-1)/2147483646}
const fullscreenVS=`
  varying vec2 vUV;
  void main(){vUV=uv;gl_Position=vec4(position.xy,0.,1.);}
`;
// A periodic wave surface concentrates light as the refracted footprint shrinks.
// Overlapping patches add light to the same texel, including at the tile seams.
const waveVS=`
  uniform float tm;
  varying vec2 st;
  varying vec2 flux;
  vec2 swell(vec2 p,vec2 k,float s,float phase){
    return normalize(k)*cos(6.283185*dot(k,p)+s*tm+phase);
  }
  void main(){
    // Overscan the periodic domain once instead of issuing nine tile draws.
    vec2 p=uv*1.20-.10;
    st=p;
    vec2 bend=.025*swell(p,vec2(2.,3.),.29,1.3)
             +.019*swell(p,vec2(-4.,1.),.42,4.2)
             +.015*swell(p,vec2(3.,-5.),-.39,1.1)
             +.012*swell(p,vec2(5.,6.),.64,4.7)
             +.009*swell(p,vec2(-7.,5.),.47,0.)
             +.007*swell(p,vec2(8.,-3.),-.31,1.)
             +.004*swell(p,vec2(9.,11.),.54,3.)
             +.003*swell(p,vec2(-12.,-7.),.66,3.1);
    flux=p+bend;
    gl_Position=vec4(flux*2.-1.,0.,1.);
  }
`;
const waveFS=`
  varying vec2 st;
  varying vec2 flux;
  void main(){
    vec2 dx=dFdx(st),dy=dFdy(st);
    float intensity=abs(dx.x*dy.y-dx.y*dy.x)*512.*512.;
    float a=clamp(.118*intensity,0.,.9);
    gl_FragColor=vec4(vec3(a),1.);
  }
`;
const shared=`
  uniform float tm,day,progress,aspect,level,energy;
  uniform vec2 mouse,res,origin;
  uniform sampler2D lightMap;
  // Finite wave packets. Attenuation is measured in screen heights so
  // an impulse remains circular on a 21:9 wall and in portrait orientation.
  uniform vec4 waves[3];
  vec3 pressure(vec2 uv){
    vec3 v=vec3(0.);
    if(waves[0].w<.001)return v;
    for(int i=0;i<3;i++){
      if(i>0&&level<.5)break;
      vec4 r=waves[i];
      if(r.w<.001)continue;
      vec2 d=(uv-r.xy)*vec2(aspect,1.);
      float radius=length(d);
      float a=radius-.031-r.z*.272;
      float envelope=exp(-a*a*184.)*r.w;
      float phase=158.*a;
      v.xy+=d/max(.013,radius)*sin(phase)*envelope;
      v.z+=pow(.5+.5*cos(phase),10.)*envelope;
    }
    return v;
  }
  float sat(float x){return clamp(x,0.,1.);}
  float hash(vec2 p){
    vec3 p3=fract(vec3(p.xyx)*.1031);
    p3+=dot(p3,p3.yzx+33.33);
    return fract((p3.x+p3.y)*p3.z);
  }
  float noise(vec2 p){
    vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
               mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
  }
  vec3 prism(vec2 p){
    vec2 rd=vec2(.0015,.0008);
    float a=texture2D(lightMap,p).r;
    return vec3(texture2D(lightMap,p+rd).r,a,texture2D(lightMap,p-rd).r);
  }
`;
const seaFS=shared+`
  varying vec2 vUV;
  uniform float floorY;
  uniform float cubeSize;
  void main(){
    vec2 uv=vUV;
    vec2 p=(uv-.5)*vec2(aspect,1.);
    float y=uv.y;
    float z=1.-y;
    float time=tm*.07;
    float spot=exp(-1.75*pow(abs(p.x+.08),2.));
    float rim=exp(-2.5*dot(p,p));
    float up=pow(y,2.);
    float tilt=(p.x+.22+mouse.x*.026)/(1.+z*.95);
    float r1=noise(vec2(tilt*17.+time, time*.36))*.6
            +noise(vec2(tilt*43.-time*.7,3.+time*.45))*.34
            +noise(vec2(tilt*117.+time,8.-time*.46))*.16;
    float r2=pow(r1,3.)*exp(-z*3.1);
    float shaft=spot*r2;
    float lens=exp(-4.*abs(p.x+.12)-z*5.3);
    vec3 deep=vec3(.003,.025,.090)+vec3(.004,.055,.13)*rim+vec3(.01,.095,.16)*spot*up;
    deep+=vec3(.012,.21,.28)*spot*up*up;
    deep+=vec3(.04,.41,.48)*shaft*2.5+vec3(.14,.49,.47)*lens*.67;
    deep+=vec3(.015,.085,.14)*spot*exp(-12.*abs(y-.52));
    vec2 surface=vec2(.48+p.x*.51/(.32+z*3.8), .38/(.18+z*3.45)+time*.4);
    surface+=.026*vec2(sin(surface.y*24.+tm*.6),sin(surface.x*20.-tm*.4));
    vec3 surf=prism(surface)*vec3(.47,.88,1.);
    deep+=surf*(.3+.7*spot)*exp(-z*22.)*1.28;
    vec3 shallow=vec3(.51,.764,.895)+vec3(.25,.14,.055)*rim+vec3(.072,.076,.054)*y;
    shallow+=surf*.24*exp(-z*14.)+shaft*vec3(.35,.24,.18);
    vec3 col=mix(deep,shallow,day);
    float fy=max(.018,floorY-y+.16);
    vec2 ground=vec2(p.x/(.55+fy*4.)+time*.11,.23/(.3+fy*3.6)+time*.26);
    vec3 caustic=prism(ground)*vec3(.13,.76,1.);
    float nearFloor=1.-smoothstep(floorY-.08,floorY+.10,y);
    vec2 d=vec2(p.x,(y-floorY)*4.5)/max(.1,cubeSize);
    float dist=length(d);
    float glow=exp(-dist*dist*1.08);
    float shadow=exp(-dist*dist*3.6);
    float wave=sin(45.*dist-2.3*tm+1.4*sin(d.x*7.+tm)+5.*noise(3.*d+time));
    float wakes=pow(.5+.5*wave,5.)*.22*exp(-dist*1.3)*smoothstep(.2,.66,dist);
    vec3 stream=pressure(uv);
    col+=vec3(.117,.704,.992)*stream.z*.71;
    float ripple=length((uv-mouse)*vec2(aspect,1.));
    col+=vec3(.081,.212,.236)*exp(-10.*ripple)*pow(.5+.5*cos(78.*ripple-3.*tm),7.);
    float wake2=pow(.5+.5*cos(dist*30.-max(0.,progress-.54)*62.),9.)*sin(progress*3.14159);
    float activity=1.-smoothstep(.46,.98,progress);
    col+=mix(vec3(.003,.073,.13),vec3(-.05,-.021,.004),day)*(1.-smoothstep(.0,.22,y));
    col+=caustic*(.18+.52*glow)*nearFloor*(.48+.52*activity)*mix(1.,.65,day);
    col+=mix(vec3(.03,.44,.68),vec3(.1,.15,.27),day)*(glow*.52+wakes+wake2*.18*glow)*activity;
    col-=mix(vec3(.01,.135,.19),vec3(.17,.16,.065),day)*shadow*activity;
    col+=vec3(.07,.21,.28)*exp(-dist*dist*8.)*activity*(1.-day);
    float vignette=smoothstep(.27,.78,length((uv-.5)*vec2(.95,1.05)));
    col*=1.-vignette*mix(.43,.09,day);
    col=mix(col,mix(vec3(.006,.043,.11),vec3(.69,.88,.95),day),progress*.32);
    col+=(hash(gl_FragCoord.xy)-.5)*.012;
    gl_FragColor=vec4(col,1.);
  }
`;
const panelVS=`
  uniform vec3 dims;
  uniform float tm,swirl,spread,face,progress;
  varying vec3 nW,worldPos,localN;
  varying vec2 faceUV;
  varying float edge;
  void main(){
    // Concentrate surface samples around each radius for a curved, polished edge.
    vec3 halfDim=dims*.5;
    vec3 r=sin(position*1.5707963)*halfDim;
    float thick=halfDim.z;
    float bevel=thick*.72;
    float corner=min(dims.y*.07,dims.x*.055);
    vec2 v=abs(r.xy)-(halfDim.xy-corner);
    vec2 dir=normalize(max(v,vec2(.00001)))*sign(r.xy);
    float sdf=length(max(v,0.))+min(max(v.x,v.y),0.)-corner;
    vec2 n=normalize(max(vec2(sdf+bevel,abs(r.z)-thick+bevel),vec2(.00001)));
    vec2 perimeter=min(abs(r.xy),halfDim.xy-corner)*sign(r.xy)+dir*(corner-bevel+bevel*n.x);
    vec3 pos=vec3(sdf>-bevel?perimeter:r.xy,sign(r.z)*min(abs(r.z),thick-bevel+bevel*n.y));
    localN=vec3(dir*n.x,sign(r.z)*n.y);
    faceUV=pos.xy/dims.xy+.5;
    float arg=(faceUV.x-.5)*4.2+faceUV.y*2.+progress*11.+face*.5;
    float wave=sin(arg)*swirl*.065;
    pos.z+=dims.x*wave;
    vec2 grad=vec2(4.2,2.*dims.x/dims.y)*cos(arg)*swirl*.065;
    vec3 normalHere=normalize(localN-vec3(grad*localN.z,0.));
    nW=normalize(mat3(modelMatrix)*normalHere);
    worldPos=(modelMatrix*vec4(pos,1.)).xyz;
    edge=-sdf/dims.y;
    gl_Position=projectionMatrix*viewMatrix*vec4(worldPos,1.);
  }
`;
const panelFS=shared+`
  uniform sampler2D ocean,etch,record,wallPhoto;
  uniform float handoff;
  uniform float face,spread,swirl,card,highlight,opacity,back,hovered,exposed,tileRatio;
  uniform vec4 aperture;
  uniform vec2 nativeSize;
  varying vec3 nW,worldPos,localN;
  varying vec2 faceUV;
  varying float edge;
  vec3 sceneRay(vec2 screen,vec2 bend){
    vec2 q=screen+bend;
    float split=.062+swirl*.09;
    vec3 c=texture2D(ocean,q).rgb;
    if(level>.5){
      c.r=texture2D(ocean,q+bend*split).r;
      c.b=texture2D(ocean,q-bend*split).b;
    }
    return c;
  }
  vec3 sky(vec3 dir){
    float t=dir.y*.5+.5;
    float sun=pow(max(0.,dot(dir,normalize(vec3(-.4,.83,.49)))),12.);
    float band=pow(1.-abs(sin(dir.y*5.8+dir.x*1.55+.9)),8.);
    float arc=pow(1.-abs(sin(dir.x*3.7+dir.y*.7-.1)),15.);
    vec3 c=mix(vec3(.005,.018,.14),vec3(.078,.7,.95),pow(t,2.5));
    c+=vec3(.45,.95,1.)*band*(.11+.8*t)+vec3(.45,.65,1.)*arc*.62;
    c+=vec3(1.)*sun;
    return c;
  }
  void main(){
    vec3 V=normalize(cameraPosition-worldPos);
    vec2 uv=faceUV;
    vec2 screen=gl_FragCoord.xy/res;
    float side=1.-abs(normalize(localN).z);
    float border=1.-smoothstep(.002,.045,edge);
    float thin=1.-smoothstep(.0,.009,edge);
    float lip=1.-smoothstep(.0008,.0035,abs(edge-.022));
    float bevel=smoothstep(.03,.9,side);
    vec3 N=normalize(nW);
    vec2 flow=vec2(uv.x+uv.y*.43,uv.y-uv.x*.25);
    vec2 ripple=vec2(sin(13.*flow.x+tm*.81+face)+.52*sin(18.*flow.y-tm*.91),
                     cos(10.*flow.y-tm*.68-face)+.55*sin(21.*flow.x+tm*.51));
    float dist=length((screen-mouse)*vec2(aspect,1.));
    vec3 stream=pressure(screen);
    float touch=exp(-8.*dist);
    ripple+=stream.xy*1.731;
    ripple+=vec2(sin(dist*44.-tm*3.))*touch*.83;
    N=normalize(N+vec3(ripple*(.012+.04*swirl)*(1.-card),0.));
    float NV=abs(dot(N,V));
    float fres=pow(1.-NV,3.);
    vec3 R=reflect(-V,N);
    vec3 through=refract(-V,N,.73);
    vec2 bend=(through.xy+V.xy)*(.135+.16*border)+ripple*.008;
    bend.x/=aspect;
    vec3 transmitted=sceneRay(screen,bend);
    vec3 env=sky(R);
    vec3 ice=vec3(.12,.85,1.);
    vec3 indigo=vec3(.035,.19,.61);
    float top=clamp(N.y*.85+.18,0.,1.);
    float lamp=exp(-9.*abs(dot(R,vec3(.51,.75,.18))-.11));
    float flash=pow(sat(dot(R,normalize(vec3(-.72,.64,.28)))),22.);
    vec3 ca=prism(worldPos.xy/max(1.,origin.x)+ripple*.011+vec2(.021*tm,face*.13));
    vec3 tint=mix(indigo,ice,top*.83+.09);
    vec3 glass=transmitted*mix(vec3(.58,.79,.91),vec3(.34,.66,.89),day);
    glass+=.115*tint+env*(.07+.39*fres)+ice*.025;
    glass+=vec3(.105,.43,.54)*ca*(.52+top*.52+border*.25);
    glass+=ice*(.16*lamp+.44*flash+touch*.16)*(.55+top);
    glass+=vec3(.086,.055,.315)*smoothstep(.0,.8,-N.y+N.x*.58)*(.33+uv.y*.71);
    float glimmer=uv.x-.62*uv.y+R.x*.36+R.z*.31+.105*sin(tm*.66);
    float glaze=smoothstep(-.13,.10,glimmer)*(1.-smoothstep(.105,.38,glimmer));
    glass+=vec3(.39,.76,1.)*glaze*(.08+.09*top);
    float glint=pow(.5+.5*cos(9.*uv.x+6.*uv.y-tm*.7+face),8.);
    float filament=pow(.5+.5*cos(21.*uv.x-16.*uv.y+tm*.93),6.);
    vec3 rim=mix(ice,vec3(.84,.95,1.),.4+.36*glint);
    vec3 fringe=mix(vec3(.17,.83,1.),vec3(.61,.4,1.),sat(.5*R.x-.6*R.y));
    glass=mix(glass,glass*.28+env*.48+fringe*.18,bevel);
    glass+=rim*(thin*.42+border*(.065+.23*glint)+lip*.34);
    glass+=fringe*border*filament*.28;
    glass+=vec3(.69,.88,1.)*pow(1.-abs(NV-.44),17.)*border*.51;
    glass=mix(glass,glass*.61+transmitted*vec3(.27,.26,.295),back);
    glass*=mix(vec3(1.),vec3(.85,.84,.94),day);
    vec4 stamp=texture2D(etch,uv);
    float sideMask=smoothstep(.1,.85,abs(localN.z));
    // A cyanotype floats just below the front polish. Use the actual
    // photographic aperture of this card until the pane faces the reader.
    vec2 apertureSize=max(aperture.zw-aperture.xy,vec2(.008));
    float nativeRatio=nativeSize.x/nativeSize.y;
    float crop=tileRatio/nativeRatio*apertureSize.y/apertureSize.x;
    vec2 imageCoord=(uv-.5+ripple*.005+bend*.136)*vec2(min(1.,crop),min(1.,1./crop));
    vec2 photouv=aperture.xy+apertureSize*clamp(imageCoord*1.22+.5,.0,1.);
    vec3 photograph=texture2D(record,photouv).rgb;
    float lum=dot(photograph,vec3(.27,.624,.106));
    vec3 printInk=mix(vec3(.003,.049,.184),vec3(.767,.963,1.),lum*lum*.64+lum*.36);
    float caseEdge=max(abs(uv.x-.5),abs(uv.y-.5));
    float windowMask=(1.-smoothstep(.404,.414,caseEdge))*sideMask;
    float emulsion=exposed*(1.-back*.93);
    glass=mix(glass,glass*.28+mix(printInk,photograph,.35)*.92,windowMask*emulsion);
    glass+=vec3(.29,.71,1.)*(1.-smoothstep(.001,.004,abs(caseEdge-.422)))*emulsion*sideMask;
    float etchPower=(1.-back)*sideMask*(1.-smoothstep(.073,.83,spread))*(1.-exposed*.5);
    glass=mix(glass,stamp.rgb*(.88+.12*glint)+glass*.16,stamp.a*etchPower);
    vec2 ratioFix=vec2(min(1.,tileRatio/nativeRatio),min(1.,nativeRatio/tileRatio));
    vec2 dry=(uv-.5)*ratioFix+.5;
    vec2 liquid=ripple*(1.-card)*.013;
    vec4 image=texture2D(record,clamp(dry+liquid,.0,1.));
    vec3 tile=image.rgb;
    float reveal=card*1.56-uv.x*.28-uv.y*.68-.036*sin(uv.x*9.+tm*3.);
    float sweep=pow(sat(1.-abs(reveal-.24)*4.),5.);
    tile+=vec3(.31,.8,1.)*(sweep*.28+hovered*(.021+touch*.193));
    tile=mix(tile,glass,.013+.114*border);
    tile+=rim*(.44*thin+.085*border+.72*hovered*border);
    vec3 result=mix(glass,tile,smoothstep(-.04,.5,reveal)*sideMask);
    result+=ice*sweep*.48*sideMask;
    result+=vec3(.35,.78,.92)*highlight*border;
    result+=vec3(.339,.755,1.)*stream.z*.537*(1.-.685*card);
    if(handoff>0.){
      vec2 size=vec2(textureSize(wallPhoto,0));
      float fit=tileRatio*size.y/size.x;
      vec2 row=(uv-.5)*vec2(min(1.,fit),min(1.,1./fit))+.5;
      result=mix(result,texture2D(wallPhoto,row).rgb,
        smoothstep(-.006,.006,handoff*1.134-.009-uv.x-.107*uv.y));
    }
    gl_FragColor=vec4(result,opacity);
  }
`;
const pointsVS=`
  uniform float tm,aspect,progress,dpr,energy;
  uniform vec2 mouse,origin;
  attribute vec4 data;
  varying float kind,alpha,phase;
  void main(){
    kind=data.x;phase=data.y;
    float z=position.z;
    float time=tm*data.z;
    vec2 q=vec2(position.x,fract(position.y+time)-.5);
    q.x+=.014*sin(phase+q.y*12.+tm*.36)+.009*sin(q.y*7.+tm*.47);
    vec2 rad=normalize(q+vec2(.001));
    float u=sin(progress*3.141593);
    q+=rad*u*exp(-length(q)*3.)*.18;
    vec2 local=q-(mouse-.5);
    q+=normalize(local+.0001)*.04*exp(-13.*length(local));
    q+=u*.024*vec2(sin(phase+q.y*5.+tm*.72),cos(phase+q.x*8.-tm*.64));
    q+=vec2((mouse.x-.5)*.024,(mouse.y-.5)*.012)*z;
    alpha=(.51+.29*sin(phase+tm*.87)+.2*z)*(1.-smoothstep(.41,.505,abs(q.y)));
    alpha*=1.-.68*progress;
    gl_Position=vec4(q*2.,0.,1.);
    gl_PointSize=dpr*data.w*(1.+.12*sin(phase+tm*.43));
  }
`;
const pointsFS=`
  varying float alpha,kind,phase;
  uniform float day;
  void main(){
    vec2 p=(gl_PointCoord-.5)*2.;
    p.x*=.94;p.y*=1.04;
    float d=length(p);if(d>=1.)discard;
    float a=exp(-d*d*5.)*.89;
    vec3 col=vec3(.53,.91,1.);
    if(kind>.5){
      float rim=smoothstep(.58,.87,d)*(1.-smoothstep(.87,1.,d));
      float glint=exp(-35.*dot(p+vec2(.36,.52),p+vec2(.36,.52)));
      float low=exp(-14.*dot(p-vec2(.27,.56),p-vec2(.27,.56)));
      a=rim*(.27+.5*abs(p.y))+.98*glint+.51*low+.04;
      col=vec3(.28,.85,1.)+vec3(.61,.36,.15)*(glint+rim*.5);
    }
    gl_FragColor=vec4(mix(col,vec3(.02,.57,.94),day*.88),a*alpha);
  }
`;
const copyFS=`varying vec2 vUV; uniform sampler2D src;
  void main(){gl_FragColor=texture2D(src,vUV);}`;
const blurFS=`
  varying vec2 vUV;uniform sampler2D src;uniform vec2 stepSize;uniform float pick;
  vec3 tap(float i){
    vec3 c=texture2D(src,vUV+stepSize*i).rgb;
    return mix(c,c*smoothstep(.59,.93,dot(c,vec3(.27,.54,.19))),pick);
  }
  void main(){
    vec3 rgb=tap(0.)*.227027+(tap(1.384615)+tap(-1.384615))*.316216
             +(tap(3.230769)+tap(-3.230769))*.07027;
    gl_FragColor=vec4(rgb,1.);
  }
`;
const finishFS=`
  varying vec2 vUV;uniform sampler2D src,bloom;uniform float glow;
  void main(){
    vec3 c=texture2D(src,vUV).rgb;
    c+=texture2D(bloom,vUV).rgb*glow;
    gl_FragColor=vec4(c,1.);
  }
`;
const records=[
  ['海床地形掃描','BATHYMETRY','CSV','#4de6ff','#165ba8','01'],
  ['水下聲波頻譜','HYDROPHONE','WAV','#bdb4ff','#6145ec','02'],
  ['洋流速度場','CURRENT FIELD','PNG','#50f8c4','#027e8f','03'],
  ['深海溫度剖面','THERMOCLINE','XLSX','#ffab88','#be467f','04'],
  ['浮游生物分布','PLANKTON','TIFF','#85c0ff','#364cf0','05'],
  ['潮汐觀測紀錄','TIDAL CYCLE','PDF','#ffdc94','#db753c','06']
];
const logoPath='M9 2h27l-2 7H15l-1.5 6H30l-2 7H11.6L10 29h18l-4 7H0ZM26 36 47 2h12l8 34h-9l-1.4-7H40l-4 7zm18-14h11l-2.7-13Z';
const logo=new Path2D(logoPath);
const makeCanvas=(w,h)=>{
  const c=document.createElement('canvas');c.width=w;c.height=h;return c.getContext('2d');
};
const mono='Consolas,"SF Mono",monospace';
const han='"Microsoft JhengHei UI","Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif';
function line(g,x1,y1,x2,y2){
  g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.stroke();
}
function label(g,str,x,y,size,color='#ffffff',align='left',font=mono,bold=500){
  g.font=bold+' '+size+'px '+font;g.textAlign=align;g.fillStyle=color;g.fillText(str,x,y);
}
function drawStamp(i){
  const g=makeCanvas(768,768),ink='#e4feff',muted='#b7f6ff';
  g.strokeStyle=muted;g.lineWidth=2;g.globalAlpha=.58;
  g.beginPath();g.roundRect(49,49,670,670,17);g.stroke();
  for(const x of [73,695])for(const y of [73,695]){
    line(g,x-8,y,x+8,y);line(g,x,y-8,x,y+8);
  }
  for(let j=0;j<23;j++){
    const x=175+j*19;line(g,x,56,x,j%5?64:72);
  }
  g.globalAlpha=.86;
  label(g,'EA   /   '+records[i][5],100,121,24,ink);
  g.fillStyle=ink;
  for(let j=0;j<7;j++){
    g.save();g.translate(572+j*14,102);g.transform(1,0,-.38,1,0,0);g.fillRect(0,0,7,21);g.restore();
  }
  if(i===0 || i===5){
    g.globalAlpha=.96;
    g.save();g.translate(194,250);g.scale(5.7,5.7);g.fill(logo,'evenodd');g.restore();
    label(g,'E N G I N E E R I N G    A R C H I V E',384,509,19,ink,'center',mono,600);
  }else if(i===2 || i===4){
    g.save();g.translate(384,384);
    g.lineWidth=2;
    for(let j=0;j<120;j++){
      g.rotate(TAU/120);g.globalAlpha=j%5?.4:.86;
      line(g,200,0,j%10?j%5?211:220:230,0);
    }
    for(const r of [113,146,186]){
      g.globalAlpha=.37;g.beginPath();g.arc(0,0,r,0,TAU);g.stroke();
    }
    g.globalAlpha=.98;g.lineWidth=6;g.beginPath();g.arc(0,0,173,-1.56,1.87);g.stroke();
    g.lineWidth=2;line(g,0,-241,0,-131);line(g,0,131,0,241);
    for(let j=-3;j<=3;j++){
      const h=14+abs(cos(j*1.12))*34;
      g.lineWidth=8;line(g,j*17,-h,j*17,h);
    }
    g.restore();
  }else{
    g.globalAlpha=.76;
    for(let j=0;j<35;j++){
      g.beginPath();
      for(let k=0;k<=120;k++){
        let a=k/120*TAU,r=34+j*5+13*sin(4*a+j*.15)+17*cos(a*2-j*.1);
        g.lineTo(384+r*cos(a)*1.18,381+r*sin(a));
      }
      g.closePath();g.stroke();
    }
  }
  g.globalAlpha=.82;
  label(g,'ABYSSAL  /  '+input.total,99,665,22,muted);
  let x=493;
  while(x<669){let w=1+Math.floor(random()*5);g.fillRect(x,637,w,28);x+=w+2+random()*2}
  return g.canvas;
}

const marks=records.map((_,i)=>drawStamp(i)),recordImages=marks.map((m,i)=>input.images[i]||makeCanvas(1,1).canvas);
// Six currents emerge from a common spherical volume, then follow the actual
// positions of the opening panes. Their trajectories are also valid in reverse.
const currentVS=`
  uniform vec3 destinations[6];
  uniform float tm,progress,cubeSize,aspect,dpr,gather;
  uniform vec2 res;
  attribute vec3 strand;
  varying vec3 rgb;
  varying float alpha;
  void main(){
    int i=int(strand.x);
    float seed=position.z;
    float arc=strand.y;
    float band=strand.z;
    float time=tm*.27+progress*3.8;
    float grow=smoothstep(.092,.325,progress);
    float release=smoothstep(.33+.092*arc,.594+.128*arc,progress);
    float radius=cubeSize*(.095+.115*grow)*(1.-release*.73);
    float u=position.x+sin(time*1.56+arc*6.28)*.23+band*.57+time*1.47;
    float v=position.y+.49*cos(3.*u+time*1.81+band)+.15*sin(6.*u-time);
    vec3 shell=vec3(cos(u)*cos(v),sin(v),sin(u)*cos(v));
    float r=.85+seed*.2+.135*sin(3.*v-2.*time)+.061*cos(5.*u-time*4.);
    vec3 start=shell*radius*r;
    vec3 end=destinations[i];
    vec3 dir=normalize(end+vec3(.0001));
    vec3 perp=normalize(vec3(dir.y,-dir.x,.001));
    vec3 q=start+end*release;
    float twist=gather*sin(progress*3.14159)*(1.-release)*2.4;
    q.xy=mat2(cos(twist),sin(twist),-sin(twist),cos(twist))*q.xy;
    q.y+=sin(3.14159*release)*(.051-.18*gather);
    q+=perp*(.061+.022*cos(arc*5.+time))*sin(3.14159*release);
    q.y+=sin(time*3.+u)*.014;
    q.xy/=max(.4,1.-q.z/1.866);
    gl_Position=vec4(q.x*2./aspect,q.y*2.,0.,1.);
    float twinkle=.57+.43*sin(seed*65.+tm*1.9+u*4.);
    float dotSize=.86+pow(seed,6.)*3.9;
    gl_PointSize=max(1.,dotSize*dpr*mix(.64,1.,grow));
    rgb=mix(vec3(.105,.67,1.),vec3(.63,1.,1.),twinkle);
    rgb=mix(rgb,vec3(.62,.43,1.),band*.46);
    float fade=smoothstep(.05,.26,progress)*(1.-smoothstep(.56,.755,progress));
    alpha=(.21+.67*twinkle)*fade*(1.-.84*release);
  }
`;
const currentFS=`
  uniform float day;
  varying vec3 rgb;
  varying float alpha;
  void main(){
    vec2 off=gl_PointCoord-.5;
    float rad=dot(off,off)*4.;
    if(rad>1.)discard;
    gl_FragColor=vec4(mix(rgb,rgb*vec3(.12,.49,.91),day),alpha*exp(-rad*2.75));
  }
`;
function currentGeometry(){
  const p=[],s=[];
  for(let i=0;i<530;i++)for(let face=0;face<6;face++){
    const x=random(),a=TAU*x;
    const thickness=(random()-.5)*.205;
    const latitude=sin(a*2+face*1.047)*.84+thickness;
    p.push(a,latitude,random());
    s.push(face,x,face/6);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3));
  geo.setAttribute('strand',new T.Float32BufferAttribute(s,3));
  return geo;
}
const state={
  t:0,clock:0,entry:reduceMotion.matches?1:0,playing:false,dir:1,loop:false,hold:0,speed:1,day:false,
  quality:'high',mode:'auto',pitch:0,yaw:0,zoom:1,aimPitch:0,aimYaw:0,aimZoom:1,
  pointerX:.5,pointerY:.5,targetX:.5,targetY:.5,focus:-1,selection:0,zoomIn:0,
  previous:-1,flip:1,sign:1,over:-1,risen:[0,0,0,0,0,0]
};
let width=1,height=1,ratio=1,renderer=null,sceneScale=1,floorLine=.12;
let frameStats={draws:0,triangles:0,points:0};
const V3=T.Vector3,Q=T.Quaternion;
const rot=(x,y,z)=>new Q().setFromEuler(new T.Euler(x,y,z,'XYZ'));
const faceRot=[rot(0,0,0),rot(-PI/2,0,0),rot(0,PI/2,0),rot(0,-PI/2,0),rot(PI/2,0,0),rot(0,PI,0)];
const faces=faceRot.map((rotation,i)=>({
  i,rotation,normal:new V3(0,0,1).applyQuaternion(rotation),
  pos:new V3(),quat:new Q(),dim:new V3(),visible:true,alpha:1,lean:0,card:0,swirl:0,spread:0
}));
const camera=new T.PerspectiveCamera(30,1,.1,10000);
// Reuse temporary vectors between panels. Only the destination faces retain a pose.
const viewDir=new V3(),toEye=new V3(),goal=new V3(),identity=new Q();
const orientation=new Q(),poseAngle=new T.Euler(),turn=new Q();
const rotation=(x,y,z)=>turn.setFromEuler(poseAngle.set(x,y,z));
function fit(){
  width=Math.max(1,stage.clientWidth);height=Math.max(1,stage.clientHeight);
  camera.aspect=width/height;
  camera.position.z=height/(2*Math.tan(camera.fov*PI/360));
  camera.far=Math.max(3000,camera.position.z*3);
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
  ratio=Math.min(devicePixelRatio||1.0, state.quality==='high'?2:state.quality==='mid'?1.1:width*height<260000?1:.8,
    Math.sqrt((state.quality==='high'?3650000:state.quality==='mid'?1500000:670000)/(width*height)));
  if(renderer)renderer.resize();
}

// Three short-lived wakes per scene. Reuse both the shader vectors and
// CPU storage, including during a high-frequency stylus gesture.
const wavePackets=Array.from({length:3},()=>new T.Vector4(0,0,0,0));
const ripples=Array.from({length:3},()=>({x:0,y:0,t:-10,p:0}));
let lastDown=false,previousT=0;
function stir(s){
  const g=s.grasp,v=ripples[0];
  const held=!!g?.hold;
  if(held||lastDown||s.reading&&s.t>0&&previousT===0){
    const x=g?g.x/width:s.pointerX,y=g?1-g.y/height:s.pointerY;
    const delta=Math.hypot((x-v.x)*width/height,y-v.y);
    if(held!==lastDown||s.clock-v.t>.176&&delta>.012||delta>.067||!held&&previousT===0){
      const r=ripples.pop();
      r.x=x;r.y=y;r.t=s.clock;
      r.p=held?.78+Math.min(.48,delta*6):1.25;
      ripples.unshift(r);
    }
  }
  previousT=s.t;lastDown=held;
  for(let i=0;i<3;i++){
    const r=ripples[i],t=Math.max(0,s.clock-r.t);
    wavePackets[i].set(r.x,r.y,t,r.p*(1-ramp(.033,1.365,t))*(1-(s.port?.amount||0)));
  }
}
function makeRenderer(gl){
  const r=new T.WebGLRenderer({canvas,context:gl,alpha:false,antialias:false,powerPreference:'high-performance'});
  r.autoClear=false;r.info.autoReset=false;r.setClearColor(0x000000,1);
  const camera2D=new T.Camera();
  const uniform=value=>({value});
  const makeUniforms=values=>Object.fromEntries(Object.entries(values).map(([k,v])=>[k,uniform(v)]));
  const target=(depth=false)=>new T.WebGLRenderTarget(2,2,{depthBuffer:depth,stencilBuffer:false});
  const field=new T.WebGLRenderTarget(512,512,{depthBuffer:false,stencilBuffer:false,generateMipmaps:true,
    minFilter:T.LinearMipmapLinearFilter,wrapS:T.RepeatWrapping,wrapT:T.RepeatWrapping});
  const ocean=target(),rear=target(true),beauty=target(true),ping=target(),pong=target();
  const size=new T.Vector2();
  const common=makeUniforms({
    waves:wavePackets,tm:0,progress:0,gather:0,day:0,mouse:new T.Vector2(),res:size,aspect:1,level:1,
    origin:new T.Vector2(200,1),lightMap:field.texture,energy:1,dpr:1,cubeSize:1,floorY:.14
  });
  function shader(vert,frag,extra={},options={}){
    return new T.ShaderMaterial({uniforms:{...common,...makeUniforms(extra)},vertexShader:vert,fragmentShader:frag,
      depthTest:false,depthWrite:false,...options});
  }
  const quad=new T.PlaneGeometry(2,2);
  function pass(frag,extra){
    const mesh=new T.Mesh(quad,shader(fullscreenVS,frag,extra));mesh.frustumCulled=false;return mesh;
  }
  const water=pass(seaFS),blit=pass(copyFS,{src:null});
  const blur=pass(blurFS,{src:null,stepSize:new T.Vector2(),pick:1});
  const finish=pass(finishFS,{src:beauty.texture,bloom:pong.texture,glow:0});
  const waveMeshes=[84,138,192].map(n=>new T.PlaneGeometry(1,1,n,n));
  const tile=new T.Mesh(waveMeshes[2],shader(waveVS,waveFS,{},
    {transparent:true,blending:T.AdditiveBlending,side:T.DoubleSide,forceSinglePass:true}));
  tile.frustumCulled=false;
  const partGeo=new T.BufferGeometry(),xyz=[],data=[];
  for(let k=0;k<430;k++){
    const z=random(),bubble=k%10===0;
    xyz.push(random()-.5,random(),z);
    data.push(+bubble,random()*TAU,(.011+random()*.019)*(bubble?2.05:1),bubble?4+z*z*15:1+z*z*4);
  }
  partGeo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  partGeo.setAttribute('data',new T.Float32BufferAttribute(data,4));
  const particles=new T.Points(partGeo,shader(pointsVS,pointsFS,{}, {transparent:true,blending:T.AdditiveBlending}));
  particles.frustumCulled=false;
  const slabs=[22,34,52].map(n=>new T.BoxGeometry(2,2,2,n,n,6));
  const slab=slabs[2];
  function texture(c){
    const tex=new T.CanvasTexture(c);
    tex.anisotropy=Math.min(r.capabilities.getMaxAnisotropy(),4);
    tex.minFilter=T.LinearMipmapLinearFilter;
    return tex;
  }
  const panels=faces.map(face=>{
    const obj=new T.Mesh(slab,shader(panelVS,panelFS,{dims:face.dim,face:face.i,swirl:0,spread:0,card:0,
      aperture:new T.Vector4(...(landings[face.i]?.aperture||[0,0,1,1])),
      nativeSize:new T.Vector2(recordImages[face.i].width,recordImages[face.i].height),
      tileRatio:1,exposed:0,wallPhoto:landings[face.i]?.wallImage?texture(landings[face.i].wallImage):null,handoff:0,ocean:null,etch:texture(marks[face.i]),record:null,hovered:0,opacity:1,highlight:0,back:0
    },{transparent:true,depthWrite:true,depthTest:true}));
    obj.frustumCulled=false;return obj;
  });
  const destinations=faces.map(()=>new V3());
  const currents=new T.Points(currentGeometry(),shader(currentVS,currentFS,{destinations},
    {transparent:true,blending:T.AdditiveBlending}));
  currents.frustumCulled=false;
  const oceanScene=new T.Scene(),plateScene=new T.Scene();
  oceanScene.add(water,particles,currents);plateScene.add(blit,...panels);
  function replaceArt(){
    panels.forEach((obj,i)=>{
      const v=obj.material.uniforms.record;
      if(v.value)v.value.dispose();
      v.value=texture(recordImages[i]);
    });
  }
  let lastField=-10,msaa=-1;
  function resize(){
    const detail={low:0,mid:1,high:2}[state.quality];
    tile.geometry=waveMeshes[detail];
    panels.forEach(p=>p.geometry=slabs[detail]);
    r.setPixelRatio(ratio);r.setSize(width,height,false);r.getDrawingBufferSize(size);
    const samples=state.quality==='high'&&r.capabilities.isWebGL2?Math.min(4,r.capabilities.maxSamples):0;
    // The background is refracted by the panes. Keep the final glass, edges,
    // covers and type at native resolution. Only the water has a smaller grid.
    // The rear texture is sampled through the glass, so it doesn't need a
    // second full-size multisample color + depth buffer and resolve.
    if(msaa!==samples){
      beauty.dispose();msaa=beauty.samples=samples;
    }
    const waterScale=state.quality==='high'?
      Math.max(.72,Math.min(1,1.18/ratio,Math.sqrt(1536000/(size.x*size.y)))):1;
    ocean.setSize(Math.max(1,Math.round(size.x*waterScale)),Math.max(1,Math.round(size.y*waterScale)));
    rear.setSize(size.x,size.y);beauty.setSize(size.x,size.y);
    [ping,pong].forEach(o=>o.setSize(Math.max(2,Math.floor(size.x/4)),Math.max(2,Math.floor(size.y/4))));
    // Particle point sizes are specified in the ocean target's device pixels.
    common.dpr.value=ocean.height/height;common.aspect.value=width/height;
  }
  function render(s){
    const low=s.quality==='low';
    r.info.reset();
    common.tm.value=s.clock;common.gather.value=Number(s.gather);
    common.day.value=Number(s.day);common.progress.value=s.t;
    common.level.value=low?0:s.quality==='high'?2:1;
    common.energy.value=conf.strength;
    common.mouse.value.set(s.pointerX,s.pointerY);
    common.origin.value.set(sceneScale*1.9,height);
    common.cubeSize.value=sceneScale/height;common.floorY.value=floorLine;
    if(s.clock-lastField>=(low?.08:s.quality==='mid'?.047:.032) || s.clock<lastField){
      r.setRenderTarget(field);r.clear();
      r.render(tile,camera2D);
      lastField=s.clock;
    }
    r.setRenderTarget(ocean);
    partGeo.setDrawRange(0,Math.round((low?130:390)*conf.bubbles));
    particles.material.blending=s.day?T.NormalBlending:T.AdditiveBlending;
    currents.visible=s.t>.05&&s.t<.755;
    if(currents.visible){
      faces.forEach((f,i)=>destinations[i].copy(f.pos).divideScalar(height));
      currents.geometry.setDrawRange(0,low?768:s.quality==='mid'?1740:3180);
      currents.material.blending=particles.material.blending;
    }
    r.render(oceanScene,camera2D);
    const highlight=Math.pow(sin(PI*s.t),4)*.27;
    function layer(dest,src,back){
      r.setRenderTarget(dest);r.clearDepth();
      blit.material.uniforms.src.value=src.texture;
      panels.forEach(m=>m.visible=false);
      // Three sorts the panels using their actual transformed positions.
      for(const f of faces){
        if(!f.visible||f.facing===back)continue;
        const m=panels[f.i],u=m.material.uniforms;
        m.position.copy(f.pos);m.quaternion.copy(f.quat);
        u.ocean.value=src.texture;u.card.value=f.card;u.hovered.value=f.lean;
        u.swirl.value=f.swirl;u.spread.value=f.spread;u.back.value=+back;u.opacity.value=f.alpha;
        u.handoff.value=f.handoff;u.exposed.value=f.exposed;u.tileRatio.value=f.dim.x/f.dim.y;
        u.highlight.value=highlight;
        m.visible=true;
      }
      r.render(plateScene,camera);
    }
    if(faces.some(f=>f.visible&&!f.facing)){
      layer(rear,ocean,true);layer(beauty,rear,false);
    }else layer(beauty,ocean,false);
    const glow=(low?0:s.day?.05:.32)*conf.strength*(1-ramp(.47,.96,s.t));
    if(glow>.001){
      const u=blur.material.uniforms;
      u.pick.value=1;u.src.value=beauty.texture;u.stepSize.value.set(1.25/ping.width,0);
      r.setRenderTarget(ping);r.render(blur,camera2D);
      u.pick.value=0;u.src.value=ping.texture;u.stepSize.value.set(0,1.25/ping.height);
      r.setRenderTarget(pong);r.render(blur,camera2D);
    }
    finish.material.uniforms.glow.value=glow;
    r.setRenderTarget(null);r.render(finish,camera2D);
    const metrics=r.info.render;
    frameStats={draws:metrics.calls,triangles:metrics.triangles,points:metrics.points};
  }
  function dispose(){
    [ocean,rear,beauty,ping,pong,field,quad,partGeo,currents.geometry,...waveMeshes,...slabs].forEach(o=>o.dispose());
    for(const p of panels){
      p.material.uniforms.etch.value.dispose();
      p.material.uniforms.record.value?.dispose();
      p.material.uniforms.wallPhoto.value?.dispose();
    }
    [tile,water,blit,blur,finish,particles,currents,...panels].forEach(o=>o.material.dispose());
    r.resetState();
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    r.dispose();
  }
  return {resize,replaceArt,render,dispose};
}
function poses(s){
  stir(s);
  const {t,clock,gather:g}=s,e=ramp(0,1,s.entry);
  const press=sin(PI*ramp(0,g?.269:.198,t)),gap=sin(PI*ramp(.033,g?.697:.624,t));
  const base=Math.max(40,Math.min((width-32)/1.98,(height-59)/1.94,485));
  const side=base*(1-.282*ramp(.054,.43,t)-.056*press)*(.81+.19*e);
  const loose=1-ramp(.014,.337,t);
  const q0=orientation.copy(rotation(.37+(s.pitch-.08*s.lookY)*loose-.147*press-.31*(1-e),
    -.60+(s.yaw+.107*s.lookX+.071*sin(clock*.438))*loose+(g?.22:-.177)*press+.84*(1-e),
    -.058*press-.143*(1-e)));
  q0.slerp(rotation(g?.098:.338,g?-.386:-.65,0),ramp(.045,.414,t));
  sceneScale=base;floorLine=clamp(.50-base*.81/height,.10,.30);
  const float=sin(clock*.926)*base*.026;
  const drift=sin(PI*ramp(.033,.751,t));
  const distance=height/(2*Math.tan(camera.fov*PI/360));
  camera.position.set(base*(g?-.123:.084)*drift,base*(g?.126:-.078)*drift,distance-base*(.292*press+.131*drift));
  camera.rotation.z=(g?-.128:.046)*drift;
  camera.updateMatrixWorld();
  for(const f of faces){
    const i=f.i,wait=(g?[.071,.032,.004,.046,.014,.056]:[0,.068,.013,.029,.048,.079])[i];
    const dest=landings[i],bank=i%2?1:-1;
    const end=(g?.784:.792)+wait;
    if(dest)dest.dock=end;
    const path=ramp((g?.173:.212)+wait,end,t),twist=ramp(.143+wait,end-.022,t);
    const motion=sin(path*PI);
    const target=dest?goal.set(dest.x,dest.y,0):goal.set(0,0,-base);
    const dist=side*(.524+.396*gap+.243*(1-e));
    f.pos.copy(f.normal).applyQuaternion(q0).multiplyScalar(dist);
    f.pos.y+=float+base*(-1.089*(1-e)+.123*sin(PI*e));
    f.pos.z-=base*.362*(1-e);
    if(g){
      // An undertow folds all six panes into a clockwise gyre before sealing.
      const a=1.37*motion*(1-path*.287),x=f.pos.x,y=f.pos.y;
      f.pos.x=x*cos(a)-y*sin(a);
      f.pos.y=x*sin(a)+y*cos(a);
      f.pos.lerp(target,path);
      f.pos.x+=motion*base*(.227*sin(i*1.047+path*PI)+.053);
      f.pos.y-=motion*base*(.145+.091*cos(i*1.47+path*TAU));
      f.pos.z+=motion*base*(.41*cos(i*1.047)+.022);
    }else{
      // Free release: opposite faces rise with different inertia, overrun,
      // then settle in their own column under a weak cross-current.
      f.pos.lerp(target,path);
      f.pos.x+=motion*base*(.114*sin(path*PI*1.41+i*.73)+bank*.079);
      f.pos.z+=motion*base*(i<3?.144:-.252);
      f.pos.y+=motion*base*(.047+.065*cos(i*1.12)+.086*sin(path*1.7*PI));
    }
    f.quat.copy(q0).multiply(f.rotation).slerp(identity,twist);
    f.quat.multiply(rotation(motion*(i<3?.218:-.166),motion*(g?-.381:.244)*(1-i%3),
      motion*(g?.516*bank:.183*cos(1.4*i))));
    f.dim.set(mix(side,dest?.w||18,path),mix(side,dest?.h||18,path),mix(side*.055,1,path)).multiplyScalar(1-(g?.221:.147)*motion);
    f.handoff=dest?.wallImage?ramp(.524,.932,path)*(1-s.lift):0;
    if(dest?.wallImage&&dest.w>3*dest.h){
      f.dim.x=mix(Math.min(f.dim.x,Math.max(side,f.dim.y*dest.faceRatio)),f.dim.x,ramp(.518,.973,path));
    }
    f.spread=ramp(.136,.537,t);
    f.swirl=motion*(g?.717:.586);
    // Compact the orbit on portrait and low-height walls, without resizing
    // the incoming wall or changing the final depth of the cards.
    const safe=clamp(Math.min(width,height)*.32/base,.48,1);
    f.pos.y-=base*.062*motion;
    f.dim.multiplyScalar(1-.13*motion*(1.7-safe));
    const px=f.pos.x/width+.5,py=f.pos.y/height+.5;
    f.lean=loose*Math.exp(-14*Math.hypot(s.pointerX-px,s.pointerY-py))*.95;
    // The photograph develops under the glass, before buoyancy takes over.
    // During browsing, the upper current keeps the other faces in motion.
    // All six remain real refracting meshes and share the wall destinations.
    f.exposed=dest?clamp((i===0?.05:.21)+.147*f.lean+.663*ramp(.078,.333,t)):0;
    f.card=ramp((g?.267:.308)+wait,end-.025,t);
    f.alpha=dest?1-ramp(end+.006,end+.07,t):(1-ramp(.167,.487,t))*(1-s.lift);
    if(dest&&s.lift>.001){
      const active=s.hand[i],lift=s.lift;
      const n=landings.length,small=width<height*1.118;
      const angle=(i-s.turn)/n*TAU+.046*sin(clock*.611)-PI*.22;
      const sway=.019*sin(clock*1.063+i*1.67),wave=.021*cos(clock*.816+i*.419);
      const a=active/Math.max(.001,lift);
      const cx=small?0:n===1?-.063:-.166;
      const cy=small?.13:.034;
      const x=small?.278*sin(angle):.216+.138*sin(angle);
      const y=small?-.171+.083*cos(angle):.024+.236*cos(angle);
      const ratio=clamp(dest.faceRatio||dest.w/dest.h,.714,1.535);
      const near=Math.min(width*(small?.603:.348),height*(small?.336:.48)*ratio);
      const far=Math.min(width*(small?.155:.154),height*(small?.108:.211));
      const z=mix(-.115+.079*sin(angle),.437,a)+wave;
      const float=base*.034*sin(clock*1.43+i);
      const target=goal.set(width*(mix(x,cx,a)+sway*.51)+camera.position.x,
        height*mix(y,cy,a)+float+camera.position.y,base*z);
      f.pos.lerp(target,lift);
      const face=rotation(.16*cos(angle)*(1-a)+.024*sin(clock),-.524*sin(angle)*(1-a)-.094*a,
        -.119+.172*cos(angle)*(1-a)+.026*sin(clock*.841+i));
      f.quat.slerp(face,lift);
      f.dim.lerp(goal.set(mix(far,near,a),mix(far,near/ratio,a),base*(.037+.015*a)),lift);
      f.exposed=mix(f.exposed,.895,lift);
      f.lean=mix(f.lean,.833,active);
      f.spread=mix(f.spread,1,lift);
      f.card=mix(f.card,.975,active);
      f.swirl=mix(f.swirl,.138-.105*a,lift);
    }

    if(s.grasp&&!s.grasp.leaf){
      const g=s.grasp,k=g.force,near=g.i===i?1:.26;
      const sink=Math.hypot((g.x/width-px)*width/height,1-g.y/height-py);
      const push=k*(near+.49*Math.exp(-sink*6.81));
      const vortex=PI*(g.dragX-g.dragY)*push;
      f.pos.x+=base*(.371*g.dragX+.137*sin(vortex+i))*push;
      f.pos.y+=base*(-.308*g.dragY+.114*cos(vortex+i+clock*1.4))*push;
      f.pos.z+=base*(.156+near*.244)*push;
      f.quat.multiply(rotation(.126*g.dragY*push,.218*g.dragX*push,-.056*vortex));
      f.lean+=push*.711;
      f.exposed=mix(f.exposed,.92,Math.min(1,push));
    }
    if(s.port){
      const k=s.port.amount,d={i,x:f.pos.x,y:f.pos.y,z:f.pos.z,w:f.dim.x,h:f.dim.y,
        rx:0,ry:0,rz:0,bend:0,ink:0,tear:0,split:0,shear:0,attach:0,alpha:f.alpha};
      window.Living.passage(s,camera,d,base);
      f.alpha=d.alpha;
      if(i===s.choice){
        f.pos.set(d.x,d.y,d.z);f.dim.set(d.w,d.h,mix(f.dim.z,1,k));
        f.quat.slerp(camera.quaternion,k);
        f.card=mix(f.card,1,k);f.swirl*=1-k;f.spread*=1-k;
      }
    }
    if(s.inTransit===i)f.alpha=0;
    f.visible=f.alpha>.002;
    f.facing=viewDir.set(0,0,1).applyQuaternion(f.quat).dot(toEye.subVectors(camera.position,f.pos))>0;
  }
}
const places=window.makePlaces(input,T,camera);
const currents=faces.map(f=>places.grip(null,f.i%landings.length,0,0,0,1,'current'));
state.quality=input.quality;renderer=makeRenderer(gl);fit();renderer.replaceArt();
return {places,centers:faces.map(f=>f.pos),render(s){poses(s);places.begin();for(const f of faces)if(f.facing&&f.visible){
  if(!s.reading&&!s.t&&!s.paused&&!s.idle&&s.entry===1){
    const g=currents[f.i];places.spot(g,f.pos,f.dim.x*.29);
    places.surface(g,f.pos,f.quat,f.dim.x,f.dim.y);
  }
  places.face(f.i,f.pos,f.quat,f.dim.x,f.dim.y);
}renderer.render(s)},resize(s){state.quality=s.quality;fit()},dispose(){renderer.dispose()}};
};
