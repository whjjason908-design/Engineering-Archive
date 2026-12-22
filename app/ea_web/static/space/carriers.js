/* Motion Lab 08 · geometry shared by the scores. The branching shaders are
   compiled once per style. All lighting and clipping here end before real text
   is handed back to the browser. No DOM rasterization library or remote asset. */
'use strict';
window.makeCarriers=function makeCarriers(c,score){
  const {T,unit:U,w,h,root,scene,style,day,mesh,hold,texture,group,flat,basic,graphic,images,landings,
    pi,tau,sin,cos,abs,clamp,ramp,mix,V,quality,camera,object}=c;
  const vertex=`  uniform vec2 dim;
  uniform float bend,shear,clock,bulge;
  uniform vec4 cell;
  varying vec2 coord;
  varying float light;
  void main(){
    coord=uv;
    vec3 p=position;
    light=1.;
    #ifdef SCORE_PAPER
      // Integrate a turning tangent from the pinned edge. The raised corner
      // travels further than the spine. Arc length stays constant along a row.
      float side=sign(bend);
      float q=.5+p.x*side;
      float curve=abs(bend)*(1.13+.31*uv.y);
      if(curve>.0001){
        float a=curve*q;
        p.x=side*(sin(a)/curve-.5);
        p.z=(1.-cos(a))/curve*dim.x+.04*bend*dim.y*sin(3.14159*uv.y)*q;
        light=.71+.29*cos(a)+.18*sin(a*2.6-.44)*abs(bend);
      }
    #elif defined(SCORE_DRAGON)
      float a=abs(bend)*1.11;
      if(a>.0001){
        float roll=sin(uv.x*3.141593);
        float sweep=uv.y-.5;
        p.z+=bend*dim.y*(.21*roll-.26*sweep*sweep+.085*sin(6.28*uv.x+3.*uv.y));
        p.x*=1.-.087*a*roll;
        p.y-=a*.049*roll;
        light=1.-.114*a*(1.-roll)+.081*bend*sin(3.14*uv.x+uv.y);
      }
    #elif defined(SCORE_STANDARD)
      float a=abs(bend)*1.28;
      if(a>.0001){
        float curve=a*(uv.y-.76);
        p.y=.26+sin(curve)/a;
        p.z=sign(bend)*(1.-cos(curve))*dim.y/a;
        light=.79+.21*cos(curve)+.075*sin(curve*3.);
      }
    #elif defined(SCORE_PHANTOM)
      float hinge=uv.x-.5,dx=clamp(.517+hinge*sign(bend),0.,1.);
      p.z+=abs(bend)*dim.x*(.213*dx*dx-.059*dx*(1.-uv.y));
      p.x-=bend*.069*dx*dx;
      light+=abs(bend)*(.139*sin(6.41*dx)-.147*dx);
    #elif defined(SCORE_SLASH)
      p.x+=shear*p.y*dim.y/max(.01,dim.x);
    #elif defined(SCORE_REVIVAL)
      // Same analytic curvature as the physical CRT. The tube is divided
      // in local UV space so the scan is continuous across cell boundaries.
      vec2 local=cell.xy+(uv-.5)*2.*cell.zw;
      vec2 a=local*local;
      float speed=bulge/max(1.,dim.x/(cell.z*1.65));
      p.x-=.086*local.x*pow(a.y,3.)/(2.*cell.z)*speed;
      p.y-=.095*local.y*pow(a.x,3.)/(2.*cell.w)*speed;
      float lifted=1.-smoothstep(.13,.89,speed);
      p.x+=.025*bend*lifted*sin(uv.y*21.+clock*27.);
      p.z=.127*bulge*(1.-a.x)*(1.-a.y)+.061*dim.x*abs(bend)*lifted*(1.-p.x*p.x*4.);
    #endif
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }`;
  const fragment=`  uniform sampler2D photo,wallPhoto;
  uniform float handoff;
  uniform vec4 aperture;
  #ifdef SCORE_REVIVAL
    uniform vec3 channel;
    uniform sampler2D chyron;
  #endif
  #ifdef SCORE_PHANTOM
    uniform sampler2D folio;
  #endif
  uniform vec3 accent;
  uniform vec2 dim;
  uniform float piece,alpha,ink,tear,clock,bend,selected,thread;
  varying vec2 coord;
  varying float light;
  float sat(float a){return clamp(a,0.,1.);}
  float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711,.00583))));}
  void main(){
    vec2 uv=coord;
    vec2 dist=min(uv,1.-uv)*dim;
    float edge=min(dist.x,dist.y);
    #ifdef SCORE_SLASH
      float cut=(uv.x-.5)*dim.x-(uv.y-.5)*min(dim.x*1.16,dim.y)*.31;
      if(piece*cut<-.13)discard;
    #endif
    #ifdef SCORE_PHANTOM
      float rag=hash(vec2(floor(uv.y*30.),1.));
      if(edge<tear*(2.+rag*7.))discard;
    #elif defined(SCORE_VIRIDIAN)
      float v=abs(uv.y-.5);
      float seam=.267+.035*cos(uv.y*29.);
      float grain=.009*sin(uv.y*51.)+.004*sin(uv.y*123.)+.018*abs(fract(uv.y*7.5)-.5);
      float fracture=max(abs(uv.x-.5)+v*seam,v+abs(uv.x-.5)*.184)+grain;
      float crystal=.892-.414*tear-fracture;
      if(crystal<0.)discard;
    #elif defined(SCORE_REVIVAL)
      float jitter=(hash(vec2(floor(uv.y*19.),floor(clock*13.)))-.5)*bend*.063;
      uv.x=clamp(uv.x+jitter,0.,1.);
    #endif
    #if defined(SCORE_CYBERPUNK) || defined(SCORE_PHANTOM) || defined(SCORE_SLASH) || defined(SCORE_STANDARD) || defined(SCORE_REVIVAL) || defined(SCORE_VIRIDIAN) || defined(SCORE_NEKO) || defined(SCORE_DRAGON)
      // Slide the shutter over a correctly proportioned image. Never squash
      // typography into the temporary horizontal or vertical carriage.
      ivec2 nativeSize=textureSize(photo,0);
      float nativeRatio=float(nativeSize.x)/float(nativeSize.y);
      vec4 gate=vec4(0.,0.,1.,1.);
      #if defined(SCORE_SLASH) || defined(SCORE_CYBERPUNK) || defined(SCORE_REVIVAL) || defined(SCORE_VIRIDIAN) || defined(SCORE_NEKO)
        gate=mix(gate,aperture,ink*(1.-selected));
      #endif
      #ifdef SCORE_DRAGON
        gate=mix(gate,aperture,tear);
      #endif
      #ifdef SCORE_VIRIDIAN
        // The chisel removes up to a quarter of the corners. Headings
        // belong on the reading rail, never inside that cut.
        gate=mix(vec4(0.,0.,1.,1.),aperture,tear);
      #endif
      vec2 bounds=max(vec2(.002),gate.zw-gate.xy);
      float scale=dim.x/dim.y/nativeRatio*bounds.y/bounds.x;
      uv=(uv-.5)*vec2(min(1.,scale),min(1.,1./scale))+.5;
      uv=gate.xy+bounds*uv;
    #endif
    #ifdef SCORE_PHANTOM
      vec2 panelUV=clamp((uv-.5)*(1.+.099*ink)+.5,0.,1.);
      vec4 paper=texture2D(photo,panelUV);
    #else
      vec4 paper=texture2D(photo,uv);
    #endif
    vec3 rgb=paper.rgb*light;
    float trim=1.-smoothstep(.3,1.68,edge);
    #if defined(SCORE_PAPER) || defined(SCORE_STANDARD)
      // Fibres, a reflected strip along the curl and the soft edge of stock.
      rgb+=vec3(.085,.071,.045)*abs(bend)*pow(sin(3.14159*uv.y),4.);
      rgb+=(hash(floor(uv*dim))-.5)*ink*.057;
      rgb=mix(rgb,accent,trim*.89);
      #ifdef SCORE_PAPER
        vec2 tape=abs(vec2(uv.x-.506,uv.y-.962));
        if(tape.x<.213&&tape.y<.031)rgb=mix(rgb,vec3(.91,.747,.417),ink*.48);
      #endif
    #elif defined(SCORE_SLASH)
      rgb=mix(rgb,accent,ink*sat((2.79-abs(cut))*.59)*(1.-.77*selected));
      rgb=mix(rgb,vec3(.969,.955,.86),ink*(1.-smoothstep(1.,2.5,edge)));
      rgb+=vec3(.955,.213,.031)*ink*pow(sat(1.-abs(cut)*.037),4.)*.33*(1.-selected);
    #elif defined(SCORE_PHANTOM)
      vec2 p=fract(uv*dim/5.25)-.5;
      // Cut the photograph down to two black-and-white screen tones with
      // a red spot ink. Lifting a print restores its native photograph.
      float shade=dot(rgb,vec3(.24,.65,.11));
      float dots=1.-smoothstep(.195,.305,length(p));
      float blackInk=smoothstep(.017,.187,shade);
      float pressTone=.021+.97*blackInk;
      vec3 stock=mix(vec3(.002,.002,.003),vec3(.94,.935,.935),smoothstep(.011,.162,shade));
      // Keep highlights distinct on cream paper and pencil plots.
      stock*=mix(.3+.7*shade,.65+.35*shade,1.-smoothstep(.21,.63,shade));
      stock*=1.-dots*(.62-.515*smoothstep(.123,.932,shade));
      vec3 carmine=vec3(.905,.001,.018)*pressTone;
      stock=mix(stock,carmine,(1.-smoothstep(.028,.21,shade))*.52);
      rgb=mix(rgb,stock,ink*.935*(1.-selected));
      if(!gl_FrontFacing){
        vec2 beam=coord-.5;
        float star=step(0.,sin(15.*atan(beam.y,beam.x)+8.*length(beam)));
        vec3 back=mix(vec3(.013,.001,.002),vec3(.927,.001,.018),star);
        back+=vec3(.83,.797,.806)*(1.-smoothstep(.01,.022,abs(length(beam)-.286)));
        back+=vec3(.992,.968,.947)*step(length(beam),.177+.094*star);
        rgb=mix(rgb,back*(1.-dots*.55),ink);
      }
      vec4 border=texture2D(folio,gl_FrontFacing?coord:vec2(1.-coord.x,coord.y));
      if(selected>.001&&border.r>.7&&border.b>.64&&edge<11.)
        border.rgb=mix(border.rgb,vec3(.999,.001,.024),selected);
      rgb=mix(rgb,border.rgb,border.a*ink);
    #elif defined(SCORE_REVIVAL)
      rgb.r=mix(rgb.r,texture2D(photo,uv+vec2(.006*ink,0.)).r,ink);
      rgb.b=mix(rgb.b,texture2D(photo,uv-vec2(.006*ink,0.)).b,ink);
      float raster=coord.y*dim.y*2.094;
      rgb*=1.-ink*(.108+.092*sin(raster)*(1.-smoothstep(1.65,3.14,fwidth(raster))));
      float bar=1.-smoothstep(.004,.092,abs(fract(clock*1.1)-uv.y));
      rgb+=ink*(vec3(.155,.224,.21)*bar+.042*hash(uv*dim+clock));
      // Station labels keep the same aspect on narrow and panoramic cells.
      float badge=max(1.,min(148.,min(1.36*dim.x,1.57*dim.y)));
      vec2 mark=vec2(coord.x,1.-coord.y)*dim/vec2(badge,badge*300./288.);
      vec4 id=texture2D(chyron,vec2(mark.x,1.-mark.y));
      rgb=mix(rgb,id.rgb,ink*id.a);
      rgb=mix(rgb,channel,ink*(1.-smoothstep(.4,2.+2.*selected,edge))*(.49+.51*selected));
    #elif defined(SCORE_VIRIDIAN)
      vec3 mineral=mix(vec3(.001,.017,.011),vec3(.19,.894,.378),
        pow(clamp(dot(rgb,vec3(.287,.518,.195)),0.,1.),.712));
      rgb=mix(rgb,mineral*.971+.015*hash(uv*dim),tear*.734*(1.-selected));
      rgb+=accent*ink*((1.-smoothstep(0.,3.,edge))+.65*(1.-smoothstep(.002,.028,crystal)));
      rgb=mix(rgb,texture2D(photo,uv).rgb,.81*max(0.,thread));
      rgb*=1.+.405*min(0.,thread);
      rgb+=vec3(.992,.031,.128)*max(0.,thread)*(1.-smoothstep(.005,.042,crystal));
    #elif defined(SCORE_DRAGON)
      float radius=mix(min(16.,min(dim.x,dim.y)*.156)*ink,min(dim.x,dim.y)*.501,tear);
      vec2 pinch=dist-vec2(radius);
      float sd=length(min(pinch,0.))-radius;
      if(sd>.12)discard;
      vec3 opal=mix(vec3(.512,.92,.994),vec3(.925,.683,1.),smoothstep(.02,.89,coord.x));
      rgb=mix(rgb,opal,ink*(1.-smoothstep(.37,2.67,-sd)));
      rgb+=abs(bend)*.061*vec3(.4,.75,1.)+tear*(.019+.012*sin(coord.x*4.))*opal;
    #elif defined(SCORE_NEKO)
      float radius=min(15.,min(dim.x,dim.y)*.16)*ink;
      vec2 corner=dist-vec2(radius);
      float sd=length(min(corner,0.))-radius;
      if(sd>.25)discard;
      rgb+=ink*mix(vec3(.033,.75,.96),accent,uv.y)*(1.-smoothstep(0.,3.7,-sd));
    #elif defined(SCORE_CYBERPUNK)
      if(dist.x+dist.y<ink*10.)discard;
      float p=pow(sat(1.-abs(uv.y-fract(clock*.93))*15.),3.);
      rgb+=ink*(vec3(.013,.774,.888)*(.047+.34*p)+accent*trim*.865);
    #endif
    if(handoff>0.){
      // A clean moving edge, never two sets of glyphs on top of each other.
      vec2 size=vec2(textureSize(wallPhoto,0));
      float fit=(dim.x*size.y)/(size.x*dim.y);
      vec2 row=(coord-.5)*vec2(min(1.,fit),min(1.,1./fit))+.5;
      float strip=handoff*1.14-.008-coord.x-.115*coord.y;
      rgb=mix(rgb,texture2D(wallPhoto,row).rgb,smoothstep(-.007,.007,strip));
    }
    gl_FragColor=vec4(rgb,paper.a*alpha);
    #include <colorspace_fragment>
  }`;
  const paper=style==='paper',folder=style==='standard',slash=style==='slash';
  const detail=quality==='low'?12:quality==='mid'?24:38;
  const geo=hold(new T.PlaneGeometry(1,1,paper||style==='dragon'?detail:folder?5:style==='phantom'?12:style==='revival'?detail:1,paper||style==='dragon'?9:folder?detail:style==='revival'?32:4));
  const identity=new T.Quaternion(),turn=new T.Quaternion(),euler=new T.Euler();
  const tint=new T.Color(object.trim||0xffeccd);
  // A short shadow on the layer below each slip gives stacked paper depth.
  // Use one cached, feathered image even for the six separate trajectories.
  const penumbra=(folder||paper)&&quality!=='low'?graphic(128,128,g=>{
    g.shadowColor='#261a10';g.shadowBlur=8;g.fillStyle='#261a10';
    g.fillRect(10,10,108,108);
  }):null;
  // A separate, transparent plate carries the registration mark and folio.
  // The live card itself stays bound to photo from the cover to its landing.
  function printFolio(i){
    return graphic(432,432,(g,w,h)=>{
      const ink='#09080c',white='#ffffff',pop=['#ed0027',white,'#ed0027',white,'#ed0027',white][i];
      g.lineJoin='miter';
      g.strokeStyle=ink;g.lineWidth=28;g.strokeRect(0,0,w,h);
      g.strokeStyle=white;g.lineWidth=10;g.strokeRect(16,16,w-32,h-32);
      g.strokeStyle=ink;g.lineWidth=5;g.strokeRect(22,22,w-44,h-44);
      const outer=object.edge(i)>0;
      g.save();if(outer){g.translate(w,0);g.scale(-1,1)}
      g.transform(1,0,-.209,1,0,0);
      g.fillStyle=ink;g.fillRect(8,10,115,73);
      g.fillStyle=pop;g.fillRect(8,10,107,66);
      g.fillStyle=pop!==white?white:ink;g.font='900 46px "Arial Black",Arial';
      g.textBaseline='middle';g.textAlign='center';
      g.translate(66,45);if(outer)g.scale(-1,1);g.fillText('0'+(i+1),0,0);
      g.restore();
      g.fillStyle=ink;
      for(let j=0;j<4;j++){
        g.beginPath();g.moveTo(412-j*18,413);g.lineTo(423-j*18,374);
        g.lineTo(435-j*18,374);g.lineTo(424-j*18,413);g.fill();
      }
    });
  }
  const covers=landings.map((dest,i)=>{
    const mount=group(scene),map=texture(images[i]);
    const dimensions=new T.Vector2(1,1);
    const wallPhoto={value:dest.wallImage?texture(dest.wallImage):map},handoff={value:0};
    const cell={value:new T.Vector4()},bulge={value:0},selected={value:0},ink={value:0},bend={value:0},alpha={value:0},tear={value:0},shear={value:0},clock={value:0};
    const tv={},thread={value:0};
    if(style==='revival'){
      const tint=['#fe4362','#ffdf27','#13dbcc','#56acff','#fc8ecd','#b0e755'][i];
      tv.channel={value:new T.Color(tint)};
      tv.chyron={value:graphic(288,300,(g,w,h)=>{
        g.fillStyle='#061328';g.beginPath();g.roundRect(24,29,108,52,22);g.fill();
        g.fillStyle=tint;g.beginPath();g.roundRect(19,25,109,51,22);g.fill();
        g.fillStyle='#071828';g.font='900 28px Consolas';g.fillText('CH 0'+(i+1),32,60);
      })};
    }
    const parts=(slash?[-1,1]:[0]).map(part=>{
      const mat=hold(new T.ShaderMaterial({
        uniforms:{cell,bulge,thread,handoff,wallPhoto,...tv,aperture:{value:new T.Vector4(...(dest.aperture||[0,0,1,1]))},photo:{value:map},...(style==='phantom'?{folio:{value:printFolio(i)}}:{}),selected,accent:{value:tint},dim:{value:dimensions},piece:{value:part},ink,bend,alpha,tear,shear,clock},
        defines:{['SCORE_'+style.toUpperCase()]:1},
        vertexShader:vertex,fragmentShader:fragment,transparent:true,side:T.DoubleSide,
        depthWrite:false,forceSinglePass:true
      }));
      const plane=mesh(mount,geo,mat);
      plane.frustumCulled=false;plane.renderOrder=8+(5-i)*.01;
      return plane;
    });
    const d={i,dest,thread,handoff,bulge,cellU:cell,selected,mount,parts,dimensions,inkU:ink,bendU:bend,alphaU:alpha,tearU:tear,shearU:shear,clockU:clock,anchor:V(),center:V(),extent:V(),hinge:new T.Quaternion()};
    if(penumbra){
      const tint=basic({map:penumbra,transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
      d.shade=flat(mount,1,1,tint);d.shade.renderOrder=parts[0].renderOrder-.003;
    }
    mount.visible=false;
    return d;
  });
  // Stroke geometry has real thickness in CSS units even where native line
  // widths are clamped to one pixel. No per-frame geometry allocations.
  function stroke(colour,pixels,steps=26,top=false){
    const geom=hold(new T.BufferGeometry()),index=[];
    const p=new T.BufferAttribute(new Float32Array((steps+1)*6),3).setUsage(T.DynamicDrawUsage);
    geom.setAttribute('position',p);
    for(let j=0;j<steps;j++){
      const k=2*j;index.push(k,k+1,k+2,k+2,k+1,k+3);
    }
    geom.setIndex(index);
    const mat=basic({color:colour,transparent:true,side:T.DoubleSide,depthWrite:false,depthTest:!top,forceSinglePass:true});
    const line=mesh(scene,geom,mat);line.frustumCulled=false;line.renderOrder=top?11:3;line.visible=false;
    const point=V(),prev=V(),ahead=V();
    return (opacity,fn,taper=false)=>{
      line.visible=opacity>.012;
      if(!line.visible)return;
      mat.opacity=clamp(opacity);
      fn(0,point);prev.copy(point);
      for(let j=0;j<=steps;j++){
        const u=j/steps;
        if(j<steps)fn((j+1)/steps,ahead);
        const dx=ahead.x-prev.x,dy=ahead.y-prev.y;
        const radius=pixels*(taper?.045+.9*arc(u)**.68:1.0)*.5/Math.max(.001,Math.hypot(dx,dy));
        p.setXYZ(j*2,point.x+dy*radius,point.y-dx*radius,point.z);
        p.setXYZ(j*2+1,point.x-dy*radius,point.y+dx*radius,point.z);
        prev.copy(point);point.copy(ahead);
      }
      p.needsUpdate=true;
    };
  }
  const arc=u=>Math.max(0,sin(pi*u));
  function tether(d){
    const gem=V(),edge=V(),needle=V();
    const crimson=stroke(0xff284c,2.0,32,true),faint=stroke(0xff7484,.88,31,false);
    const loop=graphic(96,96,g=>{
      g.translate(48,48);g.rotate(pi/4);g.lineWidth=5;g.strokeStyle='#ff3656';g.strokeRect(-24,-24,48,48);
      g.fillStyle='#fff2e4';g.fillRect(-9,-9,18,18);
    });
    const knot=flat(scene,1,1,basic({map:loop,transparent:true,depthTest:false,depthWrite:false}));
    knot.renderOrder=12;
    return s=>{
      const {i,u,x,y,z,w:width,h:height,side:f}=d;
      const slack=1-ramp(.14,.645,u);
      const tension=s.grasp?.i===i&&!s.grasp.leaf?s.grasp.force:0;
      // During browsing the UI draws only verified, pickable edges. This
      // cable is mechanical: it is present only during a release/gather.
      const alpha=tension||(!s.reading?ramp(.113,.282,s.t)*(1-ramp(.633,.956,u)):0);
      const side=i%2?1:-1,row=1-Math.floor(i/2);
      gem.set(side*(row===0?.54:.297),-row*.355,.09).applyMatrix4(object.seal.matrixWorld);
      if(tension){
        c.live.project(s.grasp.x,s.grasp.y,.72*U,needle);
        gem.lerp(needle,tension);
      }
      const fromX=gem.x,fromY=gem.y;
      edge.set(-side*width*.317,-row*height*.193,0).applyQuaternion(d.mount.quaternion);
      let toX=x+edge.x,toY=y+edge.y,endZ=z+edge.z+U*.029;
      if(tension&&s.t<.24){
        edge.setFromMatrixPosition(object.laces[i].socket.matrixWorld);
        const k=ramp(.125,.24,s.t);
        toX=mix(edge.x,toX,k);toY=mix(edge.y,toY,k);endZ=mix(edge.z,endZ,k);
      }
      const path=(v,p,second)=>{
        const tension=arc(v)*U;
        const loose=(s.gather?.194:.127)*(row===-1?.871:1)*(1-.77*tension);
        const wave=sin(s.clock*2.65+v*7+i*2.1+u*pi);
        p.set(mix(fromX,toX,v)+side*tension*((.094+second*.057)*slack+.019*wave),
          mix(fromY,toY,v)-tension*(loose*slack+.024+.034*second)+tension*.025*wave,
          mix(gem.z,endZ,v)+tension*.137);
      };
      crimson(alpha,(v,p)=>path(v,p,0));faint(alpha*.78,(v,p)=>path(v,p,1));
      knot.visible=alpha>.01;knot.position.set(toX,toY,endZ);knot.scale.setScalar(clamp(U*.107,10,30));
      knot.material.opacity=alpha;knot.rotation.z=.083*sin(s.clock*1.51+i)+pi*slack*.5;
    };
  }
  function trails(d){
    const grip=V();
    const tints=[0xff85d0,0x7cf9ff,0xffdc6b],col=tints[d.i%3];
    const track=stroke(col,2.4,32),spark=stroke(0xfff3d2,1.12,22);
    const map=graphic(96,96,g=>{
      g.translate(48,48);g.fillStyle='#fff';g.beginPath();
      for(let j=0;j<4;j++){g.moveTo(0,0);g.lineTo(-46,0);g.quadraticCurveTo(-4,-4,0,-46);g.lineTo(0,0);g.fill();g.rotate(.5*pi)}
    });
    const star=flat(scene,1,1,basic({map,color:col,transparent:true,depthWrite:false}));star.renderOrder=6;
    return s=>{
      const {x,y,z,i}=d,side=object.side(i),u=ramp(.076,.814,s.t);
      // The paw pushes from its outer socket. Sweep around the ear on this
      // side only. The middle of the string runs behind the opaque casing,
      // and the string of the card in the paws has already retracted.
      const opacity=ramp(.095,.247,s.t)*(1-ramp(.498,.645,s.t))*(1-.6*s.lift)*(1-s.hand[i]);
      grip.set(.193*side,-.055,-.059).applyMatrix4(object.arm(i).matrixWorld);
      const path=(v,p,j)=>{
        const a=(1-v)*(s.gather?-.91:1.28)+u*1.71+i*.47;
        const hump=arc(v),swell=U*hump;
        const depth=mix(grip.z,z-.103*U,v);
        const back=ramp(0,.24,v)*(1-ramp(.79,1,v));
        p.set(mix(grip.x,x,v)+side*swell*(.424+.097*j+.132*cos(a)),
          mix(grip.y,y,v)+swell*(.186*sin(a)+(s.gather?.173:-.193)+j*.082),
          mix(depth,Math.min(depth,root.position.z-1.12*U),back));
      };
      track(opacity,(v,p)=>path(v,p,0),true);
      spark(opacity*.86,(v,p)=>path(v,p,1),true);
      star.visible=opacity>.01;star.rotation.z=u*3.77+i;
      path(.2+.62*u,star.position,0);star.scale.setScalar(U*(.044+.155*opacity));star.material.opacity=opacity;
    };
  }
  function rails(d){
    const lines=[stroke(0xff6d1f,6,2),stroke(0xffefc6,1.8,2),stroke(0xff6d1f,1.05,2)];
    return s=>{
      const {u,x,y,i,w:width}=d;
      const alpha=ramp(.067,.34,u)*(1-ramp(.59,.922,u));
      for(let j=0;j<lines.length;j++){
        const sign=(s.gather?-d.side:i%2?1:-1)*(j===0?1:-1);
        lines[j](alpha*(j===0?.88:.63),(v,p)=>{
          const dy=(v-.43)*h*(1.21-.143*j)*sign;
          p.set(x+dy*.39+width*sign*(.48+.078*j),y+dy,-U*.52);
        },true);
      }
    };
  }
  function brackets(d){
    const cable=stroke(0x1beaff,1.24,16);
    const marks=[];
    for(const x of [-1,1])for(const y of [-1,1]){
      marks.push([x,y,stroke(x*y>0?0xfdea12:0x2cf0ff,2.65,2,true)]);
    }
    return s=>{
      const {x,y,z,u,side:f,w:width,h:height}=d;
      const a=ramp(.022,.21,u)*(1-ramp(.628,.83,u));
      cable(a*.72,(v,p)=>{
        const first=ramp(0,.5,v),last=ramp(.5,1,v);
        p.set(x*(s.gather?last:first),y*(s.gather?first:last),z-.29*U);
      });
      const lock=ramp(.37,.69,u)*(1-ramp(.819,.985,u));
      const g=clamp(U*.115,8,21)*(1-ramp(.47,.772,u))+4.0;
      for(const [ax,ay,line] of marks){
        line(lock,(v,p)=>p.set(x+ax*(width*.50+g-Math.min(width*.21,19)*clamp(1-2*v)),
          y+ay*(height*.50+g-Math.min(height*.21,19)*clamp(2*v-1)),z+2));
      }
    };
  }
  function flare(d){
    const {i}=d;
    const ink=stroke(0x0f0a15,11,4),flash=stroke(i%2?0xf40028:0xffffff,5.6,4);
    return s=>{
      const {x,y,u}=d;
      const alpha=ramp(.035,.29,u)*(1-ramp(.63,.865,u));
      const fn=(v,p)=>p.set(x*(.31+v*1.35),y*(.31+v*1.35),-.62*U);
      ink(alpha,fn,true);flash(alpha,fn,true);
    };
  }
  const accent={viridian:tether,neko:trails,slash:rails,cyberpunk:brackets,phantom:flare}[style];
  const accents=accent?covers.map(accent):[];
  // Pull a dragon's departing leaf through a clearance plane before it
  // crosses the silhouette. Perspective compensation keeps the image the
  // same size on screen and leaves the selected sheet inside the paws.
  function clearSnout(d,s){
    const gate=ramp(.389,.45,s.t)*(1-ramp(.704,.878,s.t))*(1-s.hand[d.i]);
    if(gate<.0001)return;
    const cosTilt=Math.abs(sin(d.rx))+Math.abs(sin(d.ry));
    const curl=(d.bend<0?.303:.154)*abs(d.bend)*d.h;
    const furthest=root.position.z+root.scale.x*1.221+.536*Math.max(d.w,d.h)*cosTilt+curl;
    const dz=Math.max(0,furthest-d.z)*gate;
    if(!dz)return;
    const ratio=1-dz/(camera.position.z-d.z);
    d.z+=dz;d.x*=ratio;d.y*=ratio;d.w*=ratio;d.h*=ratio;
  }
  function render(s){
    for(const d of covers){
      score.pose(s,d);c.live.card(s,d);
      if(style==='dragon')clearSnout(d,s);
      if(s.port)window.Living.passage(s,camera,d,U);
      const {w:width,h:height,rx,ry,rz,mount,parts,center}=d;
      mount.quaternion.copy(identity).slerp(d.mounted?d.hinge:root.quaternion,d.attach);
      mount.quaternion.multiply(turn.setFromEuler(euler.set(rx,ry,rz)));
      const inTransfer=s.port&&s.choice===d.i;
      const rise=inTransfer?U*.076*sin(pi*s.port.amount):0;
      if(inTransfer)mount.quaternion.slerp(camera.quaternion,s.port.amount**5);
      if(object.clearPrint){
        d.z+=rise;
        object.clearPrint(d,mount.quaternion);
      }
      const {x,y,z}=d;
      mount.visible=s.inTransit!==d.i&&d.alpha>.002&&width>.02&&height>.02;
      center.set(x,y,z).project(camera);center.x*=w*.5;center.y*=h*.5;
      if(!mount.visible&&!s.reading)continue;
      mount.position.set(x,y,z+(object.clearPrint?0:rise));
      if(s.reading)c.places.face(d.i,mount.position,mount.quaternion,width,height,d.shear);
      if(!mount.visible)continue;
      d.dimensions.set(width,height);
      for(const [j,p] of parts.entries()){
        if(d.mounted)p.renderOrder=8+clamp(z/U,-2,2)*.209;
        if(s.port&&s.choice===d.i)p.renderOrder=14;
        p.scale.set(width,height,1);
        if(slash){
          const shift=(j?1:-1)*(s.gather?-1:1)*d.split;
          p.position.set(shift*height*.39,shift*height,0);
        }
      }
      if(d.shade){
        const lift=Math.min(w*.007,h*.013)*Math.sin(d.u*pi);
        d.shade.renderOrder=parts[0].renderOrder-.002;
        d.shade.scale.set(width*1.15,height*1.16,1);
        d.shade.position.set(lift*.49,-lift*.89,-2);
        d.shade.material.opacity=d.alpha*(folder?.20:.15)*ramp(.015,.21,d.u)*(1-ramp(.64,.918,d.u));
        if(paper)d.shade.material.opacity+=s.hand[d.i]*.27;
        d.shade.visible=d.shade.material.opacity>.002;
      }
      if(d.cell){d.cellU.value.copy(d.cell);d.bulge.value=d.curve}
      if(s.links){
        const link=s.links.weights[d.i]||0;
        d.thread.value=(link-.84*clamp(s.lift-s.hand[d.i]-link))*(1-(s.port?.amount||0));
      }
      if(d.dest.wallImage)d.handoff.value=ramp(.488,.921,d.u)*(1-s.lift);
      d.selected.value=s.hand[d.i];d.alphaU.value=d.alpha;d.bendU.value=d.bend;d.inkU.value=d.ink;
      d.tearU.value=d.tear;d.shearU.value=d.shear;d.clockU.value=s.clock;
    }
    for(const draw of accents)draw(s);
  }
  return {render,centers:covers.map(d=>d.center)};
};
