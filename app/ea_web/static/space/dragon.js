/* GPT 泡泡 · a tiny night-sky archivist, made of clouds and starlight.
   The face, curl, two frosted horns, paws and constellation are a single
   local rig. The six bubbles are the actual records around it. */
'use strict';
// Offset and scale the silhouette against all four perspective planes.
// Points on the tail, paws and horn tips move in depth as the model turns.
// A 2D bounding rectangle at z=0 can miss an approaching extremity.
function dragonEnvelope(c,parts){
  const {root,w,h,T,camera}=c;
  const dirs=Array.from({length:52},(_,i)=>{
    const y=(i+.5)/26-1,r=Math.sqrt(1-y*y),u=i*2.399963229728653;
    return new T.Vector3(Math.cos(u)*r,y,Math.sin(u)*r);
  });
  const cache=new Map(),shell=[],v=new T.Vector3();
  function supports(geometry){
    if(cache.has(geometry))return cache.get(geometry);
    const p=geometry.attributes.position,ids=new Set();
    for(const d of dirs){
      let k=0,max=-Infinity;
      for(let j=0;j<p.count;j++){
        const dot=p.getX(j)*d.x+p.getY(j)*d.y+p.getZ(j)*d.z;
        if(dot>max){max=dot;k=j}
      }
      ids.add(k);
    }
    const pts=Array.from(ids,j=>new T.Vector3().fromBufferAttribute(p,j));
    cache.set(geometry,pts);
    return pts;
  }
  for(const node of parts)node.traverse(m=>{if(m.isMesh)shell.push({mesh:m,points:supports(m.geometry)})});
  return (amount=1,padding=.055)=>{
    if(amount<=0)return;
    root.updateMatrixWorld(true);
    const x=w*(.5-padding),y=h*(.5-padding),z=camera.position.z;
    const o=root.position,span=1-o.z/z;
    let left=0,right=0,bottom=0,top=0;
    for(const part of shell){
      for(const p of part.points){
        v.copy(p).applyMatrix4(part.mesh.matrixWorld).sub(o);
        const u=v.z/z;
        left=Math.max(left,x*u-v.x);right=Math.max(right,x*u+v.x);
        bottom=Math.max(bottom,y*u-v.y);top=Math.max(top,y*u+v.y);
      }
    }
    // X has a fixed centre of rotation. Recentering the silhouette on
    // the long tail used to push the opposite cheek into a card. A slight
    // pull-back keeps the orbit stable when the fin turns broadside.
    const dx=Math.max(-x*.23,Math.min(x*.23,o.x));
    const k=Math.min(1,(x*span+dx)/left,(x*span-dx)/right,2*y*span/(bottom+top));
    const dy=Math.max(-y*span+k*bottom,Math.min(y*span-k*top,o.y));
    o.x+=(dx-o.x)*amount;o.y+=(dy-o.y)*amount;
    root.scale.multiplyScalar(1-(1-k)*amount);
  };
}
window.createDragon=function createDragon(c){
  const {T,w,h,day,unit:U,root,scene,group,mesh,paint,basic,graphic,flat,ring,shape,text,V,glow,
    pi,tau,cos,sin,clamp,mix,ramp,rng,quality,hold,landings,places}=c;
  const low=quality==='low',smooth=low?22:40;
  const beat=(a,b,t)=>sin(pi*ramp(a,b,t));
  const white=basic({color:0xfffefa});
  const light=basic({color:0xfff0c4});
  const honey=paint(0xffbe65,{roughness:.26,metalness:.32,emissive:0xffc95d,emissiveIntensity:.18});
  const pearl=paint(0xfaf7ff,{roughness:.69,metalness:0});
  const lilac=paint(0xc1b6e7,{roughness:.614,metalness:.013});
  // Parametric ink stays in local coordinates. All expression shapes use
  // the same continuous surface, including when the little cloud squashes.
  const press={value:new T.Vector4()},gleam={value:0};
  const mood={value:new T.Vector4()},look={value:new T.Vector4()},rosy={value:0};
  const paintFace=`
    uniform vec4 mood, glance;
    uniform float rosy, gleam;
    uniform vec4 press;
    float inkLine(float d){float a=max(.0011,.61*fwidth(d));return 1.-smoothstep(-a,a,d);}
    float pill(vec2 p,vec2 a,vec2 b,float r){
      vec2 ab=b-a;
      return length(p-a-ab*clamp(dot(p-a,ab)/dot(ab,ab),0.,1.))-r;
    }
    vec3 expression(vec3 surface,vec3 at){
      vec3 ink=vec3(.033,.025,.092);
      vec2 p=vec2(abs(at.x),at.y);
      float side=sign(at.x);
      float shut=at.x>0.?mood.y:mood.x;
      float happy=mood.z,asleep=mood.w;
      float cheek=length((p-vec2(.633,-.256))/vec2(.165,.09));
      vec3 rgb=mix(surface,vec3(1.,.314,.521),exp(-cheek*cheek)*(.34+.46*happy));
      vec2 stripe=vec2((p.x-.613)-.32*(p.y+.262),p.y+.262);
      float bashful=min(min(length(stripe*vec2(4.,1.)),length((stripe-vec2(.043,0.))*vec2(4.,1.))),
        length((stripe+vec2(.043,0.))*vec2(4.,1.)));
      rgb=mix(rgb,vec3(1.,.065,.226),rosy*.66*(1.-smoothstep(.031,.042,bashful)));
      float dimple=distance(at,press.xyz);
      rgb=mix(rgb,vec3(.782,.402,.723),.284*max(0.,press.w)*exp(-19.*dimple*dimple));
      float brow=length((p-vec2(.282+.013*glance.x*side,.189+.036*happy-.051*asleep+.019*side*glance.x))/vec2(.072,.063));
      rgb=mix(rgb,ink,inkLine((brow-1.)*.071));
      float eyeX=.427+side*(glance.x*.038)-.026*happy;
      float top=.045+.029*glance.y+.014*side*glance.x-.183*shut-.042*asleep;
      vec2 q=vec2(p.x-eyeX,p.y-top);
      float cx=clamp(q.x/.242,-1.,1.);
      float smile=.089*happy*(1.-cx*cx);
      q.y-=smile+.003-.012*cx*cx-.003*cx-.048*asleep*(1.-cx*cx);
      float height=(.371+.032*gleam)*(1.-shut);
      float rx=.201*(1.-.161*shut);
      float depth=min(.19,height*.922);
      vec2 eye=vec2(abs(q.x),q.y);
      float oval=length(vec2(eye.x, min(.0,eye.y+height-depth)*rx/max(.001,depth)))-rx;
      float band=pill(q,vec2(-rx-.027,0.),vec2(rx+.029,0.),.024-.006*asleep);
      float scale=min(1.,depth/rx);
      
      float d=max(max(oval*scale,q.y),eye.x-rx);
      // Finish closing the iris before folding a single eyelid into a
      // chevron. No frame contains the open eye over the new outline.
      float pinch=smoothstep(.48,.906,rosy);
      float eyeFade=(1.-smoothstep(.72,.947,shut))*(1.-smoothstep(.341,.505,rosy));
      rgb=mix(rgb,ink,inkLine(d-.019)*eyeFade);
      vec3 eyeTop=vec3(.677,.578,.945),eyeBase=vec3(.291,.274,.645);
      float radial=length((q-vec2(-side*.057,-.319))/vec2(.26,.196));
      vec3 iris=mix(eyeTop,eyeBase,smoothstep(-.060,.363,-q.y));
      iris+=vec3(.11,.137,.236)*exp(-radial*radial*1.68);
      iris+=gleam*vec3(.42,.336,.011)*exp(-radial*radial);
      float shade=smoothstep(0.,.077,-q.y);
      iris*=.822+.178*shade;
      vec2 star=abs(q-vec2(.092*side+.041*glance.x,-.114+.027*glance.y));
      float spark=inkLine(sqrt(star.x)+sqrt(star.y*.87)-.179);
      iris=mix(iris,vec3(.97,.921,1.),spark*(.194+.776*glance.z));
      vec2 fleck=(q-vec2(.066*side,-.186))/vec2(.029,.038);
      iris=mix(iris,vec3(1.,.947,.82),gleam*inkLine((length(fleck)-1.)*.031));
      rgb=mix(rgb,iris,inkLine(d+.021)*eyeFade);
      vec2 corner=mix(vec2(-rx-.027,0.),vec2(-.138,-.014),pinch);
      vec2 upper=mix(vec2(rx+.029,0.),vec2(.133,.076),pinch);
      vec2 lower=mix(vec2(rx+.029,0.),vec2(.139,-.107),pinch);
      float squeeze=min(pill(q,corner,upper,.023),pill(q,corner,lower,.023));
      rgb=mix(rgb,ink,inkLine(pinch>0.?squeeze:band));
      // The tiny double scallop remains visible even in the 2 cm thumbnail.
      float mx=p.x/(.109-.05*rosy);
      vec2 lip=vec2(p.x,p.y+.415-.021*happy+.018*asleep);
      float bow=-.021*sin(3.14159*clamp(mx,0.,1.))-.003*mx;
      float lowerLip=length(vec2(max(lip.x-(.109-.05*rosy),0.),lip.y-bow))-.012;
      float open=glance.w;
      float o=length((lip-vec2(0.,-.014-open*.034))/vec2(.079,max(.003,.054*open)));
      float tongue=length((lip-vec2(.005,-.019-open*.063))/vec2(.056,.027));
      vec3 laugh=mix(vec3(.178,.045,.103),vec3(.986,.282,.374),inkLine((tongue-1.)*.04));
      rgb=mix(rgb,laugh,inkLine((o-1.)*.059)*smoothstep(.13,.481,open));
      return mix(rgb,ink,inkLine(lowerLip));
    }
  `;

  function moonSurface(base,face=false){
    const m=base.clone();hold(m);
    m.onBeforeCompile=src=>{
      if(face){src.uniforms.gleam=gleam;src.uniforms.press=press;src.uniforms.rosy=rosy;src.uniforms.mood=mood;src.uniforms.glance=look;src.fragmentShader=paintFace+src.fragmentShader}
      src.vertexShader='varying vec3 rest;\n'+src.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nrest=position;');
      if(face)src.vertexShader='uniform float rosy; uniform vec4 press;\n'+src.vertexShader.replace('rest=position;',
        'rest=position;vec3 cheekP=vec3(abs(position.x)-.642,position.y+.268,position.z-.819);'+
        'transformed+=normal*rosy*.083*exp(-dot(cheekP,cheekP)*13.);'+
        'vec3 dimpleP=position-press.xyz;float rr=dot(dimpleP,dimpleP);'+
        'transformed-=normal*press.w*.119*(1.-rr*9.)*exp(-rr*13.);');
      src.fragmentShader='varying vec3 rest;\n'+src.fragmentShader.replace('#include <opaque_fragment>',
        'vec3 eyeDir=normalize(vViewPosition);float rimV=1.-clamp(dot(eyeDir,normal),0.,1.);'+
        'vec3 moon=vec3(.117,.097,.207)+vec3(.055,.155,.081)*smoothstep(-.65,.4,normal.y);'+
        'outgoingLight=outgoingLight*.787+moon*.907;'+
        'outgoingLight+=pow(rimV,2.)*mix(vec3(.16,.777,.88),vec3(.71,.36,.85),normal.x*.5+.5)*.69;'+
        'outgoingLight+=pow(max(0.,dot(normal,normalize(vec3(-.44,.69,.57)))),22.)*vec3(.19,.17,.13);'+
        (face?'if(rest.z>0.){'+
          'vec2 mirror=vec2(abs(rest.x),rest.y);'+
          'float hornAO=length((mirror-vec2(.602,.564))/vec2(.333,.243));'+
          'outgoingLight=mix(outgoingLight,vec3(.225,.211,.469),.385*smoothstep(0.,.278,rest.z)*(1.-smoothstep(.598,1.38,hornAO)));'+
          'outgoingLight=expression(outgoingLight,rest);}':'')+
        '\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey=()=>face?'cloud-cheeks':'cloud-plush';
    return m;
  }
  const cloud=moonSurface(pearl),mauve=moonSurface(lilac),skin=moonSurface(pearl,true);
  c.ambient.color.setHex(0xfffaff);c.ambient.groundColor.setHex(0x9ea8ff);
  c.ambient.intensity=1.344;c.sun.color.setHex(0xffedd8);c.sun.intensity=1.716;
  c.rim.color.setHex(0x8acbff);c.rim.intensity=2.61;c.bounce.color.setHex(0xd3d3ff);c.bounce.intensity=.52;
  const sphere=hold(new T.SphereGeometry(1,smooth,low?14:27)),bead=hold(new T.SphereGeometry(1,low?12:18,12));
  function oval(p,m,x,y,z,a,b=a,d=a,large=a>.174){
    const item=mesh(p,large?sphere:bead,m,x,y,z);
    item.scale.set(a,b,d);
    if(Math.max(a,b,d)<.044)item.castShadow=false;
    return item;
  }
  function tag(parent,a,b,x,y,z,draw,res=320){
    const map=graphic(res,Math.round(res*b/a),draw);
    return flat(parent,a,b,basic({map,transparent:true,depthWrite:false}),x,y,z);
  }
  const starPath=(g,x,y,r)=>{
    g.save();g.translate(x,y);g.beginPath();
    g.moveTo(0,-r);for(let i=0;i<4;i++){g.bezierCurveTo(r*.102,-r*.266,r*.195,-r*.122,r,0);g.rotate(pi*.5)}
    g.fill();g.restore();
  };
  function star(parent,x,y,z,r,mat){
    const body=group(parent,x,y,z);
    const a=new T.Shape();
    a.moveTo(0,.992);
    a.bezierCurveTo(.101,.426,.242,.152,.991,0);
    a.bezierCurveTo(.302,-.115,.109,-.224,0,-.993);
    a.bezierCurveTo(-.144,-.279,-.203,-.117,-.993,0);
    a.bezierCurveTo(-.345,.104,-.118,.236,0,.992);
    const geo=new T.ExtrudeGeometry(a,{depth:.113,bevelEnabled:true,bevelSegments:4,bevelSize:.093,bevelThickness:.103,curveSegments:low?5:9});
    geo.translate(0,0,-.058);
    mesh(body,geo,mat).scale.setScalar(r);
    return body;
  }
  // A sketched chart over a deep, procedural nebula. Local only, no
  // downloaded star atlas. The panoramic dome is baked once per context.
  const sky=graphic(low?1024:2048,low?640:1280,(g,W,H)=>{
    g.scale(W/1600,H/1000);
    const gradient=g.createLinearGradient(0,35,0,996);
    for(const [y,a,b] of [[0,'#10162d','#83c9f0'],[.36,'#152651','#acdfef'],[.589,'#174579','#e5eaea'],[.795,'#494c8c','#ffe4e9'],[1,'#bc91b3','#d7bef5']]){
      gradient.addColorStop(y,day?b:a);
    }
    g.fillStyle=gradient;g.fillRect(0,0,1600,1000);
    const nebula=(x,y,w,h,tint,p)=>{
      g.save();g.globalAlpha=p;g.translate(x,y);g.rotate(-.352);g.scale(w,h);
      const grad=g.createRadialGradient(0,0,0,0,0,1);
      grad.addColorStop(0,tint);grad.addColorStop(1,tint+'00');
      g.fillStyle=grad;g.fillRect(-1,-1,2,2);g.restore();
    };
    g.globalCompositeOperation='screen';
    nebula(884,514,743,309,'#2467b3',.69);
    nebula(792,456,412,347,'#279ee4',.4);
    nebula(1046,429,542,81,'#21befa',.124);
    nebula(478,671,613,101,'#9060cf',.344);
    for(let j=0;j<270;j++){
      const x=rng()*1600,y=482-(x-872)*.384+99*(rng()+rng()-1);
      nebula(x,y,11+134*rng(),6+33*rng(),j%3?'#2f85b6':'#a387ff',rng()*.056);
    }
    for(let j=0;j<7900;j++){
      const x=rng()*1600,y=j<2791?rng()*1000:478-(x-873)*.38+133*(rng()+rng()+rng()-1.5);
      const radius=.16+rng()*rng()*(j%13?1:2);
      g.fillStyle=j%6===0?'#ffd6bd':'#cfe1ff';g.globalAlpha=.07+rng()*(radius>.93?.671:.45);
      g.fillRect(x,y,radius,radius);
    }
    for(let j=0;j<79;j++){
      const x=rng()*1508+46,y=54+881*rng(),r=.72+8*rng()**4;
      nebula(x,y,r*3.15,r*3.15,j%4?'#86cbfb':'#ffbf8e',r*.045);
      g.globalAlpha=.12+rng()*.731;
      g.fillStyle=j%4?'#effbff':'#ffdb8c';
      starPath(g,x,y,r);
    }
    g.globalAlpha=1;
    for(const list of [[[125,512],[251,447],[242,381],[337,316],[445,364],[416,427],[337,316]],
        [[1079,766],[1187,697],[1244,742],[1367,682],[1373,611],[1283,572]],
        [[987,211],[1073,264],[1183,159],[1235,211],[1375,132]]]){
      g.beginPath();g.strokeStyle='#b8e7ff47';g.lineWidth=1.26;
      for(const [x,y] of list)g.lineTo(x,y);
      g.stroke();g.fillStyle='#fff5dcab';
      for(const [x,y] of list){starPath(g,x,y,6);g.beginPath();g.arc(x,y,2,0,tau);g.fill()}
    }
    // Thin, incomplete astrolabe rings and a small meteor shower.
    for(const [r,a,b] of [[318,.65,2.616],[333,3.336,4.552],[314,3.649,5.716],[405,4.889,6.061],[419,1.133,2.672]]){
      g.beginPath();g.arc(799,501,r,a,b);g.strokeStyle='#abddff30';g.stroke();
    }
    for(const [x,y,w] of [[361,228,163],[254,691,70],[1181,377,195],[1537,591,139],[1351,297,64]]){
      const line=g.createLinearGradient(x,y,x+w,y-w*.412);
      line.addColorStop(0,'#ffeacd');line.addColorStop(.271,'#98eafd87');line.addColorStop(1,'#9dd7ff00');
      g.strokeStyle=line;g.lineWidth=2;g.beginPath();g.moveTo(x,y);g.lineTo(x+w,y-w*.412);g.stroke();
      g.fillStyle='#fff8c8';starPath(g,x,y,4.1);
    }
    // Airy layers of cloud on the horizon.
    g.globalCompositeOperation='source-over';
    for(let j=0;j<4;j++){
      const height=743+j*61,grad=g.createLinearGradient(0,height-110,0,height+90);
      grad.addColorStop(0,day?'#ffffffbd':'#fff7eb75');grad.addColorStop(1,day?'#fffaebad':'#b693ce1c');
      g.fillStyle=grad;g.strokeStyle=day?'#fff8':'#fbf5ff22';g.lineWidth=1.54;
      g.beginPath();g.moveTo(-10,1040);
      for(let x=-7;x<=1650;x+=3){
        const yr=height+31*cos(x*.009+1.89*j)+14*cos(.027*x+j*3.5)+
          63*sin(x*.004+j*.984)+Math.sin(pi*x/1600)*99;
        g.lineTo(x,yr-25*Math.pow(Math.abs(cos(.0176*x+j)),.471));
      }
      g.lineTo(1700,1040);g.closePath();g.fill();g.stroke();
    }
  });
  const mural=flat(scene,1,1,basic({map:sky,transparent:true,depthWrite:false}),0,0,-h*.584);
  mural.renderOrder=-6;
  const muralWidth=Math.max(w*1.437,h*2.367);
  mural.scale.set(muralWidth,muralWidth/1.6,1);
  const shell=hold(new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{time:{value:0}},
    vertexShader:[
      'varying vec3 n,eye;',
      'void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalize(normalMatrix*normal);eye=-p.xyz;gl_Position=projectionMatrix*p;}'
    ].join('\n'),
    fragmentShader:[
      'varying vec3 n,eye;uniform float time;',
      'void main(){vec3 N=normalize(n),V=normalize(eye);float f=max(0.,dot(N,V));',
      'vec3 c=.53+.4*cos(6.*f+N.y*3.+time*.744+vec3(.15,2.,4.));',
      'float rim=pow(1.-min(f,1.),2.);vec3 R=reflect(-V,N);',
      'float glint=pow(max(0.,dot(N,normalize(vec3(-.44,.616,.581)))),109.);',
      'float pearl=pow(max(0.,dot(R,normalize(vec3(-.233,.921,-.313)))),67.);',
      'float band=pow(max(0.,dot(N,normalize(vec3(.4,-.83,.295)))),17.);',
      'float arc=pow(max(0.,dot(N,normalize(vec3(-.735,.532,.392)))),32.);',
      'float stripe=arc*(1.-smoothstep(.05,.152,abs(f-.41)));',
      'float light=smoothstep(.267,.55,glint)+.67*pearl+stripe;',
      'float a=.055+.915*rim+.204*pow(f,4.)*(1.-f)+light+.327*band+.25*arc;',
      'c=mix(c,vec3(.156,.706,1.),.479)+rim*.858+light*1.76+band*vec3(1.,.54,.27);',
      'gl_FragColor=vec4(c,clamp(a,0.,.968));',
      '#include <colorspace_fragment>','}'
    ].join('\n')
  }));
  const globe=(p,x,y,z,r)=>{
    const o=oval(p,shell,x,y,z,r,r,r,true);o.renderOrder=11;return o;
  };
  // One continuous, rounded body. A tiny pear bias towards the four mochi
  // feet keeps the centre of gravity down even when this little one floats.
  const ball=group(root,0,-.176,0);
  const globeGeo=hold(new T.SphereGeometry(1,low?64:132,low?46:88));
  const xyz=globeGeo.attributes.position;
  for(let i=0;i<xyz.count;i++){
    const x=xyz.getX(i),y=xyz.getY(i),z=xyz.getZ(i);
    const r=1/(Math.abs(x)**2.32+Math.abs(y)**2.32+Math.abs(z)**2.32)**(1/2.32);
    xyz.setXYZ(i,x*r*(1.016-.031*y),y*r*.908,z*r*(1.094-.026*y));
  }
  globeGeo.computeVertexNormals();
  // Average both sides of the single longitude seam.
  const nrm=globeGeo.attributes.normal;
  const step=(low?64:132);
  for(let i=0;i<xyz.count;i+=step+1){
    const k=i+step,avg=V().fromBufferAttribute(nrm,i).add(V().fromBufferAttribute(nrm,k)).normalize();
    nrm.setXYZ(i,avg.x,avg.y,avg.z);nrm.setXYZ(k,avg.x,avg.y,avg.z);
  }
  const faceMesh=mesh(ball,globeGeo,skin,0,0,0);
  faceMesh.name='Puff · face';
  const ray=new T.Raycaster(),screen=new T.Vector2();
  function contact(x,y){
    ray.setFromCamera(screen.set(2*x/w-1,1-2*y/h),c.camera);
    const touch=ray.intersectObject(faceMesh,false)[0];
    if(!touch)return null;
    const at=faceMesh.worldToLocal(touch.point);
    return at.z>.49&&at.y<.494?at:null;
  }
  places.tag(ball,-2,0,-.217,1.086,.326);
  // Parametric unicorn-like screw ridges, continuous through the bend.
  // The base stays inside the skin. There are no strings, floating beads
  // or rings crossing the head. The diameter actually changes with azimuth.
  function horn(side){
    const axis=new T.CatmullRomCurve3([
      V(.536*side,.487,.479),V(.712*side,.641,.493),V(.826*side,.931,.433),
      V(.864*side,1.191,.351),V(.778*side,1.396,.299),V(.613*side,1.589,.267)
    ],false,'catmullrom',.486);
    const rows=low?59:136,count=low?20:42;
    const pts=[],indices=[],a=V(0,0,1),b=V(),p=V();
    for(let j=0;j<=rows;j++){
      const v=j/rows,mid=axis.getPoint(v),tangent=axis.getTangent(v);
      a.addScaledVector(tangent,-tangent.dot(a)).normalize();
      b.crossVectors(tangent,a).normalize();
      for(let k=0;k<count;k++){
        const u=k*tau/count,thread=v*5.12*tau-side*u+.729;
        const groove=(.5+.5*cos(thread+.27*sin(thread)))**3;
        const r=.0001+.296*(1-.92*groove*.15)*(1-v**1.29)**1.056*(.83+.17*ramp(0,.163,v));
        p.copy(mid).addScaledVector(a,r*cos(u)).addScaledVector(b,r*sin(u));
        pts.push(p.x,p.y,p.z);
        if(j){
          const x=(j-1)*count+k,y=(j-1)*count+(k+1)%count;
          indices.push(x,y,x+count,y,y+count,x+count);
        }
      }
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(pts,3));geo.setIndex(indices);geo.computeVertexNormals();
    mesh(ball,geo,cloud,0,0,0);
  }
  horn(-1);horn(1);
  // Six open enamel loops. Each has a short raised crossing. The threaded
  // centre of the brooch sits on one horn. The bail is hidden by the rim.
  const pin=group(ball,.698,.732,.766);pin.rotation.y=.29;pin.rotation.x=-.184;
  const dark=paint(0x443f87,{metalness:.305,roughness:.349});
  const brooch=oval(pin,dark,0,0,-.038,.161,.161,.056,true);
  ring(pin,.157,.011,honey,0,0,-.015);
  const emblem=group(pin,0,0,.028);emblem.scale.setScalar(.136);
  for(let i=0;i<6;i++){
    const one=group(emblem);one.rotation.z=i*tau/6;
    const pts=[V(.283,-.164,0),V(.283,.49,0),V(.275,.535,.004),V(.252,.551,.005)];
    for(let j=0;j<=29;j++){
      const u=j/29,a=pi*(.333333+.785*u);
      pts.push(V(-.374+.604*cos(a),.216+.604*sin(a),.012-.014*ramp(0,.53,u)));
    }
    const wire=new T.CatmullRomCurve3(pts,false,'catmullrom',.38);
    // The analytic arc already owns its first tangent. A duplicate point
    // there used to double back and leave a hairline notch at high zoom.
    const along=low?52:82,around=low?8:14;
    const tube=new T.TubeGeometry(wire,along,.067,around,false);
    const end=(around+1)*along,ix=Array.from(tube.index.array);
    for(let j=1;j<around-1;j++)ix.push(0,j,j+1,end,end+j+1,end+j);
    tube.setIndex(ix);mesh(one,tube,light);
  }
  // Plush feet, a small row of soft triangular fins and a notched tail.
  const feet=[],nest=V();
  for(const side of [-1,1])for(const fore of [-1,1]){
    const pad=group(root);
    oval(pad,mauve,0,0,0,.226,.218,.244,true);
    feet.push({pad,side,fore});
  }
  function feather(p,path,depth,bevel,m,x,y,z){
    const fin=new T.Shape();
    fin.moveTo(...path[0]);for(const row of path.slice(1))row.length===2?fin.lineTo(...row):fin.quadraticCurveTo(...row);
    fin.closePath();
    const geo=new T.ExtrudeGeometry(fin,{depth,bevelEnabled:true,bevelThickness:bevel,bevelSize:bevel,bevelSegments:4,curveSegments:7});
    geo.translate(0,0,-depth*.5);
    const tip=mesh(p,geo,m,x,y,z);tip.rotation.y=pi*.5;
    return tip;
  }
  for(const [z,y,k] of [[.47,.779,.965],[0,.852,1],[-.46,.769,.881],[-.839,.496,.746],[-.986,.179,.521]]){
    const f=feather(ball,[[-.189,-.046],[.02,.227,.117,.31],[.144,.337,.158,.282],[.19,.118,.208,-.028]],.027,.024,mauve,0,y,z);
    f.scale.setScalar(k);f.rotation.x=-.55*z;
  }
  const tail=group(ball,0,.006,-.891);
  const tailTip=feather(tail,[[0,-.147],[.391,-.026,.689,.358],[.812,.533,.904,.853],[.906,.905,.856,.878],
    [.547,.671],[.486,.832],[.461,.878,.401,.788],[.279,.499,.009,.217]],.139,.036,mauve,0,0,0);
  tail.rotation.y=-.489;
  // The light floats beyond the bifurcated fin, even at maximum pulse.
  // Keep the solid star and the soft halo on exactly the same centre.
  const twinkle=star(tail,0,1.117,-1.036,.078,light);
  const radiance=glow(tail,0xffcd8c,.67,.67,0,1.117,-1.036,.39);
  twinkle.name='Polaris';tailTip.name='Puff · tail';
  const tipAxis=new T.Quaternion(),finEnd=V(),bodyToRoot=new T.Matrix4();
  const badgeGlow=glow(pin,0xffce85,.879,.879,0,0,.02,.21);
  const dawn=[0,1,2,3,4].map(i=>star(ball,0,0,0,i===1?.104:.059,i%2?light:white));
  // Only solid parts define the outline. A transparent halo around
  // the tail star extends past its visible point and would pull the lens.
  const solids=[...ball.children.filter(child=>child!==pin&&child!==tail),tailTip,twinkle,brooch,...feet.map(f=>f.pad)];
  // Three soft Zs lift off the forehead and fade while the viewport rests.
  const zeds=[0,1,2].map(()=>tag(root,.235,.217,0,0,0,(g,w,h)=>{
    g.shadowColor='#313874';g.shadowBlur=9;
    text(g,'z',w*.473,h*.456,'italic 900 128px Georgia',day?'#464787':'#fff9ed');
  },144));
  const snooze=globe(ball,.064,-.338,1.158,.11);
  const kiss=group(ball,0,-.341,1.193);
  const heart=shape(kiss,[[0,-.092],[-.072,-.02],[-.096,.012],[-.089,.057],[-.057,.076],[-.022,.071],
    [0,.048],[.022,.071],[.057,.076],[.089,.057],[.096,.012],[.072,-.02]],.012,basic({color:0xff82b6}),0,0,0,.004);
  globe(kiss,0,0,0,.163);
  const tiny=Array.from({length:low?7:18},(_,i)=>{
    const orb=group(ball),r=.031+.079*rng();
    if(i%3)globe(orb,0,0,0,r);
    else star(orb,0,0,0,r*.706,i%2?light:white);
    return {orb,i,f:i%2?1:-1};
  });
  // Six little moons are real projected landing cards, at rest as well as
  // in flight. Subtle colour fringing belongs to the membrane only.
  const moons=group(root),chosen=V(),leafHeight=.888;
  // Pair bubbles with the nearest side of the wall. Top-to-bottom order
  // lets the pair part around the face even on a four-column wall.
  const sorted=landings.map((d,i)=>({i,x:d.x,y:d.y})).sort((a,b)=>a.x-b.x||b.y-a.y);
  const half=Math.ceil(sorted.length*.5);
  const sides=[sorted.slice(0,half),sorted.slice(half)];
  for(const side of sides)side.sort((a,b)=>b.y-a.y||a.x-b.x);
  const bubbles=landings.map((dest,i)=>{
    const f=sides[0].some(q=>q.i===i)?-1:1,side=sides[f<0?0:1];
    const k=side.findIndex(q=>q.i===i),n=side.length;
    const row=n<=1?(w<h*.96?-f*.94:0):1-2*k/(n-1);
    const node=group(moons),wing=group(node),drop=globe(node,0,0,0,1);
    const glint=star(node,0,0,0,.047,i%3===0?light:white);
    places.tag(node,i,0,0,0,.237);
    return {node,wing,drop,glint,i,side:f,row};
  });
  const tails=Array.from({length:low?9:23},(_,i)=>{
    const a=tau*(i+.184)/23,r=1.196+rng()*.306;
    const node=star(moons,r*cos(a),r*sin(a),.029+rng()*.36,.017+rng()*.039,i%3===1?white:light);
    return {node,a,i,r};
  });
  // Keep the projected targets still while the figurine turns. The resting
  // character may need room for its tail but the stars retain their orbits.
  let frame;
  const saved=V(),inv=new T.Quaternion();
  function fit(amount,padding=.04){
    if(amount<=0)return;
    if(!frame)frame=dragonEnvelope(c,solids);
    const size=root.scale.x;
    saved.copy(root.position);
    frame(amount,padding);
    moons.position.copy(saved).sub(root.position).applyQuaternion(inv.copy(root.quaternion).invert()).divideScalar(root.scale.x);
    moons.scale.setScalar(size/root.scale.x);
  }
  // If the fin sweeps across a bubble, bring the whole bubble (print,
  // film and glint) forward on its own eye ray. This preserves every
  // projected vertex, so the pointer stays over the same spot. The
  // envelope includes the star and its maximum pulse, not the soft halo.
  tailTip.updateMatrix();
  const finBounds=new T.Box3().setFromBufferAttribute(tailTip.geometry.attributes.position).applyMatrix4(tailTip.matrix);
  const rim=Array.from({length:8},(_,i)=>V());
  const eye=V(),point=V(),corner=V(),basis=new T.Matrix4();
  const polarBox=new T.Box3(),polarRadius=V(.16,.16,.16);
  function separate(s){
    if(s.t>=.344||!root.visible)return;
    const gate=1-ramp(.236,.344,s.t);
    const z=c.camera.position.z;
    polarBox.copy(finBounds).expandByPoint(corner.copy(twinkle.position).add(polarRadius))
      .expandByPoint(corner.copy(twinkle.position).sub(polarRadius));
    let left=Infinity,top=-Infinity,right=-Infinity,base=Infinity,front=-Infinity;
    for(let i=0;i<8;i++){
      const a=polarBox.min,b=polarBox.max;
      const p=rim[i].set(i&1?b.x:a.x,i&2?b.y:a.y,i&4?b.z:a.z).applyMatrix4(tail.matrixWorld);
      const k=z/(z-p.z),x=p.x*k,y=p.y*k;
      left=Math.min(left,x);right=Math.max(right,x);top=Math.max(top,y);base=Math.min(base,y);front=Math.max(front,p.z);
    }
    const unit=moons.matrixWorld.getMaxScaleOnAxis();
    eye.copy(c.camera.position).applyMatrix4(basis.copy(moons.matrixWorld).invert());
    for(const {node,drop,wing,i} of bubbles){
      point.setFromMatrixPosition(node.matrixWorld);
      const r=unit*Math.max(drop.scale.x*1.14,Math.hypot(wing.scale.x,wing.scale.y)*.505);
      const dz=front+1.094*r-point.z;
      if(dz<=0)continue;
      const ratio=z/(z-point.z),x=point.x*ratio,y=point.y*ratio;
      const gap=Math.hypot(Math.max(0,left-x,x-right),Math.max(0,base-y,y-top))-r*z/(z-point.z-r);
      const proximity=1-ramp(.015*unit,.29*unit,gap);
      const k=Math.min(.61,dz/(z-point.z))*proximity*gate*(1-ramp(0,.22,s.hand[i]));
      if(k<=0)continue;
      node.position.lerp(eye,k);node.scale.setScalar(1-k);node.updateMatrixWorld(true);
    }
  }
  function update(s,angle){
    moons.position.set(0,0,0);moons.scale.setScalar(1);
    const {t,entry:e,clock,gather:g}=s;
    shell.uniforms.time.value=clock;
    const early=1-ramp(.03,.281,t),open=ramp(.031,.344,t);
    const petTime=clock-(s.nudgeAt??-4),tap=petTime>=0&&petTime<1.705;
    const actor=s.pet?.state;
    const startle=actor?.startle||0,peek=actor?.look||0,empty=actor?.empty||0,scan=actor?.wait||0;
    const flush=rosy.value=actor?.flush||0,warm=actor?.glow||0;
    const doze=actor?.sleep||0,discover=actor?.notice||0,jump=actor?.jump||0;
    const joy=actor?.joy||0,stretch=actor?.stretch||0,yawn=actor?.yawn||0,offer=actor?.offer||0;
    const held=actor?.contact;
    press.value.set(held?.x||0,held?.y||0,held?.z||0,actor?.indent||0);
    gleam.value=discover;
    const roll=actor?.roll||0;
    const cuddle=tap?beat(0,.774,petTime):0,coo=tap?beat(.144,1.07,petTime):0;
    const breath=mix(sin(clock*2.324),sin(clock*1.72),doze),sway=sin(clock*1.27);
    const rise=beat(.073,.376,t),puff=g?0:beat(.438,.644,t);
    const catchIt=g?beat(.027,.277,t):0,ready=beat(.086,.278,t);
    const swell=.122*puff+.074*cuddle+.069*catchIt-.051*rise+.056*flush-.026*startle+.116*stretch-.069*jump-.054*yawn+.049*doze;
    s.cuddle=cuddle;
    root.rotation.set(0,0,-.014*angle);
    mural.position.x=U*(.102*s.lookX-.072*sin(clock*.275));
    mural.position.y=U*(.091*s.lookY+.068*sin(clock*.263));
    mural.material.opacity=(1-ramp(.467,.822,t))*ramp(0,.48,e);
    mural.visible=mural.material.opacity>.002;
    ball.position.x=-.044*early+.091*sin(clock*.796)*early;
    ball.position.y=-.226+.014*breath+.288*open+.084*s.lift+.082*rise-.104*doze+.157*puff-.063*catchIt;
    ball.rotation.order='ZXY';
    ball.rotation.x=s.pitch*angle+.214-.131*open+.039*sway-.107*s.lookY*angle+.155*doze-.127*coo-.287*puff+.079*catchIt;
    ball.rotation.y=s.yaw*angle-.508*early-.054+.077*sin(clock*.87)+.266*s.lookX*angle+.108*coo+.117*ready+.19*sin(s.turn*.933)*open;
    ball.rotation.z=-.099*early+.033*sin(clock*1.009)-.187*doze+.119*coo+.131*puff-.176*catchIt-.07*s.lift;
    // Look at the crooked edge, correct it, then glance back up. During
    // rapid changes the gaze moves first and the final card follows.
    ball.rotation.x+=.118*peek+.227*empty-.143*startle-.073*scan*(actor?.gazeY||0);
    // Lead with the face, then follow with the belly and tail.
    ball.rotation.x+=.106*stretch-.147*jump-.124*yawn-.119*discover+.087*offer;
    ball.rotation.y+=.394*early*discover+.207*jump+(.32*early-.074*open)*doze;
    ball.rotation.z+=.164*discover-.116*joy-.137*yawn;
    ball.rotation.y+=.315*scan*(actor?.gazeX||0)+.093*empty*sin(10*clock);
    ball.rotation.z+=roll*.542+.133*empty-.068*startle+.022*flush*sin(26*clock);
    ball.position.y+=.102*startle-.033*peek+.273*jump-.098*stretch+.069*yawn+.066*discover;
    const scale=(1-.203*open)*(1+.014*breath);
    ball.scale.set(scale*(1+swell),scale*(1-.071*doze-.58*swell),scale*(1+.77*swell));
    const seeking=s.grasp&&!s.grasp.leaf?s.grasp.force:0;
    if(seeking){
      ball.rotation.y=mix(ball.rotation.y,s.lookX*.586,seeking);
      ball.rotation.x=mix(ball.rotation.x,.185-s.lookY*.37,seeking);
      ball.rotation.z+=.112*seeking*s.lookX;
    }
    // A real dwell at full closure. Even with 2× playback, the clamped
    // simulation step cannot skip an entire blink between two draws.
    const phase=(clock+1.247)%4.837;
    const blink=ramp(0,.079,phase)*(1-ramp(.265,.382,phase))*(actor?.attentive?0:1);
    const wink=e>.327&&e<.826?beat(.327,.826,e):0;
    const cheer=Math.max(cuddle,coo,catchIt,puff,flush,.61*warm,joy);
    const closed=Math.max(blink,cheer,.742*yawn);
    mood.value.set(Math.max(actor?.lidL??doze,closed),Math.max(wink,actor?.lidR??doze,closed),Math.max(wink,cheer),doze);
    look.value.set(s.lookX*Math.max(angle,seeking),s.lookY*Math.max(angle,seeking),Math.max(cheer,ready,s.lift*.48),Math.max(.71*coo,puff));
    look.value.x+=.923*scan*(actor?.gazeX||0);
    look.value.y+=.874*scan*(actor?.gazeY||0)-.934*peek-.909*empty;
    look.value.z=Math.max(look.value.z,warm,startle,discover);
    look.value.w=Math.max(look.value.w,.8*startle,.99*yawn,.939*joy,.336*discover);
    look.value.y-=.631*offer;
    ball.updateMatrix();
    // Only four round paws, even in the middle of a hand-off. Roll the
    // front pair along the belly and bring the sheet to them. Its top edge
    // follows the same breath, just tangent to the two little ellipsoids.
    const pawY=ball.position.y+(-.63+.083*offer-.058*doze)*scale,pawZ=(.82+.142*offer)*scale;
    const edgeGap=.147*scale+leafHeight*.5;
    chosen.set(sin(roll)*edgeGap,pawY-cos(roll)*edgeGap,pawZ+.183*scale);
    let nearest=0;
    for(const weight of s.hand)nearest=Math.max(nearest,weight);
    const cradle=ramp(.05,.91,s.lift);
    const part=cradle*(1-ramp(.49,.96,nearest));
    for(const {pad,side:f,fore:l} of feet){
      const grip=l>0?cradle:0;
      const step=sin(4.737*clock+f*1.36+l*1.57);
      pad.position.set(f*(.542+.127*open+.026*step+.039*cuddle),
        -.737+step*.029*early+.029*doze+.096*catchIt,
        l*(.534+.046*cos(clock*3.1+f)*early+.12*rise)).applyMatrix4(ball.matrix);
      if(l>0&&!grip){
        const rub=f===-1?.38*yawn:.109*yawn;
        pad.position.y+=rub+.155*jump;
        pad.position.x+=f*(.128*jump-.094*doze+.07*yawn);
        pad.position.z+=rub+.055*jump;
      }
      if(grip>0){
        const abscissa=f*(.575+.085*part)*scale;
        // Rotate the contact pair and the print around one pivot. Neither
        // pad changes its radius, even while the card is crooked.
        nest.set(cos(roll)*abscissa,pawY+.047*part*scale+sin(roll)*abscissa,pawZ-.036*part*scale);
        const radius=mix(pad.position.distanceTo(ball.position),nest.distanceTo(ball.position),grip);
        pad.position.lerp(nest,grip).sub(ball.position).setLength(radius).add(ball.position);
      }
      pad.scale.setScalar(scale);
      pad.rotation.z=f*(.219+.107*sway+.162*puff)*(1-grip)+roll*grip;
      pad.rotation.x=(.178*step-.163*rise)*(1-grip);
    }
    tail.rotation.z=-.092+.157*sin(clock*2.134)+.341*coo-.32*doze;
    tail.rotation.y=-.462+.112*cos(clock*1.54)-.116*open;
    tail.rotation.x=.087+.107*cos(clock*2.35)+.349*coo-.374*doze;
    tail.rotation.x+=.232*jump+.102*discover;
    twinkle.position.set(.012+.017*sway,1.132+.023*breath,-1.061-.021*sway);
    tipAxis.copy(root.quaternion).multiply(ball.quaternion).multiply(tail.quaternion).invert();
    twinkle.quaternion.copy(tipAxis);twinkle.rotateZ(.344+.189*cos(clock*1.18));
    twinkle.scale.setScalar(1+.159*breath+.437*coo+.219*jump);
    radiance.position.copy(twinkle.position);
    radiance.material.opacity=.298+.18*breath+.339*coo+.13*discover;
    honey.emissiveIntensity=.113+.18*warm+.249*doze*(1+breath)+.762*discover+.416*joy;
    badgeGlow.material.opacity=.075+.118*doze*(1+breath)+.268*discover+.167*joy+.242*warm;
    for(const [i,ray] of dawn.entries()){
      const p=ramp(.425+i*.066,1.143+i*.073,actor?.riseAge||0);
      ray.visible=p>0&&p<1;
      if(!ray.visible)continue;
      ray.position.set((i%2?-1:1)*(.834+.311*p+.131*sin(3*i)),.157+.131*i+.557*p,.919-.118*i);
      ray.scale.setScalar(sin(pi*p));ray.rotation.z=p*.813;
    }
    pin.rotation.z=.092*sway-.21*coo;
    snooze.visible=doze>.02;
    snooze.scale.setScalar(.168*doze*(.74+.246*breath));
    snooze.position.set(.244,-.362+.034*breath,1.181);
    for(const [i,z] of zeds.entries()){
      const u=(clock*.349+i*.33333)%1,scale=doze*sin(pi*u)*(.818+.441*u);
      z.scale.setScalar(scale);z.visible=scale>.023;
      z.position.set(ball.position.x+scale*(.968+.241*u+.043*sin(pi*u)),ball.position.y+scale*(.127+1.091*u),.97*scale);
      z.rotation.z=.24*cos(4*u+i);
    }
    const u=ramp(.188,1.625,petTime);
    kiss.position.set(.023+.891*u+.12*sin(pi*u),-.338+1.41*u,1.174+.273*sin(pi*u));
    kiss.scale.setScalar((1.153+sin(pi*u)*.593)*ramp(.142,.436,petTime)*(1-ramp(.837,1,u)));
    kiss.visible=tap&&kiss.scale.x>.012;
    heart.rotation.z=.187*cos(5*u+.04);
    for(const {orb,i,f} of tiny){
      const u=tap?ramp(.105+.019*i,1.282+.024*i,petTime):ramp(.431+.004*i,.629+.004*i,t);
      const r=sin(pi*u);orb.visible=r>.005;
      if(!orb.visible)continue;
      const rad=.028+i*.087;
      orb.position.set(f*(.141+u*(.367+rad)), -.315+u*.657+u*rad+.096*sin(i*2+u*4),1.209+.046*i+.357*r-.421*u);
      orb.rotation.z=u*pi*.4;
      orb.scale.setScalar(r);
    }
    // Face the observer rather than the orbit's plane. This keeps the glass
    // and its photograph centred together when the figurine turns.
    const wide=w/h>1.34,portrait=w/h<.96;
    const narrow=1-ramp(1.02,1.35,w/h);
    // The body's convex support along the local horizontal. The conjugate
    // exponent belongs to this particular pear-shaped superellipsoid. Use
    // the maximum radii so that blushing, yaw and soft landings are covered.
    // Bubbles are siblings of the body and share its coordinate system.
    const m=ball.matrix.elements,dual=2.32/1.32;
    const flank=(Math.abs(1.047*m[0])**dual+Math.abs(.908*m[4])**dual+Math.abs(1.12*m[8])**dual)**(1/dual);
    const guard=1-ramp(.16,.31,t);
    for(const {node,wing,i,side:f,row,drop,glint} of bubbles){
      node.scale.setScalar(1);
      const k=clamp(s.hand[i]);
      const delay=[.065,0,.052,.018,.038,.023][i];
      const u=ramp(.034+delay,.339+delay,t);
      const rise=sin(pi*u),v=clock*.699+i*2.13;
      const relax=(1-Math.abs(row)*.148);
      const span=wide?1.978:Math.min(1.607,w*.392/U);
      const dist=Math.min(1.644,Math.max(1.493,span-.059));
      const x0=dist*(1-.043*Math.abs(row))+.046*sin(v);
      const lift=portrait?Math.min(1.88,Math.max(1.18,(h-119)/U*.32)):1.174;
      const y0=row*(portrait?lift:.847)+.081*cos(v)+.021;
      const z0=.096+.29*cos(.613*clock+i*1.193);
      const x1=f*(span*relax+.038*cos(v)),y1=row*lift+.024+.063*sin(v);
      node.position.set(mix(f*x0,x1,u)+f*mix(g?.068:.274,portrait?.135:.143,narrow)*rise,
        mix(y0,y1,u)+.107*rise,mix(z0,.408+.151*sin(v),u)+rise*.213);
      // The upper letters drift down the outside of the cheek first,
      // then slip under the paws. Keep the eyes clear during a swap.
      const skim=sin(k*pi);
      node.position.x=mix(node.position.x,chosen.x,k)+f*(.115+.097*row)*skim;
      node.position.y=mix(node.position.y,chosen.y,ramp(.034,.75,k))+.066*(1-row)*skim;
      node.position.z=mix(node.position.z,chosen.z,k)+.84*skim;
      const ratio=portrait?.836:wide?1:.909;
      const radius=mix(.254+.019*sin(v),.494,u)*ratio;
      if(guard>0&&k<.21){
        // Round cards have a circular mask here. The small margin
        // includes the transition to rounded corners and the star glaze.
        const avoid=1-ramp(.66,1.275,Math.abs(ball.position.y-node.position.y));
        const q=flank+radius*1.072+.054+f*(ball.position.x-node.position.x);
        node.position.x+=f*avoid*guard*(1-ramp(0,.21,k))*.5*(q+Math.hypot(q,.036));
      }
      const caught=s.grasp?.i===i?seeking:0;
      const free=Math.max(1-ramp(.262+.132*delay,.384+.12*delay,t),caught*(1-ramp(.659,.932,s.grasp?.value||0)));
      const pulse=1+.087*beat(.233,.318,t);
      drop.scale.setScalar(radius*free*pulse);
      drop.visible=drop.scale.x>.012;
      glint.position.set(-.61*radius,.836*radius,.362*radius);
      glint.scale.setScalar(free*(.721+.24*sin(2*v)+rise));
      glint.visible=free>.01;
      glint.rotation.z=.186*clock;
      wing.rotation.set(.056*row*(1-k),-f*.112*u*(1-k),(-.132+.088*sin(clock*.936+i))*f*(1-.383*u)*(1-k)+f*.261*rise);
      wing.rotation.z+=roll*k;
      const width=mix(mix(radius*1.797,(wide?.842:.684),u),1.192,k);
      const height=mix(mix(radius*1.803,.791,u),leafHeight,k);
      wing.scale.set(width,height,1);
    }
    // Orbiting dust stays well behind the solid rig. Suppress glints
    // adjacent to the projected tip even when viewed from below.
    tail.updateMatrix();bodyToRoot.multiplyMatrices(ball.matrix,tail.matrix);
    finEnd.set(0,.86,-.88).applyMatrix4(bodyToRoot);
    for(const {node,a,i,r} of tails){
      const p=a+.091*clock;
      node.position.set(cos(p)*r*1.142,sin(p)*r*.857+.071,-2.267+.106*cos(p));
      node.rotation.z=.34*clock+i;
      const gap=Math.hypot(node.position.x-finEnd.x,node.position.y-finEnd.y);
      node.scale.setScalar(ramp(.21,.413,gap)*(.49+.209*sin(clock*1.893+i)+coo+.689*puff));
    }
  }
  return {update,fit,separate,contact,trim:0xb8dcff,dust:[0xa3dbff,0xfff2c5,0xf1ccff],mount:i=>bubbles[i].wing,pull:i=>bubbles[i].node,side:i=>bubbles[i].side};
};
